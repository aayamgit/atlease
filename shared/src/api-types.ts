import type { UpiClaimStateDTO, UpiDirectDTO } from './upi-direct';
/**
 * Response shapes returned by the Atlease API. Money fields are integer paise;
 * calendar dates are "YYYY-MM-DD"; timestamps are ISO 8601 strings.
 */
import type {
  AllocationKind,
  BedStatus,
  BloodGroup,
  ChargeCategory,
  GatewayEnvironment,
  GatewayOrderStatus,
  InvoiceKind,
  InvoiceStatus,
  PaymentMode,
  PaymentStatus,
  FoodPreference,
  Gender,
  GuardianRelation,
  HostelAccess,
  HostelCategory,
  HostelPhotoCategory,
  ExpenseCategory,
  ExpensePayMode,
  Meal,
  MovementType,
  NightStatus,
  Weekday,
  InstitutionType,
  InviteStatus,
  StaffDocumentKind,
  HostelStatus,
  IdProofType,
  LateFeeMode,
  MembershipStatus,
  OrgStatus,
  Role,
  RoomStatus,
  RoomType,
  SignupAccountType,
  StayStatus,
  StudentDocumentKind,
  StudentStatus,
  UnitType,
  WashroomType,
} from './constants';
import type { Permission } from './permissions';

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}
export interface DataResponse<T> {
  data: T;
}
export interface PageMeta {
  page: number;
  limit: number;
  total: number;
}
export interface PaginatedResponse<T> {
  data: T[];
  meta: PageMeta;
}

/* ---------------------------------- auth ---------------------------------- */

export interface UserDTO {
  id: string;
  phone: string;
  name: string | null;
  email: string | null;
  /** Who they said they are at sign up; null for people added by a hostel. */
  signupAs: SignupAccountType | null;
}

export interface MembershipDTO {
  id: string;
  role: Role;
  status: MembershipStatus;
  organization: { id: string; name: string; status: OrgStatus };
  hostelAccess: HostelAccess;
  hostelIds: string[];
  /** Member IDs ("ASYN00001"), one per hostel the person works in. */
  memberCodes: MemberCodeDTO[];
  permissions: Permission[];
  studentId: string | null;
}

export interface MemberCodeDTO {
  hostelId: string;
  code: string;
}

export interface SessionInfoDTO {
  user: UserDTO;
  memberships: MembershipDTO[];
  activeMembershipId: string | null;
  isSuperAdmin: boolean;
}

export interface AuthTokensDTO {
  accessToken: string;
  refreshToken: string;
  /** Access token lifetime in seconds. */
  expiresIn: number;
}

export interface LoginResponseDTO extends AuthTokensDTO, SessionInfoDTO {
  isNewUser: boolean;
}

export interface RefreshResponseDTO {
  accessToken: string;
  expiresIn: number;
  /** Missing when a parallel request already rotated the refresh token: keep the stored one. */
  refreshToken?: string;
}

export interface SwitchMembershipResponseDTO {
  accessToken: string;
  expiresIn: number;
  activeMembershipId: string;
}

export interface OtpRequestResponseDTO {
  expiresIn: number;
  resendIn: number;
}

/* --------------------------------- hostels -------------------------------- */

export interface AddressDTO {
  line1: string;
  line2: string | null;
  district: string | null;
  city: string;
  state: string;
  pincode: string;
}

export interface HostelRulesDTO {
  checkInTime: string | null;
  checkOutTime: string | null;
  feeDueDay: number;
  gracePeriodDays: number;
  prorateFirstMonth: boolean;
  lateFee: { mode: LateFeeMode; amount: number };
}

export interface BedCountsDTO {
  total: number;
  available: number;
  occupied: number;
  reserved: number;
  maintenance: number;
  blocked: number;
  notice: number;
}

export interface HostelDTO {
  id: string;
  organizationId: string;
  name: string;
  code: string;
  unitType: UnitType;
  category: HostelCategory;
  status: HostelStatus;
  /** Null until the owner adds it. */
  address: AddressDTO | null;
  /** Main contact number: the first of `contactPhones`. */
  contactPhone: string | null;
  contactPhones: string[];
  email: string | null;
  website: string | null;
  /** What the owner said the place has; the real rooms and beds are counted separately. */
  totalRooms: number | null;
  totalBeds: number | null;
  /** The place serves food: mess menu and meals are on. */
  messEnabled: boolean;
  photos: HostelPhotoDTO[];
  rules: HostelRulesDTO;
  createdAt: string;
}

export interface HostelPhotoDTO {
  id: string;
  category: HostelPhotoCategory;
  /** API path that streams the photo, e.g. "/v1/hostels/<id>/photos/<photoId>". Needs the access token. */
  path: string;
}

export interface HostelSummaryDTO extends HostelDTO {
  roomCount: number;
  beds: BedCountsDTO;
  occupancyPct: number;
}

export interface FloorDTO {
  id: string;
  hostelId: string;
  name: string;
  level: number;
  block: string | null;
  roomCount: number;
}

export interface BedDTO {
  id: string;
  roomId: string;
  code: string;
  /** e.g. "SUN-205-B" */
  label: string;
  status: BedStatus;
  rentOverride: number | null;
  note: string | null;
  student: { id: string; name: string } | null;
  /** Kept for an admission form link (not by hand). */
  heldForLink: boolean;
}

export interface RoomDTO {
  id: string;
  hostelId: string;
  floorId: string;
  number: string;
  type: RoomType;
  ac: boolean;
  washroom: WashroomType;
  monthlyRent: number;
  cautionMoney: number;
  facilities: string[];
  status: RoomStatus;
  beds: BedDTO[];
}

export interface DashboardSummaryDTO {
  hostelCount: number;
  roomCount: number;
  beds: BedCountsDTO;
  /** (occupied + notice) / (total - maintenance - blocked), as a percentage with one decimal. */
  occupancyPct: number;
  students: { active: number; reserved: number; onNotice: number };
  admissionsThisMonth: number;
  checkoutsNext30Days: number;
  hostels: Array<{ id: string; name: string; code: string; beds: BedCountsDTO; occupancyPct: number }>;
  /** Fee numbers for this month; null for members without fee access. */
  finance: CollectionsSummaryDTO | null;
}

/* ---------------------------------- fees ---------------------------------- */

export interface InvoiceItemDTO {
  category: ChargeCategory;
  description: string;
  amount: number;
}

export interface InvoiceDTO {
  id: string;
  number: string;
  kind: InvoiceKind;
  status: InvoiceStatus;
  studentId: string;
  hostelId: string;
  periodFrom: string | null;
  periodTo: string | null;
  issueDate: string;
  dueDate: string;
  items: InvoiceItemDTO[];
  /** Sum of items minus discount. */
  total: number;
  discount: number;
  waived: number;
  paid: number;
  /** total - paid - waived */
  balance: number;
  /** Unpaid after the due date plus the hostel's grace period. */
  overdue: boolean;
  notes: string[];
  createdAt: string;
}

export interface ReceiptDTO {
  id: string;
  receiptNumber: string;
  studentId: string;
  studentName: string;
  hostelId: string;
  amount: number;
  mode: PaymentMode;
  reference: string | null;
  /** Who got the money (name, UPI number, name on the cheque), when written down. */
  paidTo: string | null;
  paidAt: string;
  collectedBy: { id: string; name: string | null } | null;
  remarks: string | null;
  allocations: Array<{ invoiceId: string; invoiceNumber: string; amount: number }>;
  /** Paid in advance: used automatically against the next invoices. */
  unallocated: number;
  status: PaymentStatus;
  voidReason: string | null;
  createdAt: string;
  /** Public link to the receipt PDF, to download or share. */
  pdfUrl: string | null;
}

export interface StudentAccountDTO {
  studentId: string;
  outstanding: number;
  overdue: number;
  /** Advance paid that is not yet used. */
  credit: number;
  cautionHeld: number;
  invoices: InvoiceDTO[];
  payments: ReceiptDTO[];
  /** True when the hostel accepts online payments (Cashfree is set up). */
  onlinePayments: boolean;
}

export interface CollectionsSummaryDTO {
  /** "YYYY-MM" */
  month: string;
  /** Rent and charges billed for the month (caution money excluded: it is a deposit). */
  billed: number;
  /** Money received in the month, all modes. */
  collected: number;
  collectedByMode: Partial<Record<PaymentMode, number>>;
  /** All unpaid balances, any month. */
  pending: number;
  /** Unpaid balances due by the end of `month`, older months included (later months' bills left out). */
  pendingTillThisMonth: number;
  /** Students who owe on those bills. */
  pendingTillThisMonthStudents: number;
  overdueAmount: number;
  overdueStudents: number;
  /** Caution money currently held (collected minus refunds and deductions). */
  cautionHeld: number;
}

export interface DuesItemDTO {
  student: {
    id: string;
    name: string;
    phone: string;
    bedLabel: string | null;
    hostel: { id: string; name: string; code: string } | null;
  };
  outstanding: number;
  overdue: number;
  oldestDueDate: string;
  daysOverdue: number;
  openInvoices: number;
}

export interface GatewayConfigDTO {
  provider: 'cashfree';
  configured: boolean;
  environment: GatewayEnvironment | null;
  appId: string | null;
  secretLast4: string | null;
  /** Where Cashfree sends payment updates; null when the API has no public https address. */
  webhookUrl: string | null;
  updatedAt: string | null;
}

export interface GatewayOrderDTO {
  orderId: string;
  paymentSessionId: string;
  environment: GatewayEnvironment;
  amount: number;
  invoiceIds: string[];
}

/** Someone who can take cash for a hostel: the owner or a staff member. */
export interface CashCollectorDTO {
  /** Membership id. */
  id: string;
  name: string;
  role: Role;
  /** The person using the app: no OTP needed. */
  isYou: boolean;
}

export interface CashRequestDTO {
  /** Null when no OTP is needed (the cash is with the person recording it). */
  confirmationId: string | null;
  otpRequired: boolean;
  collectorName: string;
  /** e.g. "+91 98•••••210" */
  phoneMasked: string | null;
  /** Seconds until the OTP expires. */
  expiresIn: number;
}

export interface GatewayOrderResultDTO {
  orderId: string;
  status: GatewayOrderStatus;
  receipt: ReceiptDTO | null;
  lastAttempt: { status: string; message: string | null } | null;
}

/* --------------------------------- people --------------------------------- */

export interface StaffDTO {
  /** Membership id. */
  id: string;
  user: { id: string; name: string | null; phone: string };
  role: Role;
  status: MembershipStatus;
  hostelAccess: HostelAccess;
  hostelIds: string[];
  memberCodes: MemberCodeDTO[];
  extraPermissions: Permission[];
  revokedPermissions: Permission[];
  permissions: Permission[];
  createdAt: string;
  /** Personal details and pay; null for the owner and for staff added before profiles existed. */
  profile: StaffProfileDTO | null;
  /** This month's salary: what was already given and what is left to pay. */
  salary: StaffSalaryDTO;
}

export interface StaffProfileDTO {
  designation: string | null;
  gender: Gender | null;
  dob: string | null;
  /** Permanent (home) address. */
  address: string | null;
  localAddress: string | null;
  emergencyPhone: string | null;
  monthlySalary: number;
  joiningDate: string | null;
  documents: Array<{ id: string; kind: StaffDocumentKind; contentType: string; path: string }>;
}

export interface StaffSalaryDTO {
  /** "YYYY-MM" */
  month: string;
  salary: number;
  /** Advances given during the month. */
  advances: number;
  /** Salary paid for the month (besides advances). */
  paid: number;
  /** Left to pay: salary - advances - paid, never below 0. */
  due: number;
}

export interface ExpenseDTO {
  id: string;
  category: ExpenseCategory;
  amount: number;
  /** "YYYY-MM-DD" */
  date: string;
  hostel: { id: string; name: string } | null;
  staff: { id: string; name: string | null } | null;
  /** Who was paid, for expenses other than salary. */
  party: string | null;
  payMode: ExpensePayMode | null;
  note: string | null;
  createdAt: string;
}

/** One month of spending: what was paid, by category, and the salaries still to pay. */
export interface ExpensesMonthDTO {
  month: string;
  /** Money actually paid out this month. */
  total: number;
  byCategory: Partial<Record<ExpenseCategory, number>>;
  /** Salaries left to pay for the month, across all staff. */
  salaryDue: number;
  expenses: ExpenseDTO[];
}

export interface GuardianDTO {
  name: string;
  relation: GuardianRelation;
  phone: string;
  altPhone: string | null;
  address: string | null;
  isEmergencyContact: boolean;
}

export interface StudentListItemDTO {
  id: string;
  name: string;
  phone: string;
  /** Member ID like "ASYN00001", given once the tenant has paid. */
  memberCode: string | null;
  /** Not known yet for someone who has not filled in their admission form. */
  gender: Gender | null;
  status: StudentStatus;
  photoUrl: string | null;
  hostel: { id: string; name: string; code: string } | null;
  bedLabel: string | null;
  institutionName: string | null;
  admissionDate: string | null;
  expectedCheckoutDate: string | null;
  /** API path of the tenant's photo (needs the access token), if one was added. */
  photoPath: string | null;
  /**
   * Set when this is not a tenant yet: a bed is kept for them and the admission link was sent, but
   * the form is not filled in. `id` is then the link's id, so there is no tenant page to open.
   */
  pendingInviteId: string | null;
}

export interface StayDTO {
  id: string;
  hostelId: string;
  status: StayStatus;
  admissionDate: string;
  expectedCheckoutDate: string | null;
  actualCheckoutDate: string | null;
  monthlyRent: number;
  cautionMoney: number;
  notes: string | null;
}

export interface AllocationDTO {
  id: string;
  hostelId: string;
  bedId: string;
  bedLabel: string;
  from: string;
  to: string | null;
  kind: AllocationKind;
  reason: string | null;
}

export interface StudentDetailDTO extends StudentListItemDTO {
  gender: Gender;
  email: string | null;
  dob: string | null;
  bloodGroup: BloodGroup | null;
  permanentAddress: AddressDTO | null;
  /** Only the last 4 digits are ever returned. */
  idProof: { type: IdProofType; last4: string } | null;
  institution: {
    type: InstitutionType | null;
    name: string;
    course: string | null;
    year: string | null;
    studentId: string | null;
    address: string | null;
    contactPhone: string | null;
  } | null;
  documents: StudentDocumentDTO[];
  guardians: GuardianDTO[];
  foodPreference: FoodPreference | null;
  medicalNotes: string | null;
  currentStay: StayDTO | null;
  stays: StayDTO[];
  allocations: AllocationDTO[];
  createdAt: string;
}

export interface StudentHomeDTO {
  student: { id: string; name: string; status: StudentStatus };
  hostel: { id: string; name: string; address: AddressDTO | null; contactPhone: string | null } | null;
  bed: { label: string; roomNumber: string; floorName: string; roomType: RoomType } | null;
  stay: StayDTO | null;
}

/* --------------------------------- platform -------------------------------- */

export interface PlatformStatsDTO {
  organizations: Record<OrgStatus, number> & { total: number };
  hostels: number;
  beds: number;
  activeStudents: number;
  users: number;
}

export interface DeleteAccountDTO {
  /** Set when a hostel owner closed the business: its data is deleted by this date ("YYYY-MM-DD"). */
  dataDeletedBy: string | null;
}

export interface PlatformOrgListItemDTO {
  id: string;
  name: string;
  status: OrgStatus;
  plan: string;
  trialEndsAt: string | null;
  createdAt: string;
  owner: { id: string; name: string | null; phone: string } | null;
  hostelCount: number;
  /** Names of the business's active hostels, first-added first, so a hostel can be spotted in the list. */
  hostelNames: string[];
  bedCount: number;
  activeStudents: number;
}

export interface PlatformTenantDTO extends Pick<StudentListItemDTO, 'id' | 'name' | 'phone' | 'memberCode' | 'status' | 'admissionDate'> {
  paymentActive: boolean;
  roomNumber: string | null;
  bedNumber: string | null;
  institutionType: InstitutionType | null;
  institutionName: string | null;
  institutionPhone: string | null;
  course: string | null;
  year: string | null;
}

export interface PlatformOrgDetailDTO extends PlatformOrgListItemDTO {
  /** The owner deleted the account in the app: remove the business's data by this date. */
  dataDeleteBy: string | null;
  email: string | null;
  city: string | null;
  notes: string | null;
  staffCount: number;
  hostels: Array<{
    id: string;
    name: string;
    code: string;
    city: string;
    address: string;
    contacts: string[];
    createdAt: string;
    rooms: number;
    maxMonthlyRentPaise: number;
    photos: { id: string; category: string }[];
    category: HostelCategory;
    status: HostelStatus;
    beds: number;
    occupied: number;
  }>;
}

export interface StudentDocumentDTO {
  id: string;
  kind: StudentDocumentKind;
  contentType: string;
  /** API path that streams the file; needs the access token. */
  path: string;
}

/* --------------------------------- invites -------------------------------- */

/** An admission link as the owner sees it. */
export interface InviteDTO {
  id: string;
  hostelId: string;
  name: string;
  phone: string;
  bed: { id: string; label: string };
  admissionDate: string;
  monthlyRent: number | null;
  status: InviteStatus;
  expiresAt: string;
  createdAt: string;
  studentId: string | null;
}

/** After correcting an open link or sending it again. */
export interface InviteLinkDTO {
  invite: InviteDTO;
  /** The new link with a ready message; null when the old link still works. */
  fresh: { link: string; message: string; sentOnWhatsApp: boolean } | null;
}

/** Returned once, when the link is made. The owner shares it (SMS, WhatsApp, ...) from their phone. */
export interface CreatedInviteDTO extends InviteDTO {
  link: string;
  /** A ready message with the link, for sharing. */
  message: string;
  /** The server can send the link on WhatsApp (the approved template is set up). */
  whatsappReady: boolean;
}

/** The payment page after the tenant submits their form (through the same link). */
export interface InvitePaymentDTO {
  studentName: string;
  hostelName: string;
  /** Total to pay now, in paise. */
  outstanding: number;
  /** What it is made of, e.g. "Rent · 22 Dec - 31 Dec 2026". */
  lines: Array<{ label: string; amount: number }>;
  onlinePayments: boolean;
  /** The hostel's own website, when its Cashfree account allows payments there; the page moves to it. */
  siteUrl: string | null;
  /** Pay straight to the hostel's UPI ID; when on, it replaces the gateway on this page. */
  upi: UpiDirectDTO | null;
  upiClaim: UpiClaimStateDTO | null;
  /** Who can take cash: the owner and staff (names and roles only). */
  collectors: Array<{ id: string; name: string; role: Role }>;
  receipts: Array<{ id: string; receiptNumber: string; amount: number; mode: PaymentMode; paidAt: string }>;
  memberCode: string | null;
}

/** What the tenant's form page shows. Nothing private about the business. */
export interface PublicInviteDTO {
  status: InviteStatus;
  name: string;
  /** e.g. "98•••••210" */
  phoneMasked: string;
  hostel: { name: string; category: HostelCategory; city: string | null };
  bedLabel: string;
  admissionDate: string;
  expiresAt: string;
  /** Which papers the tenant has uploaded so far. */
  documents: StudentDocumentKind[];
  /** The link is for the form only: no payment step after it. */
  formOnly: boolean;
}

/* ------------------------------- mess, in / out ------------------------------- */

/** A tenant on a daily list (meals, in / out, roll call). */
export interface DailyTenantDTO {
  id: string;
  name: string;
  bedLabel: string | null;
}

export interface MessMenuDTO {
  hostelId: string;
  days: Partial<Record<Weekday, Partial<Record<Meal, string>>>>;
  updatedAt: string | null;
}

/** The mess menu a tenant sees: their hostel's, or nothing when it serves no food. */
export interface StudentMessMenuDTO {
  messEnabled: boolean;
  hostelName: string | null;
  menu: MessMenuDTO | null;
}

export interface MealAttendanceDTO {
  date: string;
  meal: Meal;
  /** Everyone staying in the hostel, with whether they ate. */
  tenants: Array<DailyTenantDTO & { ate: boolean }>;
  count: number;
  /** Today's menu for this meal, if set. */
  menu: string | null;
}

export interface MovementDTO {
  id: string;
  student: DailyTenantDTO;
  type: MovementType;
  at: string;
  note: string | null;
  recordedBy: string | null;
}

/** Who is in and who is out now, with today's movements. */
export interface InOutDTO {
  date: string;
  tenants: Array<DailyTenantDTO & { out: boolean; lastAt: string | null; outCountToday: number }>;
  outNow: number;
  movements: MovementDTO[];
}

export interface NightAttendanceDTO {
  date: string;
  tenants: Array<DailyTenantDTO & { status: NightStatus | null }>;
  present: number;
  absent: number;
  leave: number;
  unmarked: number;
}

/** Before a tenant or staff member sets a password: has a hostel added this number? */
export interface PhoneStatusDTO {
  /** A hostel has added this number as a tenant or staff member. */
  added: boolean;
  /** The number already has a password: log in, or use Forgot password. */
  hasPassword: boolean;
}
