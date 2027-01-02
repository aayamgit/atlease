import type { Role } from './constants';

export const PERMISSIONS = [
  'org.manage',
  'hostel.create',
  'hostel.read',
  'hostel.manage',
  'room.manage',
  'student.read',
  'student.manage',
  'student.checkout',
  /** People with an open admission link: correct their details, send the link again, or remove them. */
  'invite.manage',
  'staff.read',
  'staff.manage',
  'fee.read',
  'fee.manage',
  'payment.read',
  'payment.collect',
  'payment.void',
  'discount.approve',
  'refund.approve',
  'caution.manage',
  'expense.manage',
  'report.read',
  'report.export',
  'call.send',
  'notice.manage',
  'complaint.manage',
  'attendance.manage',
  'leave.approve',
  'visitor.manage',
  'mess.manage',
  'audit.read',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/**
 * Only the owner holds these. They cannot be granted to staff, so a staff member
 * can never approve money going out or change who has access.
 */
export const OWNER_ONLY_PERMISSIONS: readonly Permission[] = [
  'org.manage',
  'hostel.create',
  'staff.manage',
  'payment.void',
  'discount.approve',
  'refund.approve',
  'audit.read',
];

/** Default permissions per role. The owner can add or remove permissions per staff member. */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: PERMISSIONS,
  manager: [
    'hostel.read',
    'hostel.manage',
    'room.manage',
    'student.read',
    'student.manage',
    'student.checkout',
    'invite.manage',
    'staff.read',
    'fee.read',
    'payment.read',
    'payment.collect',
    'caution.manage',
    'report.read',
    'call.send',
    'notice.manage',
    'complaint.manage',
    'attendance.manage',
    'leave.approve',
    'visitor.manage',
    'mess.manage',
  ],
  warden: [
    'hostel.read',
    'student.read',
    'invite.manage',
    // Wardens take cash from tenants; cash they pass to someone else needs that person's OTP.
    'fee.read',
    'payment.collect',
    'call.send',
    'notice.manage',
    'complaint.manage',
    'attendance.manage',
    'leave.approve',
    'visitor.manage',
  ],
  accountant: [
    'hostel.read',
    'student.read',
    'fee.read',
    'fee.manage',
    'payment.read',
    'payment.collect',
    'caution.manage',
    'expense.manage',
    'report.read',
    'report.export',
  ],
  mess_staff: ['hostel.read', 'student.read', 'call.send', 'mess.manage'],
  security: ['hostel.read', 'student.read', 'visitor.manage', 'attendance.manage'],
  // Sweepers, helpers and the like: on the staff list for pay, with almost nothing to do in the app.
  support: ['hostel.read'],
  // Students and guardians use their own self-service endpoints, not staff permissions.
  student: [],
  guardian: [],
};

const PERMISSION_SET = new Set<string>(PERMISSIONS);
const OWNER_ONLY_SET = new Set<string>(OWNER_ONLY_PERMISSIONS);

export function isPermission(value: string): value is Permission {
  return PERMISSION_SET.has(value);
}

export function isGrantable(permission: Permission): boolean {
  return !OWNER_ONLY_SET.has(permission);
}

/** Effective permissions: role defaults, plus grantable extras, minus revoked ones. */
export function resolvePermissions(
  role: Role,
  extra: readonly string[] = [],
  revoked: readonly string[] = [],
): Permission[] {
  if (role === 'owner') return [...PERMISSIONS];
  const result = new Set<Permission>(ROLE_PERMISSIONS[role]);
  for (const p of extra) {
    if (isPermission(p) && isGrantable(p)) result.add(p);
  }
  for (const p of revoked) {
    if (isPermission(p)) result.delete(p);
  }
  return PERMISSIONS.filter((p) => result.has(p));
}
