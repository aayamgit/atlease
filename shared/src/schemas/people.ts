import { z } from 'zod';
import {
  BLOOD_GROUPS,
  FOOD_PREFERENCES,
  GENDERS,
  GUARDIAN_RELATIONS,
  HOSTEL_ACCESS,
  ID_PROOF_TYPES,
  INSTITUTION_TYPES,
  STAFF_ROLES,
  STUDENT_STATUSES,
} from '../constants';
import { PERMISSIONS } from '../permissions';
import {
  addressSchema,
  emailSchema,
  isoDateSchema,
  nameSchema,
  objectIdSchema,
  paginationSchema,
  paiseSchema,
  phoneSchema,
} from './common';
import { billingSetupSchema } from './finance';

/* ---------------------------------- staff --------------------------------- */

const permissionListSchema = z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length);

/** A staff member's personal details and pay, kept by the business. */
export const staffProfileSchema = z.object({
  /** Job title, e.g. "Cook" or "Head warden". The role decides what they can do in the app. */
  designation: z.string().trim().max(60).optional(),
  gender: z.enum(GENDERS).optional(),
  dob: isoDateSchema.optional(),
  /** Permanent (home) address. */
  address: z.string().trim().max(300).optional(),
  /** Where they live now, near the hostel. */
  localAddress: z.string().trim().max(300).optional(),
  emergencyPhone: phoneSchema.optional(),
  /** Monthly salary in paise. */
  monthlySalary: paiseSchema.default(0),
  joiningDate: isoDateSchema.optional(),
});
export type StaffProfileInput = z.infer<typeof staffProfileSchema>;

export const updateStaffProfileSchema = z.object({
  /** Their name as the business knows it (fixes a typo made when adding them). */
  name: nameSchema.optional(),
  designation: z.string().trim().max(60).optional(),
  gender: z.enum(GENDERS).optional(),
  dob: isoDateSchema.optional(),
  address: z.string().trim().max(300).optional(),
  localAddress: z.string().trim().max(300).optional(),
  emergencyPhone: phoneSchema.optional(),
  monthlySalary: paiseSchema.optional(),
  joiningDate: isoDateSchema.optional(),
});

export const inviteStaffSchema = z
  .object({
    phone: phoneSchema,
    name: nameSchema,
    role: z.enum(STAFF_ROLES),
    profile: staffProfileSchema.optional(),
    hostelAccess: z.enum(HOSTEL_ACCESS).default('selected'),
    hostelIds: z.array(objectIdSchema).max(500).default([]),
    extraPermissions: permissionListSchema.default([]),
    revokedPermissions: permissionListSchema.default([]),
  })
  .refine((v) => v.hostelAccess === 'all' || v.hostelIds.length > 0, {
    message: 'Select at least one hostel',
    path: ['hostelIds'],
  });
export type InviteStaffInput = z.infer<typeof inviteStaffSchema>;

export const updateStaffSchema = z.object({
  role: z.enum(STAFF_ROLES).optional(),
  hostelAccess: z.enum(HOSTEL_ACCESS).optional(),
  hostelIds: z.array(objectIdSchema).max(500).optional(),
  extraPermissions: permissionListSchema.optional(),
  revokedPermissions: permissionListSchema.optional(),
  status: z.enum(['active', 'suspended']).optional(),
});
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;

/* -------------------------------- students -------------------------------- */

export const guardianSchema = z.object({
  name: nameSchema,
  relation: z.enum(GUARDIAN_RELATIONS),
  phone: phoneSchema,
  altPhone: phoneSchema.optional(),
  address: z.string().trim().max(300).optional(),
  isEmergencyContact: z.boolean().default(false),
});

export const idProofInputSchema = z.object({
  type: z.enum(ID_PROOF_TYPES),
  number: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s+/g, ''))
    .pipe(z.string().min(4).max(30)),
});

const studentProfileFields = {
  name: nameSchema,
  email: emailSchema.optional(),
  dob: isoDateSchema.optional(),
  gender: z.enum(GENDERS),
  bloodGroup: z.enum(BLOOD_GROUPS).optional(),
  permanentAddress: addressSchema.optional(),
  idProof: idProofInputSchema.optional(),
  institution: z
    .object({
      type: z.enum(INSTITUTION_TYPES).optional(),
      name: z.string().trim().min(2).max(150),
      course: z.string().trim().max(100).optional(),
      year: z.string().trim().max(20).optional(),
      studentId: z.string().trim().max(50).optional(),
      address: z.string().trim().max(300).optional(),
      contactPhone: phoneSchema.optional(),
    })
    .optional(),
  guardians: z.array(guardianSchema).max(4).default([]),
  foodPreference: z.enum(FOOD_PREFERENCES).optional(),
  medicalNotes: z.string().trim().max(1000).optional(),
};

export const studentProfileSchema = z.object({ phone: phoneSchema, ...studentProfileFields });
export type StudentProfileInput = z.infer<typeof studentProfileSchema>;

/** Phone changes are not allowed here: the phone number is the student's login. */
export const updateStudentSchema = z.object({
  name: nameSchema.optional(),
  email: emailSchema.optional(),
  dob: isoDateSchema.optional(),
  gender: z.enum(GENDERS).optional(),
  bloodGroup: z.enum(BLOOD_GROUPS).optional(),
  permanentAddress: addressSchema.optional(),
  idProof: idProofInputSchema.optional(),
  institution: studentProfileFields.institution,
  guardians: z.array(guardianSchema).max(4).optional(),
  foodPreference: z.enum(FOOD_PREFERENCES).optional(),
  medicalNotes: z.string().trim().max(1000).optional(),
  /** Current stay: when they are expected to leave (after the joining date). */
  expectedCheckoutDate: isoDateSchema.optional(),
  /** Current stay: agreed rent per month in paise. Applies to bills made from now on. */
  monthlyRent: paiseSchema.optional(),
});
export type UpdateStudentInput = z.infer<typeof updateStudentSchema>;

export const admitStudentSchema = z
  .object({
    student: studentProfileSchema,
    bedId: objectIdSchema,
    admissionDate: isoDateSchema,
    /** Required: when the tenant is expected to leave. */
    expectedCheckoutDate: isoDateSchema,
    /** Agreed rent per month in paise. Defaults to the bed's or room's rent. */
    monthlyRent: paiseSchema.optional(),
    /** Defaults to the room's caution money. */
    cautionMoney: paiseSchema.optional(),
    notes: z.string().trim().max(500).optional(),
    billing: billingSetupSchema.prefault({}),
  })
  .refine((v) => v.expectedCheckoutDate > v.admissionDate, {
    message: 'Check-out date must be after the joining date',
    path: ['expectedCheckoutDate'],
  });
export type AdmitStudentInput = z.infer<typeof admitStudentSchema>;

export const transferBedSchema = z.object({
  toBedId: objectIdSchema,
  /** New agreed rent; keeps the current rent when left out. */
  monthlyRent: paiseSchema.optional(),
  reason: z.string().trim().max(300).optional(),
});
export type TransferBedInput = z.infer<typeof transferBedSchema>;

export const checkoutStudentSchema = z.object({
  checkoutDate: isoDateSchema,
  reason: z.string().trim().max(300).optional(),
});
export type CheckoutStudentInput = z.infer<typeof checkoutStudentSchema>;

export const studentListQuerySchema = paginationSchema.extend({
  hostelId: objectIdSchema.optional(),
  /** Only tenants whose current bed is on this floor. */
  floorId: objectIdSchema.optional(),
  status: z.enum(STUDENT_STATUSES).optional(),
  q: z.string().trim().max(80).optional(),
  /** name: A to Z (default); newest: last added first. */
  sort: z.enum(['name', 'newest']).default('name'),
});
