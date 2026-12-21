import {
  todayISO,
  type CollectionsSummaryDTO,
  type DuesItemDTO,
  type GatewayConfigDTO,
  type InvoiceDTO,
  type PaginatedResponse,
  type PaymentMode,
  type ReceiptDTO,
  type StudentAccountDTO,
} from '@atlease/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export const financeKeys = {
  account: (studentId: string) => ['account', studentId] as const,
  myAccount: ['my-account'] as const,
  summary: ['collections', 'summary'] as const,
  dues: (overdueOnly: boolean) => ['collections', 'dues', overdueOnly] as const,
  todayPayments: ['collections', 'today'] as const,
  invoice: (invoiceId: string) => ['invoice', invoiceId] as const,
  receipt: (paymentId: string) => ['receipt', paymentId] as const,
  gateway: ['payment-gateway'] as const,
};

export type PaymentsPage = PaginatedResponse<ReceiptDTO> & {
  totals: { count: number; amount: number; byMode: Partial<Record<PaymentMode, number>> };
};

export const useStudentAccount = (studentId: string, enabled = true) =>
  useQuery({
    queryKey: financeKeys.account(studentId),
    queryFn: () => api.get<StudentAccountDTO>(`/v1/students/${studentId}/account`),
    enabled,
  });

export const useMyAccount = () =>
  useQuery({ queryKey: financeKeys.myAccount, queryFn: () => api.get<StudentAccountDTO>('/v1/my/account') });

export const useCollectionsSummary = (enabled = true) =>
  useQuery({
    queryKey: financeKeys.summary,
    queryFn: () => api.get<CollectionsSummaryDTO>('/v1/collections/summary'),
    enabled,
  });

export const useDues = (overdueOnly: boolean) =>
  useQuery({
    queryKey: financeKeys.dues(overdueOnly),
    queryFn: () =>
      api.page<PaginatedResponse<DuesItemDTO>>(`/v1/collections/dues?limit=100${overdueOnly ? '&overdueOnly=true' : ''}`),
  });

export const useTodayPayments = (enabled = true) =>
  useQuery({
    queryKey: financeKeys.todayPayments,
    queryFn: () => {
      const today = todayISO();
      return api.page<PaymentsPage>(`/v1/collections/payments?from=${today}&to=${today}&limit=50`);
    },
    enabled,
  });

export const useInvoice = (invoiceId: string) =>
  useQuery({ queryKey: financeKeys.invoice(invoiceId), queryFn: () => api.get<InvoiceDTO>(`/v1/invoices/${invoiceId}`) });

export const useReceipt = (paymentId: string) =>
  useQuery({ queryKey: financeKeys.receipt(paymentId), queryFn: () => api.get<ReceiptDTO>(`/v1/payments/${paymentId}`) });

export const useGatewayConfig = () =>
  useQuery({ queryKey: financeKeys.gateway, queryFn: () => api.get<GatewayConfigDTO>('/v1/organization/payment-gateway') });

/* ------------------------------- formatting -------------------------------- */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-21" -> "21 Dec 2026" */
export function dayLabel(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[(m ?? 1) - 1]} ${y}`;
}

/** "2026-12-01".."2026-12-31" -> "1 Dec - 31 Dec 2026" */
export function periodLabel(from: string, to: string): string {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const start = `${fd} ${MONTHS[(fm ?? 1) - 1]}${fy !== ty ? ` ${fy}` : ''}`;
  return `${start} - ${td} ${MONTHS[(tm ?? 1) - 1]} ${ty}`;
}

/** "2026-12" -> "December" style label for the current month's tiles. */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[(m ?? 1) - 1]} ${y}`;
}

export function invoiceTitle(invoice: InvoiceDTO): string {
  if (invoice.kind === 'caution') return 'Caution money';
  if (invoice.kind === 'rent' && invoice.periodFrom && invoice.periodTo) {
    return `Rent · ${periodLabel(invoice.periodFrom, invoice.periodTo)}`;
  }
  return invoice.items[0]?.description ?? 'Charges';
}
