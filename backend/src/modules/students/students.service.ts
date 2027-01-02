import {
  RESIDENT_STUDENT_STATUSES,
  todayISO,
  type AdmitStudentInput,
  type CheckoutStudentInput,
  type Gender,
  type HostelCategory,
  type PaginatedResponse,
  type StudentDetailDTO,
  type StudentListItemDTO,
  type StudentProfileInput,
  type StudentStatus,
  type TransferBedInput,
  type UpdateStudentInput,
} from '@atlease/shared';
import type { Types } from 'mongoose';
import { canAccessHostel, type MembershipContext } from '../../lib/auth-context';
import { encryptField } from '../../lib/crypto';
import { withTransaction } from '../../lib/db';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { idOf } from '../../lib/ids';
import { Membership, User } from '../../models/identity';
import { AdmissionInvite } from '../../models/invites';
import { Bed, Hostel, Room, type HostelDoc } from '../../models/property';
import { BedAllocation, Stay, Student } from '../../models/residents';
import { createAdmissionInvoices } from '../billing/invoices';
import { inviteToListItemDTO, toStudentDetailDTO, toStudentListItemDTO, type ListContext } from './students.dto';

const RESIDENT: readonly StudentStatus[] = RESIDENT_STUDENT_STATUSES;

function assertGenderAllowed(category: HostelCategory, gender: Gender): void {
  if (category === 'boys' && gender !== 'male') {
    throw badRequest('This is a boys hostel. Choose a girls or co-living hostel.', 'GENDER_MISMATCH');
  }
  if (category === 'girls' && gender !== 'female') {
    throw badRequest('This is a girls hostel. Choose a boys or co-living hostel.', 'GENDER_MISMATCH');
  }
}

/** Maps profile input to stored fields; the ID number is encrypted and only its last 4 digits kept readable. */
function profileFields(input: Partial<StudentProfileInput> | UpdateStudentInput): Record<string, unknown> {
  const { idProof, ...rest } = input;
  const fields: Record<string, unknown> = { ...rest };
  if (idProof) {
    fields.idProofType = idProof.type;
    fields.idProofLast4 = idProof.number.slice(-4);
    fields.idProofNumberEnc = encryptField(idProof.number);
  }
  return fields;
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Loads hostel names, bed labels and current stays for a page of students. */
export async function buildListContext(
  organizationId: string,
  students: Array<{
    hostelId?: Types.ObjectId | null;
    currentBedId?: Types.ObjectId | null;
    currentStayId?: Types.ObjectId | null;
  }>,
): Promise<ListContext> {
  const ids = (pick: (s: (typeof students)[number]) => Types.ObjectId | null | undefined) =>
    students.flatMap((s) => {
      const id = pick(s);
      return id ? [id] : [];
    });
  const [hostels, beds, stays] = await Promise.all([
    Hostel.find({ organizationId, _id: { $in: ids((s) => s.hostelId) } }).select('name code').lean(),
    Bed.find({ organizationId, _id: { $in: ids((s) => s.currentBedId) } }).select('label').lean(),
    Stay.find({ organizationId, _id: { $in: ids((s) => s.currentStayId) } }).lean(),
  ]);
  return {
    hostels: new Map(hostels.map((h) => [idOf(h._id), { id: idOf(h._id), name: h.name, code: h.code }])),
    bedLabels: new Map(beds.map((b) => [idOf(b._id), b.label])),
    stays: new Map(stays.map((s) => [idOf(s._id), s])),
  };
}

/** Finds a student the member may see, or throws 404. */
async function findAccessibleStudent(m: MembershipContext, studentId: string) {
  const student = await Student.findOne({ _id: studentId, organizationId: m.organizationId }).lean();
  if (!student) throw notFound('Student');
  const visible = student.hostelId ? canAccessHostel(m, idOf(student.hostelId)) : m.hostelAccess === 'all';
  if (!visible) throw notFound('Student');
  return student;
}

/**
 * One page of tenants. People who were sent an admission link and have not filled in the form yet
 * are listed with them as reserved (see `pendingInviteId`), as a bed is already kept for them.
 */
export async function listStudents(
  m: MembershipContext,
  query: {
    page: number;
    limit: number;
    hostelId?: string | undefined;
    floorId?: string | undefined;
    status?: StudentStatus | undefined;
    q?: string | undefined;
    sort?: 'name' | 'newest' | undefined;
  },
): Promise<PaginatedResponse<StudentListItemDTO>> {
  const filter: Record<string, unknown> = { organizationId: m.organizationId };
  const inviteFilter: Record<string, unknown> = { organizationId: m.organizationId, status: 'pending', expiresAt: { $gt: new Date() } };
  if (query.hostelId) {
    if (!canAccessHostel(m, query.hostelId)) throw notFound('Hostel');
    filter.hostelId = query.hostelId;
  } else if (m.hostelAccess !== 'all') {
    filter.hostelId = { $in: m.hostelIds };
  }
  if (filter.hostelId) inviteFilter.hostelId = filter.hostelId;
  if (query.status) filter.status = query.status;
  if (query.floorId) {
    // The floor's rooms, then their beds: a tenant is on the floor their current bed is on.
    const rooms = await Room.find({ organizationId: m.organizationId, floorId: query.floorId }).select('_id').lean();
    const beds = await Bed.find({ organizationId: m.organizationId, roomId: { $in: rooms.map((r) => r._id) } }).select('_id').lean();
    filter.currentBedId = { $in: beds.map((b) => b._id) };
    inviteFilter.bedId = filter.currentBedId;
  }
  if (query.q) {
    const digits = query.q.replace(/\D/g, '');
    const nameOrPhone = [
      { name: new RegExp(escapeRegex(query.q), 'i') },
      ...(digits.length >= 3 ? [{ phone: new RegExp(escapeRegex(digits)) }] : []),
    ];
    filter.$or = [...nameOrPhone, { memberCode: query.q.trim().toUpperCase() }];
    inviteFilter.$or = nameOrPhone;
  }

  const sort: Record<string, 1 | -1> = query.sort === 'newest' ? { createdAt: -1, _id: 1 } : { name: 1, _id: 1 };
  const skip = (query.page - 1) * query.limit;
  const withInvites = !query.status || query.status === 'reserved';
  const [studentTotal, invites] = await Promise.all([
    Student.countDocuments(filter),
    // Never many: each open link keeps one bed.
    withInvites ? AdmissionInvite.find(inviteFilter).collation({ locale: 'en' }).sort(sort).lean() : [],
  ]);
  // With links to mix in, the tenants are read from the start so both sorted lists can be merged.
  const from = invites.length > 0 ? 0 : skip;
  const students = await Student.find(filter)
    .collation({ locale: 'en' })
    .sort(sort)
    .skip(from)
    .limit(skip + query.limit - from)
    .lean();
  const [ctx, inviteCtx] = await Promise.all([
    buildListContext(m.organizationId, students),
    buildListContext(m.organizationId, invites.map((i) => ({ hostelId: i.hostelId, currentBedId: i.bedId }))),
  ]);
  const comesFirst = (a: { name: string; createdAt: Date }, b: { name: string; createdAt: Date }) =>
    query.sort === 'newest' ? a.createdAt > b.createdAt : a.name.localeCompare(b.name, 'en') < 0;
  const rows: StudentListItemDTO[] = [];
  let next = 0;
  for (const s of students) {
    for (let i = invites[next]; i && comesFirst(i, s); i = invites[++next]) rows.push(inviteToListItemDTO(i, inviteCtx));
    rows.push(toStudentListItemDTO(s, ctx));
  }
  for (const i of invites.slice(next)) rows.push(inviteToListItemDTO(i, inviteCtx));
  return {
    data: rows.slice(skip - from, skip - from + query.limit),
    meta: { page: query.page, limit: query.limit, total: studentTotal + invites.length },
  };
}

export async function getStudentDetail(m: MembershipContext, studentId: string): Promise<StudentDetailDTO> {
  const student = await findAccessibleStudent(m, studentId);
  const [ctx, stays, allocations] = await Promise.all([
    buildListContext(m.organizationId, [student]),
    Stay.find({ studentId: student._id }).sort({ admissionDate: -1, createdAt: -1 }).lean(),
    BedAllocation.find({ studentId: student._id }).sort({ from: -1, createdAt: -1 }).lean(),
  ]);
  return toStudentDetailDTO(student, ctx, stays, allocations);
}

export async function updateStudent(
  m: MembershipContext,
  studentId: string,
  input: UpdateStudentInput,
): Promise<StudentDetailDTO> {
  const student = await findAccessibleStudent(m, studentId);
  if (input.gender && student.hostelId) {
    const hostel = await Hostel.findById(student.hostelId).select('category').lean();
    if (hostel && RESIDENT.includes(student.status)) assertGenderAllowed(hostel.category, input.gender);
  }
  const { expectedCheckoutDate, monthlyRent, ...profile } = input;
  // Stay details (check-out date, agreed rent) belong to the current stay.
  if (expectedCheckoutDate !== undefined || monthlyRent !== undefined) {
    const stay = student.currentStayId ? await Stay.findById(student.currentStayId) : null;
    if (!stay) throw conflict('This tenant has no current stay to change', 'NO_CURRENT_STAY');
    if (expectedCheckoutDate !== undefined) {
      if (expectedCheckoutDate <= stay.admissionDate) {
        throw badRequest('Check-out date must be after the joining date', 'INVALID_DATE');
      }
      stay.expectedCheckoutDate = expectedCheckoutDate;
    }
    if (monthlyRent !== undefined) stay.monthlyRent = monthlyRent;
    await stay.save();
  }
  await Student.updateOne({ _id: student._id }, { $set: profileFields(profile) });
  return getStudentDetail(m, studentId);
}

/**
 * Admits a student to a bed. Creates or reuses the student record (returning students keep
 * their history), opens a stay, records the allocation and gives the student a login.
 * A future admission date reserves the bed instead of occupying it.
 */
export async function admitStudent(
  m: MembershipContext,
  actorUserId: string,
  hostel: HostelDoc,
  /** The check-out date is required from the app; links made before that rule may not have one. */
  input: Omit<AdmitStudentInput, 'expectedCheckoutDate'> & { expectedCheckoutDate?: string | undefined },
  /** Admission from an admission link: the bed held for that link may be taken. */
  options: { inviteId?: Types.ObjectId | undefined } = {},
): Promise<StudentDetailDTO> {
  if (hostel.status !== 'active') throw conflict('This hostel is archived', 'HOSTEL_ARCHIVED');
  assertGenderAllowed(hostel.category, input.student.gender);
  const today = todayISO();
  const future = input.admissionDate > today;
  const profile = input.student;

  const studentId = await withTransaction(async (session) => {
    const bed = await Bed.findOne({ _id: input.bedId, hostelId: hostel._id, deletedAt: null }).session(session);
    if (!bed) throw notFound('Bed');
    // The bed kept for this admission link is released to this admission inside the transaction.
    if (options.inviteId && bed.status === 'reserved' && bed.heldForInviteId?.equals(options.inviteId)) {
      await Bed.updateOne({ _id: bed._id }, { $set: { status: 'available', heldForInviteId: null } }, { session });
      bed.status = 'available';
    }
    // A bed the owner kept by hand (no admission or link behind it) can be given to this tenant.
    if (bed.status === 'reserved' && !bed.currentStudentId && !bed.heldForInviteId) {
      await Bed.updateOne({ _id: bed._id }, { $set: { status: 'available' }, $unset: { note: 1 } }, { session });
      bed.status = 'available';
    }
    if (bed.status !== 'available') throw conflict('This bed is not available', 'BED_NOT_AVAILABLE');
    const room = await Room.findById(bed.roomId).session(session);
    if (!room || room.status !== 'active') {
      throw conflict('This room is closed for allotment (maintenance or blocked)', 'ROOM_NOT_ACTIVE');
    }

    let student = await Student.findOne({ organizationId: hostel.organizationId, phone: profile.phone }).session(session);
    if (student && RESIDENT.includes(student.status)) {
      throw conflict(`${student.name} already has a bed in your hostels`, 'STUDENT_ALREADY_ADMITTED');
    }
    if (student?.status === 'blacklisted') throw conflict('This student is blacklisted', 'STUDENT_BLACKLISTED');
    student ??= new Student({
      organizationId: hostel.organizationId,
      phone: profile.phone,
      name: profile.name,
      gender: profile.gender,
    });
    student.set(profileFields(profile));

    let user = await User.findOne({ phone: profile.phone }).session(session);
    if (!user) {
      user = await new User({ phone: profile.phone, name: profile.name }).save({ session });
    } else if (!user.name) {
      user.name = profile.name;
      await user.save({ session });
    }

    const stay = new Stay({
      organizationId: hostel.organizationId,
      hostelId: hostel._id,
      studentId: student._id,
      admissionDate: input.admissionDate,
      expectedCheckoutDate: input.expectedCheckoutDate,
      monthlyRent: input.monthlyRent ?? bed.rentOverride ?? room.monthlyRent,
      cautionMoney: input.cautionMoney ?? room.cautionMoney,
      status: future ? 'reserved' : 'active',
      notes: input.notes,
      createdBy: actorUserId,
    });

    // Claim the bed only if it is still free: two admissions to one bed cannot both win.
    const claimed = await Bed.updateOne(
      { _id: bed._id, status: 'available', deletedAt: null },
      { $set: { status: future ? 'reserved' : 'occupied', currentStudentId: student._id, currentStayId: stay._id } },
      { session },
    );
    if (claimed.modifiedCount !== 1) throw conflict('This bed was just given to someone else', 'BED_NOT_AVAILABLE');

    student.set({
      userId: user._id,
      hostelId: hostel._id,
      status: future ? 'reserved' : 'active',
      currentStayId: stay._id,
      currentBedId: bed._id,
    });
    await student.save({ session });
    // Caution money and the first rent invoice are issued with the admission.
    await createAdmissionInvoices(
      stay,
      { prorateFirstMonth: hostel.rules?.prorateFirstMonth ?? true, billing: input.billing, today, createdBy: actorUserId },
      session,
    );
    await stay.save({ session });
    await new BedAllocation({
      organizationId: hostel.organizationId,
      hostelId: hostel._id,
      studentId: student._id,
      stayId: stay._id,
      bedId: bed._id,
      roomId: room._id,
      bedLabel: bed.label,
      from: input.admissionDate,
      kind: 'admission',
      createdBy: actorUserId,
    }).save({ session });
    await Membership.updateOne(
      { organizationId: hostel.organizationId, userId: user._id, role: 'student' },
      {
        $set: { status: 'active', studentId: student._id, hostelAccess: 'selected', hostelIds: [hostel._id] },
        $setOnInsert: { invitedBy: actorUserId },
      },
      { upsert: true, session },
    );
    return idOf(student._id);
  });

  return getStudentDetail(m, studentId);
}

/** Moves a student to another free bed, in the same hostel or another one the member manages. */
export async function transferStudent(
  m: MembershipContext,
  actorUserId: string,
  studentId: string,
  input: TransferBedInput,
): Promise<StudentDetailDTO> {
  await findAccessibleStudent(m, studentId);
  const today = todayISO();

  await withTransaction(async (session) => {
    const student = await Student.findById(studentId).session(session);
    if (!student) throw notFound('Student');
    if (!RESIDENT.includes(student.status) || !student.currentBedId || !student.currentStayId) {
      throw conflict('This student does not hold a bed right now', 'STUDENT_NOT_RESIDENT');
    }

    const target = await Bed.findOne({ _id: input.toBedId, organizationId: m.organizationId, deletedAt: null }).session(session);
    if (!target || !canAccessHostel(m, idOf(target.hostelId))) throw notFound('Bed');
    if (target._id.equals(student.currentBedId)) throw badRequest('The student is already on this bed');
    if (target.status !== 'available') throw conflict('This bed is not available', 'BED_NOT_AVAILABLE');

    const [targetHostel, targetRoom, currentBed, stay] = await Promise.all([
      Hostel.findById(target.hostelId).session(session),
      Room.findById(target.roomId).session(session),
      Bed.findById(student.currentBedId).session(session),
      Stay.findById(student.currentStayId).session(session),
    ]);
    if (!targetHostel || targetHostel.status !== 'active') throw conflict('That hostel is archived', 'HOSTEL_ARCHIVED');
    if (!targetRoom || targetRoom.status !== 'active') {
      throw conflict('That room is closed for allotment (maintenance or blocked)', 'ROOM_NOT_ACTIVE');
    }
    if (!stay) throw notFound('Stay');
    assertGenderAllowed(targetHostel.category, student.gender);

    const claimed = await Bed.updateOne(
      { _id: target._id, status: 'available', deletedAt: null },
      {
        $set: {
          // Keep the meaning of the old bed's status (occupied / reserved / notice).
          status: currentBed?.status ?? 'occupied',
          currentStudentId: student._id,
          currentStayId: stay._id,
        },
      },
      { session },
    );
    if (claimed.modifiedCount !== 1) throw conflict('This bed was just given to someone else', 'BED_NOT_AVAILABLE');
    await Bed.updateOne(
      { _id: student.currentBedId, currentStudentId: student._id },
      { $set: { status: 'available', currentStudentId: null, currentStayId: null } },
      { session },
    );

    // A reservation moves without dates changing; a resident moves today.
    const effective = stay.status === 'reserved' ? stay.admissionDate : today;
    await BedAllocation.updateOne({ stayId: stay._id, to: null }, { $set: { to: effective } }, { session });
    await new BedAllocation({
      organizationId: m.organizationId,
      hostelId: target.hostelId,
      studentId: student._id,
      stayId: stay._id,
      bedId: target._id,
      roomId: target.roomId,
      bedLabel: target.label,
      from: effective,
      kind: 'transfer',
      reason: input.reason,
      createdBy: actorUserId,
    }).save({ session });

    const hostelChanged = !target.hostelId.equals(stay.hostelId);
    stay.hostelId = target.hostelId;
    if (input.monthlyRent !== undefined) stay.monthlyRent = input.monthlyRent;
    await stay.save({ session });
    student.set({ hostelId: target.hostelId, currentBedId: target._id });
    await student.save({ session });
    if (hostelChanged && student.userId) {
      await Membership.updateOne(
        { organizationId: m.organizationId, userId: student.userId, role: 'student' },
        { $set: { hostelIds: [target.hostelId] } },
        { session },
      );
    }
  });

  return getStudentDetail(m, studentId);
}

/**
 * Ends the current stay and frees the bed. Fee settlement and caution money refunds
 * plug in here once billing exists. History is archived, never deleted.
 */
export async function checkoutStudent(
  m: MembershipContext,
  studentId: string,
  input: CheckoutStudentInput,
): Promise<StudentDetailDTO> {
  await findAccessibleStudent(m, studentId);

  await withTransaction(async (session) => {
    const student = await Student.findById(studentId).session(session);
    if (!student) throw notFound('Student');
    if (!RESIDENT.includes(student.status) || !student.currentStayId) {
      throw conflict('This student is not staying in the hostel', 'STUDENT_NOT_RESIDENT');
    }
    const stay = await Stay.findById(student.currentStayId).session(session);
    if (!stay) throw notFound('Stay');
    if (input.checkoutDate < stay.admissionDate) {
      throw badRequest('Checkout date cannot be before the admission date', 'INVALID_CHECKOUT_DATE');
    }

    const wasReservation = stay.status === 'reserved';
    stay.set({
      status: wasReservation ? 'cancelled' : 'checked_out',
      actualCheckoutDate: input.checkoutDate,
      checkoutReason: input.reason,
    });
    await stay.save({ session });

    if (student.currentBedId) {
      await Bed.updateOne(
        { _id: student.currentBedId, currentStudentId: student._id },
        { $set: { status: 'available', currentStudentId: null, currentStayId: null } },
        { session },
      );
    }
    await BedAllocation.updateOne({ stayId: stay._id, to: null }, { $set: { to: input.checkoutDate } }, { session });

    student.set({ status: wasReservation ? 'lead' : 'checked_out', currentStayId: null, currentBedId: null });
    await student.save({ session });
    if (student.userId) {
      await Membership.updateOne(
        { organizationId: m.organizationId, userId: student.userId, role: 'student' },
        { $set: { status: 'archived' } },
        { session },
      );
    }
  });

  return getStudentDetail(m, studentId);
}
