import type { AllocationDTO, StayDTO, StudentDetailDTO, StudentListItemDTO } from '@atlease/shared';
import type { AdmissionInviteDoc } from '../../models/invites';
import type { Types } from 'mongoose';
import { idOf } from '../../lib/ids';
import type {
  AllocationRecord as AllocationLean,
  StayRecord as StayLean,
  StudentRecord as StudentLean,
} from '../../models/residents';

export interface ListContext {
  hostels: ReadonlyMap<string, { id: string; name: string; code: string }>;
  bedLabels: ReadonlyMap<string, string>;
  stays: ReadonlyMap<string, StayLean>;
}

const optionalId = (id: Types.ObjectId | null | undefined) => (id ? idOf(id) : null);

export function toStayDTO(s: StayLean): StayDTO {
  return {
    id: idOf(s._id),
    hostelId: idOf(s.hostelId),
    status: s.status,
    admissionDate: s.admissionDate,
    expectedCheckoutDate: s.expectedCheckoutDate ?? null,
    actualCheckoutDate: s.actualCheckoutDate ?? null,
    monthlyRent: s.monthlyRent,
    cautionMoney: s.cautionMoney,
    notes: s.notes ?? null,
  };
}

export function toAllocationDTO(a: AllocationLean): AllocationDTO {
  return {
    id: idOf(a._id),
    hostelId: idOf(a.hostelId),
    bedId: idOf(a.bedId),
    bedLabel: a.bedLabel,
    from: a.from,
    to: a.to ?? null,
    kind: a.kind,
    reason: a.reason ?? null,
  };
}

type InviteLean = Pick<
  AdmissionInviteDoc,
  '_id' | 'hostelId' | 'bedId' | 'name' | 'phone' | 'admissionDate' | 'expectedCheckoutDate'
>;

export function toStudentListItemDTO(s: StudentLean, ctx: ListContext): StudentListItemDTO {
  const hostelId = optionalId(s.hostelId);
  const stayId = optionalId(s.currentStayId);
  const bedId = optionalId(s.currentBedId);
  const photo = [...(s.documents ?? [])].reverse().find((d) => d.kind === 'student_photo' && d.contentType.startsWith('image/'));
  return {
    id: idOf(s._id),
    name: s.name,
    phone: s.phone,
    memberCode: s.memberCode ?? null,
    gender: s.gender,
    status: s.status,
    photoUrl: s.photoUrl ?? null,
    hostel: hostelId ? (ctx.hostels.get(hostelId) ?? null) : null,
    bedLabel: bedId ? (ctx.bedLabels.get(bedId) ?? null) : null,
    institutionName: s.institution?.name ?? null,
    admissionDate: stayId ? (ctx.stays.get(stayId)?.admissionDate ?? null) : null,
    expectedCheckoutDate: stayId ? (ctx.stays.get(stayId)?.expectedCheckoutDate ?? null) : null,
    photoPath: photo ? `/v1/students/${idOf(s._id)}/documents/${idOf(photo._id)}` : null,
    pendingInviteId: null,
  };
}

/** Someone who was sent an admission link and has not filled in the form: shown as reserved. */
export function inviteToListItemDTO(i: InviteLean, ctx: ListContext): StudentListItemDTO {
  return {
    id: idOf(i._id),
    name: i.name,
    phone: i.phone,
    memberCode: null,
    gender: null,
    status: 'reserved',
    photoUrl: null,
    hostel: ctx.hostels.get(idOf(i.hostelId)) ?? null,
    bedLabel: ctx.bedLabels.get(idOf(i.bedId)) ?? null,
    institutionName: null,
    admissionDate: i.admissionDate,
    expectedCheckoutDate: i.expectedCheckoutDate ?? null,
    photoPath: null,
    pendingInviteId: idOf(i._id),
  };
}

export function toStudentDetailDTO(
  s: StudentLean,
  ctx: ListContext,
  stays: StayLean[],
  allocations: AllocationLean[],
): StudentDetailDTO {
  const currentStayId = optionalId(s.currentStayId);
  const current = currentStayId ? stays.find((st) => idOf(st._id) === currentStayId) : undefined;
  return {
    ...toStudentListItemDTO(s, ctx),
    gender: s.gender,
    email: s.email ?? null,
    dob: s.dob ?? null,
    bloodGroup: s.bloodGroup ?? null,
    permanentAddress: s.permanentAddress
      ? {
          line1: s.permanentAddress.line1,
          line2: s.permanentAddress.line2 ?? null,
          district: s.permanentAddress.district ?? null,
          city: s.permanentAddress.city,
          state: s.permanentAddress.state,
          pincode: s.permanentAddress.pincode,
        }
      : null,
    idProof: s.idProofType && s.idProofLast4 ? { type: s.idProofType, last4: s.idProofLast4 } : null,
    institution: s.institution?.name
      ? {
          type: s.institution.type ?? null,
          name: s.institution.name,
          course: s.institution.course ?? null,
          year: s.institution.year ?? null,
          studentId: s.institution.studentId ?? null,
          address: s.institution.address ?? null,
          contactPhone: s.institution.contactPhone ?? null,
        }
      : null,
    documents: (s.documents ?? []).map((d) => ({
      id: idOf(d._id),
      kind: d.kind,
      contentType: d.contentType,
      path: `/v1/students/${idOf(s._id)}/documents/${idOf(d._id)}`,
    })),
    guardians: s.guardians.map((g) => ({
      name: g.name,
      relation: g.relation,
      phone: g.phone,
      altPhone: g.altPhone ?? null,
      address: g.address ?? null,
      isEmergencyContact: g.isEmergencyContact,
    })),
    foodPreference: s.foodPreference ?? null,
    medicalNotes: s.medicalNotes ?? null,
    currentStay: current ? toStayDTO(current) : null,
    stays: stays.map(toStayDTO),
    allocations: allocations.map(toAllocationDTO),
    createdAt: s.createdAt.toISOString(),
  };
}
