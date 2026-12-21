/**
 * Response shapes returned by the Atlease API. Money fields are integer paise;
 * calendar dates are "YYYY-MM-DD"; timestamps are ISO 8601 strings.
 */
import type {
  AllocationKind,
  BedStatus,
  BloodGroup,
  FoodPreference,
  Gender,
  GuardianRelation,
  HostelAccess,
  HostelCategory,
  HostelStatus,
  IdProofType,
  LateFeeMode,
  MembershipStatus,
  OrgStatus,
  Role,
  RoomStatus,
  RoomType,
  StayStatus,
  StudentStatus,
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
}

export interface MembershipDTO {
  id: string;
  role: Role;
  status: MembershipStatus;
  organization: { id: string; name: string; status: OrgStatus };
  hostelAccess: HostelAccess;
  hostelIds: string[];
  permissions: Permission[];
  studentId: string | null;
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
  city: string;
  state: string;
  pincode: string;
}

export interface HostelRulesDTO {
  checkInTime: string | null;
  checkOutTime: string | null;
  feeDueDay: number;
  gracePeriodDays: number;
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
  category: HostelCategory;
  status: HostelStatus;
  address: AddressDTO;
  contactPhone: string | null;
  rules: HostelRulesDTO;
  createdAt: string;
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
  extraPermissions: Permission[];
  revokedPermissions: Permission[];
  permissions: Permission[];
  createdAt: string;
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
  gender: Gender;
  status: StudentStatus;
  photoUrl: string | null;
  hostel: { id: string; name: string; code: string } | null;
  bedLabel: string | null;
  institutionName: string | null;
  admissionDate: string | null;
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
  email: string | null;
  dob: string | null;
  bloodGroup: BloodGroup | null;
  permanentAddress: AddressDTO | null;
  /** Only the last 4 digits are ever returned. */
  idProof: { type: IdProofType; last4: string } | null;
  institution: { name: string; course: string | null; year: string | null; studentId: string | null } | null;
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
  hostel: { id: string; name: string; address: AddressDTO; contactPhone: string | null } | null;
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

export interface PlatformOrgListItemDTO {
  id: string;
  name: string;
  status: OrgStatus;
  plan: string;
  trialEndsAt: string | null;
  createdAt: string;
  owner: { id: string; name: string | null; phone: string } | null;
  hostelCount: number;
  bedCount: number;
  activeStudents: number;
}

export interface PlatformOrgDetailDTO extends PlatformOrgListItemDTO {
  email: string | null;
  city: string | null;
  notes: string | null;
  staffCount: number;
  hostels: Array<{
    id: string;
    name: string;
    code: string;
    city: string;
    category: HostelCategory;
    status: HostelStatus;
    beds: number;
    occupied: number;
  }>;
}
