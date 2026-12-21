/**
 * Domain vocabulary shared by the API, the mobile app and both web apps.
 * Values are stored in the database as-is, so never rename an existing value.
 */

export const ROLES = [
  'owner',
  'manager',
  'warden',
  'accountant',
  'mess_staff',
  'security',
  'student',
  'guardian',
] as const;
export type Role = (typeof ROLES)[number];

export const STAFF_ROLES = ['manager', 'warden', 'accountant', 'mess_staff', 'security'] as const;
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
};

export const MEMBERSHIP_STATUSES = ['active', 'suspended', 'archived'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

/** `all` also covers hostels the owner adds later. */
export const HOSTEL_ACCESS = ['all', 'selected'] as const;
export type HostelAccess = (typeof HOSTEL_ACCESS)[number];

export const ORG_STATUSES = ['trial', 'active', 'suspended', 'cancelled'] as const;
export type OrgStatus = (typeof ORG_STATUSES)[number];

export const HOSTEL_CATEGORIES = ['boys', 'girls', 'coliving'] as const;
export type HostelCategory = (typeof HOSTEL_CATEGORIES)[number];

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
export const MANUAL_BED_STATUSES = ['available', 'maintenance', 'blocked'] as const;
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

export const GUARDIAN_RELATIONS = ['father', 'mother', 'guardian', 'sibling', 'spouse', 'other'] as const;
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
