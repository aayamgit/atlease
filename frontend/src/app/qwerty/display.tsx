import type { OrgStatus } from '@atlease/shared';

const STATUS_STYLE: Record<OrgStatus, string> = {
  trial: 'bg-amber-100 text-amber-800',
  active: 'bg-emerald-100 text-emerald-800',
  suspended: 'bg-red-100 text-red-800',
  cancelled: 'bg-slate-200 text-slate-700',
};
export const shortDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

export function StatusBadge({ status }: { status: OrgStatus }) {
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold capitalize before:size-1.5 before:rounded-full before:bg-current ${STATUS_STYLE[status]}`}>{status}</span>;
}
