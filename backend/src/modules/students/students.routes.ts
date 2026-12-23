import {
  admitStudentSchema,
  checkoutStudentSchema,
  DOCUMENT_CONTENT_TYPES,
  documentKindQuerySchema,
  MAX_PHOTO_BYTES,
  studentListQuerySchema,
  transferBedSchema,
  updateStudentSchema,
  type StudentHomeDTO,
  type MessMenuDTO,
  type StudentMessMenuDTO,
} from '@atlease/shared';
import express, { Router } from 'express';
import { audit } from '../../lib/audit';
import { getAuth, getMembership } from '../../lib/auth-context';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { idOf, idParam } from '../../lib/ids';
import { sniffDocumentType, storage, storageKey } from '../../lib/storage';
import { parse } from '../../lib/validate';
import { requirePermission, requireRole } from '../../middleware/auth';
import { getHostel } from '../../middleware/hostel-scope';
import { MessMenu } from '../../models/daily';
import { Bed, Floor, Hostel, Room } from '../../models/property';
import { Stay, Student } from '../../models/residents';
import { toHostelDTO } from '../hostels/hostels.dto';
import { toStayDTO } from './students.dto';
import {
  admitStudent,
  checkoutStudent,
  getStudentDetail,
  listStudents,
  transferStudent,
  updateStudent,
} from './students.service';

/** Mounted at /v1/hostels/:hostelId/admissions behind loadHostel. */
export const admissionsRouter = Router({ mergeParams: true });

admissionsRouter.post('/', requirePermission('student.manage'), async (req, res) => {
  const input = parse(admitStudentSchema, req.body);
  const student = await admitStudent(getMembership(req), getAuth(req).userId, getHostel(res), input);
  await audit(req, {
    action: 'student.admit',
    entityType: 'Student',
    entityId: student.id,
    meta: { bedId: input.bedId, admissionDate: input.admissionDate },
  });
  res.status(201).json({ data: student });
});

/** Mounted at /v1/students. */
export const studentsRouter = Router();

studentsRouter.get('/', requirePermission('student.read'), async (req, res) => {
  const query = parse(studentListQuerySchema, req.query);
  res.json(await listStudents(getMembership(req), query));
});

studentsRouter.get('/:studentId', requirePermission('student.read'), async (req, res) => {
  res.json({ data: await getStudentDetail(getMembership(req), idParam(req.params.studentId, 'Student')) });
});

/**
 * Adds a student's photo or ID paper from the app (raw body: a photo or a PDF, up to 5 MB) with
 * `?kind=...`. A new one of the same kind replaces the old.
 */
studentsRouter.post(
  '/:studentId/documents',
  requirePermission('student.manage'),
  express.raw({ type: [...DOCUMENT_CONTENT_TYPES], limit: MAX_PHOTO_BYTES }),
  async (req, res) => {
    const studentId = idParam(req.params.studentId, 'Student');
    const { kind } = parse(documentKindQuerySchema, req.query);
    const m = getMembership(req);
    await getStudentDetail(m, studentId); // "not found" outside the member's hostels
    if (!storage.isConfigured()) throw new AppError(503, 'STORAGE_NOT_CONFIGURED', 'File upload is not set up on this server yet.');
    const body: unknown = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) throw badRequest('Send a photo or a PDF of up to 5 MB', 'INVALID_FILE');
    const contentType = sniffDocumentType(body);
    if (!contentType) throw badRequest('This file is not a photo (JPEG, PNG, WebP) or a PDF', 'INVALID_FILE');

    const ext = contentType === 'application/pdf' ? 'pdf' : contentType === 'image/jpeg' ? 'jpg' : contentType.slice('image/'.length);
    const key = storageKey(`students/${m.organizationId}/${studentId}/${kind}-${Date.now().toString(36)}.${ext}`);
    await storage.put(key, body, contentType);
    const before = await Student.findById(studentId).select('documents').lean();
    await Student.updateOne({ _id: studentId }, { $pull: { documents: { kind } } });
    await Student.updateOne({ _id: studentId }, { $push: { documents: { kind, key, contentType, size: body.length } } });
    for (const old of before?.documents?.filter((d) => d.kind === kind) ?? []) await storage.delete(old.key);
    await audit(req, { action: 'student.document.add', entityType: 'Student', entityId: studentId, meta: { kind } });
    res.status(201).json({ data: await getStudentDetail(m, studentId) });
  },
);

/** Streams a student's photo or ID paper. Only for members who can see the student. */
studentsRouter.get('/:studentId/documents/:documentId', requirePermission('student.read'), async (req, res) => {
  const studentId = idParam(req.params.studentId, 'Student');
  const documentId = idParam(req.params.documentId, 'Document');
  // Throws "not found" for students outside the member's hostels.
  await getStudentDetail(getMembership(req), studentId);
  const student = await Student.findById(studentId).select('documents').lean();
  const doc = student?.documents?.find((d) => String(d._id) === documentId);
  if (!doc) throw notFound('Document');
  const object = await storage.get(doc.key);
  res.setHeader('Content-Type', doc.contentType);
  if (object.size !== undefined) res.setHeader('Content-Length', String(object.size));
  res.setHeader('Cache-Control', 'private, max-age=86400');
  object.body.on('error', () => res.destroy());
  object.body.pipe(res);
});

studentsRouter.patch('/:studentId', requirePermission('student.manage'), async (req, res) => {
  const input = parse(updateStudentSchema, req.body);
  const studentId = idParam(req.params.studentId, 'Student');
  const student = await updateStudent(getMembership(req), studentId, input);
  await audit(req, { action: 'student.update', entityType: 'Student', entityId: studentId, meta: { fields: Object.keys(input) } });
  res.json({ data: student });
});

studentsRouter.post('/:studentId/transfer', requirePermission('student.manage'), async (req, res) => {
  const input = parse(transferBedSchema, req.body);
  const studentId = idParam(req.params.studentId, 'Student');
  const student = await transferStudent(getMembership(req), getAuth(req).userId, studentId, input);
  await audit(req, { action: 'student.transfer', entityType: 'Student', entityId: studentId, meta: { toBedId: input.toBedId } });
  res.json({ data: student });
});

studentsRouter.post('/:studentId/checkout', requirePermission('student.checkout'), async (req, res) => {
  const input = parse(checkoutStudentSchema, req.body);
  const studentId = idParam(req.params.studentId, 'Student');
  const student = await checkoutStudent(getMembership(req), studentId, input);
  await audit(req, { action: 'student.checkout', entityType: 'Student', entityId: studentId, meta: { checkoutDate: input.checkoutDate } });
  res.json({ data: student });
});

/* ------------------------- /v1/student (self-service) ------------------------ */

export const studentSelfRouter = Router();
studentSelfRouter.use(requireRole('student'));

/** The weekly mess menu of the tenant's hostel; nothing when it serves no food. */
studentSelfRouter.get('/mess/menu', async (req, res) => {
  const m = getMembership(req);
  const student = m.studentId ? await Student.findOne({ _id: m.studentId, organizationId: m.organizationId }).select('hostelId').lean() : null;
  const hostel = student?.hostelId ? await Hostel.findById(student.hostelId).select('name messEnabled').lean() : null;
  const on = Boolean(hostel) && hostel?.messEnabled !== false;
  const menu = on && hostel ? await MessMenu.findOne({ hostelId: hostel._id }).lean() : null;
  const data: StudentMessMenuDTO = {
    messEnabled: on,
    hostelName: hostel?.name ?? null,
    menu: on && hostel ? { hostelId: idOf(hostel._id), days: (menu?.days ?? {}) as MessMenuDTO['days'], updatedAt: menu?.updatedAt?.toISOString() ?? null } : null,
  };
  res.json({ data });
});

studentSelfRouter.get('/home', async (req, res) => {
  const m = getMembership(req);
  const student = m.studentId ? await Student.findOne({ _id: m.studentId, organizationId: m.organizationId }).lean() : null;
  if (!student) throw notFound('Student');

  const [hostel, bed, stay] = await Promise.all([
    student.hostelId ? Hostel.findById(student.hostelId).lean() : null,
    student.currentBedId ? Bed.findById(student.currentBedId).lean() : null,
    student.currentStayId ? Stay.findById(student.currentStayId).lean() : null,
  ]);
  const [room, floor] = bed
    ? await Promise.all([Room.findById(bed.roomId).lean(), Floor.findById(bed.floorId).lean()])
    : [null, null];

  const hostelDTO = hostel ? toHostelDTO(hostel) : null;
  const home: StudentHomeDTO = {
    student: { id: idOf(student._id), name: student.name, status: student.status },
    hostel: hostelDTO
      ? { id: hostelDTO.id, name: hostelDTO.name, address: hostelDTO.address, contactPhone: hostelDTO.contactPhone }
      : null,
    bed:
      bed && room && floor
        ? { label: bed.label, roomNumber: room.number, floorName: floor.name, roomType: room.type }
        : null,
    stay: stay ? toStayDTO(stay) : null,
  };
  res.json({ data: home });
});
