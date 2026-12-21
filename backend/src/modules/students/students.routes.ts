import {
  admitStudentSchema,
  checkoutStudentSchema,
  studentListQuerySchema,
  transferBedSchema,
  updateStudentSchema,
  type StudentHomeDTO,
} from '@atlease/shared';
import { Router } from 'express';
import { audit } from '../../lib/audit';
import { getAuth, getMembership } from '../../lib/auth-context';
import { notFound } from '../../lib/errors';
import { idOf, idParam } from '../../lib/ids';
import { parse } from '../../lib/validate';
import { requirePermission, requireRole } from '../../middleware/auth';
import { getHostel } from '../../middleware/hostel-scope';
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
