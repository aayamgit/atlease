/**
 * Domain vocabulary shared by the API, the mobile app and both web apps.
 * Values are stored in the database as-is, so never rename an existing value.
 */

/** Every OTP (login, tenant form, cash confirmation) has this many digits. */
export const OTP_LENGTH = 4;

export const ROLES = [
  'owner',
  'manager',
  'warden',
  'accountant',
  'mess_staff',
  'security',
  'student',
  'guardian',
  'support',
] as const;
export type Role = (typeof ROLES)[number];

export const STAFF_ROLES = ['manager', 'warden', 'accountant', 'mess_staff', 'security', 'support'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Owner',
  manager: 'Hostel Manager',
  warden: 'Warden',
  accountant: 'Accountant',
  mess_staff: 'Mess Staff',
  security: 'Security',
  student: 'Student',
  guardian: 'Parent / Guardian',
  support: 'Support staff',
};

/** Job titles for staff. Each comes with the app role it usually needs. */
export const STAFF_DESIGNATIONS = [
  'Hostel warden',
  'Manager',
  'Sweeper',
  'Cleaning staff',
  'Cook',
  'Helper',
  'Office boy',
  'Security guard',
  'Other',
] as const;
export type StaffDesignation = (typeof STAFF_DESIGNATIONS)[number];

export const DESIGNATION_ROLES: Record<StaffDesignation, StaffRole> = {
  'Hostel warden': 'warden',
  Manager: 'manager',
  Sweeper: 'support',
  'Cleaning staff': 'support',
  Cook: 'mess_staff',
  Helper: 'support',
  'Office boy': 'support',
  'Security guard': 'security',
  Other: 'support',
};

export const MEMBERSHIP_STATUSES = ['active', 'suspended', 'archived'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

/** `all` also covers hostels the owner adds later. */
export const HOSTEL_ACCESS = ['all', 'selected'] as const;
export type HostelAccess = (typeof HOSTEL_ACCESS)[number];

export const ORG_STATUSES = ['trial', 'active', 'suspended', 'cancelled'] as const;
export type OrgStatus = (typeof ORG_STATUSES)[number];

/** Who a person said they are when they signed up. Their real roles still come from memberships. */
export const SIGNUP_ACCOUNT_TYPES = ['owner', 'staff', 'student', 'guardian'] as const;
export type SignupAccountType = (typeof SIGNUP_ACCOUNT_TYPES)[number];

export const SIGNUP_ACCOUNT_TYPE_LABELS: Record<SignupAccountType, string> = {
  owner: 'Hostel Owner',
  staff: 'Hostel Warden / Manager',
  student: 'Student',
  guardian: 'Parent / Guardian',
};

/** A link sent to a new tenant to fill in their own admission form. */
export const INVITE_STATUSES = ['pending', 'submitted', 'cancelled', 'expired'] as const;
export type InviteStatus = (typeof INVITE_STATUSES)[number];
/** How long an admission link works. */
export const INVITE_TTL_DAYS = 7;

export const HOSTEL_CATEGORIES = ['boys', 'girls', 'coliving'] as const;
export type HostelCategory = (typeof HOSTEL_CATEGORIES)[number];

export const HOSTEL_CATEGORY_LABELS: Record<HostelCategory, string> = {
  boys: 'Boys',
  girls: 'Girls',
  coliving: 'Co-ed',
};

/** What kind of place a hostel record is. */
export const UNIT_TYPES = ['hostel', 'pg', 'other'] as const;
export type UnitType = (typeof UNIT_TYPES)[number];

export const UNIT_TYPE_LABELS: Record<UnitType, string> = {
  hostel: 'Hostel',
  pg: 'PG',
  other: 'Other',
};

/** Which part of the hostel a photo shows. */
export const HOSTEL_PHOTO_CATEGORIES = ['exterior', 'rooms', 'mess', 'office', 'lobby', 'washroom'] as const;
export type HostelPhotoCategory = (typeof HOSTEL_PHOTO_CATEGORIES)[number];

export const HOSTEL_PHOTO_CATEGORY_LABELS: Record<HostelPhotoCategory, string> = {
  exterior: 'Exterior',
  rooms: 'Rooms',
  mess: 'Mess',
  office: 'Office',
  lobby: 'Lobby',
  washroom: 'Washroom',
};

/** Hostel photos: how many each category may have, how many in all, and the largest upload accepted. */
export const MAX_PHOTOS_BY_CATEGORY: Record<HostelPhotoCategory, number> = {
  exterior: 4,
  rooms: 8,
  mess: 4,
  office: 2,
  lobby: 4,
  washroom: 4,
};
export const MAX_HOSTEL_PHOTOS = Object.values(MAX_PHOTOS_BY_CATEGORY).reduce((a, b) => a + b, 0);
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const PHOTO_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type PhotoContentType = (typeof PHOTO_CONTENT_TYPES)[number];

/** Where a tenant studies or works. The `course` field holds class / course / degree / designation. */
export const INSTITUTION_TYPES = ['school', 'coaching', 'college', 'office', 'other'] as const;
export type InstitutionType = (typeof INSTITUTION_TYPES)[number];

export const INSTITUTION_TYPE_LABELS: Record<InstitutionType, string> = {
  school: 'School',
  coaching: 'Coaching',
  college: 'College',
  office: 'Office',
  other: 'Other',
};

/** What the `course` field is called for each type; null = not asked. */
export const INSTITUTION_DETAIL_LABELS: Record<InstitutionType, string | null> = {
  school: 'Class',
  coaching: 'Course',
  college: 'Degree',
  office: 'Designation',
  other: null,
};

/* ---------------------------------- mess ---------------------------------- */

export const MEALS = ['breakfast', 'lunch', 'snacks', 'dinner'] as const;
export type Meal = (typeof MEALS)[number];
export const MEAL_LABELS: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', snacks: 'Snacks', dinner: 'Dinner' };

/** Days of the week, Monday first, for the weekly menu. */
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export const WEEKDAY_LABELS: Record<Weekday, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
};

/* ------------------------------- in and out ------------------------------- */

export const MOVEMENT_TYPES = ['out', 'in'] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/** Night roll call. */
export const NIGHT_STATUSES = ['present', 'absent', 'leave'] as const;
export type NightStatus = (typeof NIGHT_STATUSES)[number];
export const NIGHT_STATUS_LABELS: Record<NightStatus, string> = { present: 'Present', absent: 'Absent', leave: 'On leave' };

/* -------------------------------- expenses -------------------------------- */

/**
 * What money was spent on. `salary_advance` is money given to a staff member during the month;
 * it counts towards that month's salary, so less is left to pay at the month's end.
 */
export const EXPENSE_CATEGORIES = [
  'salary',
  'salary_advance',
  'electricity',
  'water',
  'groceries',
  'maintenance',
  'rent',
  'internet',
  'cleaning',
  'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  salary: 'Salary',
  salary_advance: 'Salary advance',
  electricity: 'Electricity',
  water: 'Water',
  groceries: 'Groceries / mess',
  maintenance: 'Repairs & maintenance',
  rent: 'Building rent',
  internet: 'Internet',
  cleaning: 'Cleaning',
  other: 'Other',
};

/** Categories that are paid to a staff member and count towards their salary. */
export const SALARY_EXPENSE_CATEGORIES = ['salary', 'salary_advance'] as const;

/** How an expense was paid. */
export const EXPENSE_PAY_MODES = ['cash', 'upi', 'bank_transfer', 'card', 'cheque'] as const;
export type ExpensePayMode = (typeof EXPENSE_PAY_MODES)[number];
export const EXPENSE_PAY_MODE_LABELS: Record<ExpensePayMode, string> = {
  cash: 'Cash',
  upi: 'UPI',
  bank_transfer: 'Bank transfer',
  card: 'Card',
  cheque: 'Cheque',
};

/** Photos and papers kept for a staff member. */
export const STAFF_DOCUMENT_KINDS = ['staff_photo', 'staff_id_proof'] as const;
export type StaffDocumentKind = (typeof STAFF_DOCUMENT_KINDS)[number];
export const STAFF_DOCUMENT_LABELS: Record<StaffDocumentKind, string> = {
  staff_photo: 'Photo',
  staff_id_proof: 'Aadhaar card',
};

/** Photos and papers a tenant adds to their admission form. */
export const STUDENT_DOCUMENT_KINDS = [
  'student_photo',
  'guardian_photo',
  'student_id_proof',
  'guardian_id_proof',
  'institution_id',
] as const;
export type StudentDocumentKind = (typeof STUDENT_DOCUMENT_KINDS)[number];

export const STUDENT_DOCUMENT_LABELS: Record<StudentDocumentKind, string> = {
  student_photo: 'Your photo',
  guardian_photo: 'Parent photo',
  student_id_proof: 'Your Aadhaar card',
  guardian_id_proof: 'Father / mother Aadhaar card',
  institution_id: 'College / office ID card',
};

/** Photos or a PDF, up to MAX_PHOTO_BYTES. */
export const DOCUMENT_CONTENT_TYPES = [...PHOTO_CONTENT_TYPES, 'application/pdf'] as const;

export const HOSTEL_STATUSES = ['active', 'archived'] as const;
export type HostelStatus = (typeof HOSTEL_STATUSES)[number];

export const LATE_FEE_MODES = ['none', 'flat', 'per_day'] as const;
export type LateFeeMode = (typeof LATE_FEE_MODES)[number];

export const ROOM_TYPES = ['single', 'double', 'triple', 'dormitory'] as const;
export type RoomType = (typeof ROOM_TYPES)[number];

/** Beds per room type. Dormitories have no fixed size, so the bed count is given explicitly. */
export const ROOM_TYPE_CAPACITY: Record<RoomType, number | null> = {
  single: 1,
  double: 2,
  triple: 3,
  dormitory: null,
};

export const WASHROOM_TYPES = ['attached', 'common'] as const;
export type WashroomType = (typeof WASHROOM_TYPES)[number];

export const ROOM_STATUSES = ['active', 'maintenance', 'blocked'] as const;
export type RoomStatus = (typeof ROOM_STATUSES)[number];

export const BED_STATUSES = ['available', 'occupied', 'reserved', 'maintenance', 'blocked', 'notice'] as const;
export type BedStatus = (typeof BED_STATUSES)[number];

/** Statuses staff may set by hand. The others change only through admission, transfer and checkout. */
/**
 * Statuses the owner can set by hand. "reserved" here keeps a bed for someone without a form or
 * admission (a hold); beds reserved by an admission or a form link are not changed this way.
 */
export const MANUAL_BED_STATUSES = ['available', 'reserved', 'maintenance', 'blocked'] as const;
export type ManualBedStatus = (typeof MANUAL_BED_STATUSES)[number];

export const STUDENT_STATUSES = [
  'lead',
  'reserved',
  'active',
  'on_leave',
  'notice',
  'checked_out',
  'blacklisted',
] as const;
export type StudentStatus = (typeof STUDENT_STATUSES)[number];

/** Students in these statuses hold a bed. */
export const RESIDENT_STUDENT_STATUSES = ['reserved', 'active', 'on_leave', 'notice'] as const;

export const STAY_STATUSES = ['reserved', 'active', 'notice', 'checked_out', 'cancelled'] as const;
export type StayStatus = (typeof STAY_STATUSES)[number];

export const ALLOCATION_KINDS = ['admission', 'transfer'] as const;
export type AllocationKind = (typeof ALLOCATION_KINDS)[number];

export const GENDERS = ['male', 'female', 'other'] as const;
export type Gender = (typeof GENDERS)[number];

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];

export const FOOD_PREFERENCES = ['veg', 'non_veg', 'jain', 'eggetarian'] as const;
export type FoodPreference = (typeof FOOD_PREFERENCES)[number];

export const ID_PROOF_TYPES = ['aadhaar', 'pan', 'passport', 'driving_license', 'voter_id', 'other'] as const;
export type IdProofType = (typeof ID_PROOF_TYPES)[number];

export const GUARDIAN_RELATIONS = ['father', 'mother', 'guardian', 'sibling', 'spouse', 'other', 'local_guardian'] as const;
export type GuardianRelation = (typeof GUARDIAN_RELATIONS)[number];

export const DEVICE_PLATFORMS = ['android', 'ios', 'web'] as const;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];

/* --------------------------------- fees ---------------------------------- */

export const CHARGE_CATEGORIES = [
  'rent',
  'admission',
  'caution',
  'mess',
  'electricity',
  'laundry',
  'maintenance',
  'late_fee',
  'damage',
  'transport',
  'other',
] as const;
export type ChargeCategory = (typeof CHARGE_CATEGORIES)[number];

/** Categories staff may bill by hand. Rent, caution and late fees are created by the system. */
export const MANUAL_CHARGE_CATEGORIES = [
  'admission',
  'mess',
  'electricity',
  'laundry',
  'maintenance',
  'damage',
  'transport',
  'other',
] as const;
export type ManualChargeCategory = (typeof MANUAL_CHARGE_CATEGORIES)[number];

export const CHARGE_CATEGORY_LABELS: Record<ChargeCategory, string> = {
  rent: 'Hostel rent',
  admission: 'Admission fee',
  caution: 'Caution money',
  mess: 'Mess fee',
  electricity: 'Electricity',
  laundry: 'Laundry',
  maintenance: 'Maintenance',
  late_fee: 'Late fee',
  damage: 'Damage charges',
  transport: 'Transport',
  other: 'Other',
};

/** rent: periodic rent bill. caution: refundable deposit (kept out of income). charge: one-off bill. */
export const INVOICE_KINDS = ['rent', 'caution', 'charge'] as const;
export type InvoiceKind = (typeof INVOICE_KINDS)[number];

export const INVOICE_STATUSES = ['open', 'paid', 'void'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const BILLING_CYCLES = ['monthly', 'quarterly', 'half_yearly', 'annual'] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];

export const BILLING_CYCLE_MONTHS: Record<BillingCycle, number> = {
  monthly: 1,
  quarterly: 3,
  half_yearly: 6,
  annual: 12,
};

export const PAYMENT_MODES = ['cash', 'upi', 'bank_transfer', 'cheque', 'pos', 'cashfree', 'other'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

/** Modes staff record by hand. Cashfree payments are only recorded after Cashfree confirms them. */
export const OFFLINE_PAYMENT_MODES = ['cash', 'upi', 'bank_transfer', 'cheque', 'pos', 'other'] as const;
export type OfflinePaymentMode = (typeof OFFLINE_PAYMENT_MODES)[number];

export const PAYMENT_MODE_LABELS: Record<PaymentMode, string> = {
  cash: 'Cash',
  upi: 'UPI',
  bank_transfer: 'Bank transfer',
  cheque: 'Cheque',
  pos: 'Card (POS)',
  cashfree: 'Online (Cashfree)',
  other: 'Other',
};

export const PAYMENT_STATUSES = ['success', 'void'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const CAUTION_ENTRY_KINDS = ['collected', 'reversal', 'deduction', 'refund', 'forfeit'] as const;
export type CautionEntryKind = (typeof CAUTION_ENTRY_KINDS)[number];

export const GATEWAY_ENVIRONMENTS = ['sandbox', 'production'] as const;
export type GatewayEnvironment = (typeof GATEWAY_ENVIRONMENTS)[number];

/** Our view of a Cashfree order. */
export const GATEWAY_ORDER_STATUSES = ['active', 'paid', 'expired'] as const;
export type GatewayOrderStatus = (typeof GATEWAY_ORDER_STATUSES)[number];

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';
