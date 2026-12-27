import { formatPhone, type PaginatedResponse, type PlatformOrgDetailDTO, type PlatformTenantDTO } from '@atlease/shared';
import type { Row } from 'write-excel-file';
import { adminApi } from '@/lib/admin-client';

export const columns = ['Name', 'Room no.', 'Bed no.', 'Occupation', 'Course / class', 'Company / institution', 'Contact number'];

export function values(t: PlatformTenantDTO) {
  const office = t.institutionType === 'office';
  const student = t.institutionType && ['school', 'college', 'coaching'].includes(t.institutionType);
  return [
    t.name, t.roomNumber, t.bedNumber,
    office ? t.course || 'Employee' : student ? 'Student' : t.institutionType === 'other' ? 'Other' : '',
    office ? '' : [t.course, t.year].filter(Boolean).join(' / '),
    t.institutionName, formatPhone(t.phone),
  ];
}

const heading = (labels: string[]): Row => labels.map((value) => ({
  value, fontWeight: 'bold', color: '#FFFFFF', backgroundColor: '#1F2266', height: 24,
}));

export async function downloadWorkbook(orgId: string, hostel: PlatformOrgDetailDTO['hostels'][number]) {
  const { default: writeExcel } = await import('write-excel-file');
  const tenants: Row[] = [heading([...columns, 'Company / institution phone', 'Member ID', 'Status', 'Admission date'])];
  const seen = new Set<string>();
  let total = 0;
  for (let page = 1; ; page++) {
    const params = new URLSearchParams({ hostelId: hostel.id, page: String(page), limit: '100' });
    const result = await adminApi.page<PaginatedResponse<PlatformTenantDTO>>('/v1/platform/organizations/' + orgId + '/tenants?' + params);
    if (page === 1) total = result.meta.total;
    if (result.meta.total !== total) throw new Error('Tenant list changed');
    for (const t of result.data) {
      if (seen.has(t.id)) throw new Error('Duplicate tenant');
      seen.add(t.id);
      tenants.push([...values(t), t.institutionPhone, t.memberCode, t.paymentActive ? 'Active' : 'Deactive', t.admissionDate]
        .map((value) => ({ type: String, value: value ?? '' })));
    }
    if (seen.size === total) break;
    if (!result.data.length || seen.size > total) throw new Error('Incomplete report');
  }

  await writeExcel(tenants, {
    sheet: 'Tenants',
    columns: [28, 14, 12, 24, 24, 32, 23, 32, 18, 16, 19].map((width) => ({ width })),
    fileName: 'atLease-Tenants-' + hostel.code + '.xlsx',
  });
}
