/* Types for the super admin panel's business pages. */

/**
 * A staff member as the super admin sees them: who they are and where they work. Salary and
 * advances are the owner's private records, so they are left out.
 */
export interface PlatformStaffDTO {
  id: string;
  name: string | null;
  phone: string;
  role: string;
  designation: string | null;
  status: string;
  /** 'all' works in every hostel of the business; 'selected' only in hostelIds. */
  hostelAccess: 'all' | 'selected';
  hostelIds: string[];
  /** Member IDs, one per hostel. */
  memberCodes: { hostelId: string; code: string }[];
  joiningDate: string | null;
  addedAt: string;
}

/** One month's money received by a hostel. */
export interface MonthTotalDTO {
  /** YYYY-MM, India time. */
  month: string;
  amount: number;
  count: number;
}

/** A receipt in the super admin's transaction list. */
export interface PlatformTransactionDTO {
  id: string;
  receiptNumber: string;
  tenantName: string;
  amount: number;
  mode: string;
  status: string;
  paidAt: string;
  collectedBy: string | null;
}

/** A hostel's transactions for one month, with the last 12 months' totals to pick from. */
export interface HostelTransactionsDTO {
  month: string;
  months: MonthTotalDTO[];
  total: number;
  items: PlatformTransactionDTO[];
}
