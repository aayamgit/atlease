/**
 * A payment receipt as a PDF, for the tenant to download from the link in their message. Laid out
 * like a printed hostel fee receipt: bordered page, hostel name, receipt number and date, room and
 * month, a Sr. No. / Particulars / Amount table, the amount in words, payment mode and a PAID stamp.
 */
import { formatPhone, PAYMENT_MODE_LABELS, type PaymentMode } from '@atlease/shared';
import PDFDocument from 'pdfkit';
import { AppError } from '../../lib/errors';
import { idOf } from '../../lib/ids';
import { User } from '../../models/identity';
import { Invoice, Payment } from '../../models/finance';
import { Bed, Hostel } from '../../models/property';
import { Student } from '../../models/residents';

const NAVY = '#1F2266';
const YELLOW = '#FCD34D';
const SOFT = '#EEF1F9';
const INK = '#16194A';
const GREY = '#5D6178';
const RED = '#C81E1E';
const GREEN = '#15803D';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// The built-in PDF fonts have no rupee sign, so amounts read "Rs 6,500".
const money = (paise: number) => (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const monthName = (iso: string) => `${FULL_MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const shortMonth = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const istDate = (d: Date) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const istTime = (d: Date) => d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** "ASYN-101-A" → room "101", bed "A". */
function roomAndBed(label: string): { room: string; bed: string } {
  const parts = label.split('-');
  if (parts.length < 3) return { room: label, bed: '' };
  const bed = parts.pop() ?? '';
  return { room: parts.slice(1).join('-'), bed };
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function below1000(n: number): string {
  const hundred = Math.floor(n / 100);
  const rest = n % 100;
  const restWords = rest < 20 ? ONES[rest]! : `${TENS[Math.floor(rest / 10)]}${rest % 10 ? ` ${ONES[rest % 10]}` : ''}`;
  return [hundred ? `${ONES[hundred]} Hundred` : '', restWords].filter(Boolean).join(' ');
}

/** Indian style: 1150050 paise → "Eleven Thousand Five Hundred Rupees and Fifty Paise Only". */
export function amountInWords(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const p = paise % 100;
  const parts: string[] = [];
  const crore = Math.floor(rupees / 10_000_000);
  const lakh = Math.floor((rupees % 10_000_000) / 100_000);
  const thousand = Math.floor((rupees % 100_000) / 1000);
  const rest = rupees % 1000;
  if (crore) parts.push(`${below1000(crore)} Crore`);
  if (lakh) parts.push(`${below1000(lakh)} Lakh`);
  if (thousand) parts.push(`${below1000(thousand)} Thousand`);
  if (rest) parts.push(below1000(rest));
  const words = `${parts.length ? parts.join(' ') : 'Zero'} ${rupees === 1 ? 'Rupee' : 'Rupees'}`;
  return `${words}${p ? ` and ${below1000(p)} Paise` : ''} Only`;
}

type Bill = { kind: string; number: string; periodFrom?: string | null; periodTo?: string | null; issueDate: string; items: { description: string }[] };

/** One table line per bill paid: what it was for, with its month. */
function billLabel(bill: Bill | undefined): string {
  if (!bill) return 'Hostel fees';
  if (bill.kind === 'caution') return 'Caution money (refundable deposit)';
  if (bill.kind === 'rent' && bill.periodFrom && bill.periodTo) {
    return `Hostel rent: ${monthName(bill.periodFrom)} (${day(bill.periodFrom)} to ${day(bill.periodTo)})`;
  }
  return `${bill.items[0]?.description ?? 'Charges'}: ${monthName(bill.issueDate)}`;
}

/** The month(s) a payment was for: "December 2026", or "Oct 2026 to Dec 2026", or "Deposit". */
function monthsFor(bills: Bill[], advance: boolean): string {
  const months = [...new Set(bills.filter((b) => b.kind !== 'caution').map((b) => (b.periodFrom ?? b.issueDate).slice(0, 7)))].sort();
  const first = months[0];
  const last = months[months.length - 1];
  if (first && last) return first === last ? monthName(`${first}-01`) : `${shortMonth(`${first}-01`)} to ${shortMonth(`${last}-01`)}`;
  return advance ? 'Advance' : 'Deposit';
}

/** Builds the receipt PDF for a receipt link's secret. */
export async function receiptPdf(token: string): Promise<{ pdf: Buffer; filename: string }> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) throw new AppError(404, 'NOT_FOUND', 'Receipt not found');
  const payment = await Payment.findOne({ receiptToken: token }).lean();
  if (!payment) throw new AppError(404, 'NOT_FOUND', 'Receipt not found');

  const [student, hostel, bills, collector] = await Promise.all([
    Student.findById(payment.studentId).select('name phone memberCode currentBedId').lean(),
    Hostel.findById(payment.hostelId).select('name address contactPhones contactPhone email').lean(),
    Invoice.find({ _id: { $in: payment.allocations.map((a) => a.invoiceId) } }).select('kind number periodFrom periodTo issueDate items').lean(),
    payment.collectedBy ? User.findById(payment.collectedBy).select('name').lean() : null,
  ]);
  const bed = student?.currentBedId ? await Bed.findById(student.currentBedId).select('label').lean() : null;
  const billById = new Map(bills.map((b) => [idOf(b._id), b as Bill]));
  const hostelName = hostel?.name ?? 'Hostel';
  const place = bed?.label ? roomAndBed(bed.label) : null;

  const doc = new PDFDocument({ size: 'A5', margin: 0, info: { Title: `Receipt ${payment.receiptNumber}`, Author: hostelName } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const W = doc.page.width;
  const H = doc.page.height;
  const M = 22; // outer border inset
  const L = M + 14; // content left
  const R = W - M - 14; // content right
  const CW = R - L;

  // Double border, navy and yellow.
  doc.lineWidth(2.5).strokeColor(NAVY).rect(M, M, W - 2 * M, H - 2 * M).stroke();
  doc.lineWidth(1).strokeColor(YELLOW).rect(M + 4, M + 4, W - 2 * M - 8, H - 2 * M - 8).stroke();

  // Header: hostel name, address and phones, centred.
  let y = M + 16;
  doc.font('Helvetica-Bold').fontSize(18).fillColor(NAVY).text(hostelName, L, y, { width: CW, align: 'center' });
  y = doc.y + 2;
  const address = [hostel?.address?.line1, hostel?.address?.line2, hostel?.address?.city, hostel?.address?.state, hostel?.address?.pincode]
    .filter(Boolean)
    .join(', ');
  if (address) {
    doc.font('Helvetica').fontSize(7.5).fillColor(GREY).text(address, L, y, { width: CW, align: 'center' });
    y = doc.y + 1;
  }
  const phones = hostel?.contactPhones?.length ? hostel.contactPhones : hostel?.contactPhone ? [hostel.contactPhone] : [];
  const contact = [phones.map((p) => `Ph: ${formatPhone(p)}`).join(', '), hostel?.email].filter(Boolean).join('  |  ');
  if (contact) {
    doc.font('Helvetica').fontSize(7.5).fillColor(GREY).text(contact, L, y, { width: CW, align: 'center' });
    y = doc.y + 1;
  }

  // "HOSTEL FEES RECEIPT" pill.
  y += 6;
  const pillW = 150;
  doc.roundedRect((W - pillW) / 2, y, pillW, 18, 9).fill(NAVY);
  doc.font('Helvetica-Bold').fontSize(9).fillColor(YELLOW).text('HOSTEL FEES RECEIPT', (W - pillW) / 2, y + 5, { width: pillW, align: 'center' });
  y += 28;

  // Receipt No. (red) and date.
  doc.font('Helvetica').fontSize(9).fillColor(GREY).text('Receipt No.', L, y);
  doc.font('Helvetica-Bold').fontSize(11).fillColor(RED).text(payment.receiptNumber, L + 56, y - 1.5);
  const when = `${istDate(payment.paidAt)}, ${istTime(payment.paidAt)}`;
  doc.font('Helvetica').fontSize(9).fillColor(GREY).text('Date:', R - 120, y, { width: 30 });
  doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text(when, R - 92, y, { width: 92, align: 'right' });
  y += 20;

  // Filled-in lines, like a printed receipt.
  const field = (label: string, value: string, x: number, w: number, labelW: number) => {
    doc.font('Helvetica').fontSize(9).fillColor(GREY).text(label, x, y, { width: labelW });
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK).text(value, x + labelW, y - 0.5, { width: w - labelW, lineBreak: false, ellipsis: true });
    doc.lineWidth(0.5).strokeColor('#B9BED6').dash(1.5, { space: 1.5 }).moveTo(x + labelW, y + 11).lineTo(x + w, y + 11).stroke().undash();
  };
  const half = CW / 2 - 6;
  const right = L + half + 12;
  field('Received from', student?.name ?? 'Tenant', L, CW, 72);
  y += 18;
  field('Room No.', place?.room ?? '-', L, half, 54);
  field('Bed', place?.bed || '-', right, half, 54);
  y += 18;
  field('Month', monthsFor(bills as Bill[], payment.unallocated > 0), L, half, 54);
  field('Member ID', student?.memberCode ?? '-', right, half, 54);
  y += 18;
  field('Mobile', student?.phone ? formatPhone(student.phone) : '-', L, half, 54);
  field('Paid by', payment.mode === 'cashfree' ? 'Online (Cashfree)' : (PAYMENT_MODE_LABELS[payment.mode as PaymentMode] ?? payment.mode), right, half, 54);
  y += 22;

  // Sr. No. | Particulars | Amount table.
  const c1 = 36;
  const c3 = 80;
  const c2 = CW - c1 - c3;
  const rowH = 20;
  const cell = (text: string, x: number, w: number, opts: { bold?: boolean; color?: string; align?: 'left' | 'center' | 'right'; size?: number } = {}) => {
    doc
      .font(opts.bold ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(opts.size ?? 8.5)
      .fillColor(opts.color ?? INK)
      .text(text, x + 6, y + (rowH - (opts.size ?? 8.5)) / 2 + 0.5, { width: w - 12, align: opts.align ?? 'left', lineBreak: false, ellipsis: true });
  };
  const gridRow = (fill?: string) => {
    if (fill) doc.rect(L, y, CW, rowH).fill(fill);
    doc.lineWidth(0.7).strokeColor(NAVY).rect(L, y, CW, rowH).stroke();
    doc.moveTo(L + c1, y).lineTo(L + c1, y + rowH).moveTo(L + c1 + c2, y).lineTo(L + c1 + c2, y + rowH).stroke();
  };

  gridRow(NAVY);
  cell('S.No.', L, c1, { bold: true, color: '#FFFFFF', align: 'center', size: 8 });
  cell('Particulars', L + c1, c2, { bold: true, color: '#FFFFFF' });
  cell('Amount (Rs.)', L + c1 + c2, c3, { bold: true, color: '#FFFFFF', align: 'right' });
  y += rowH;

  const lines = payment.allocations.map((a) => ({ label: billLabel(billById.get(idOf(a.invoiceId))), amount: a.amount }));
  if (payment.unallocated > 0) lines.push({ label: 'Advance (adjusted in next bills)', amount: payment.unallocated });
  // At least four rows, so the table looks like a printed form.
  while (lines.length < 4) lines.push({ label: '', amount: -1 });
  lines.forEach((line, i) => {
    gridRow(i % 2 ? SOFT : undefined);
    if (line.amount >= 0) {
      cell(String(i + 1), L, c1, { align: 'center' });
      cell(line.label, L + c1, c2);
      cell(money(line.amount), L + c1 + c2, c3, { align: 'right' });
    }
    y += rowH;
  });

  gridRow(YELLOW);
  cell('Total', L + c1, c2, { bold: true, align: 'right', size: 10 });
  cell(money(payment.amount), L + c1 + c2, c3, { bold: true, align: 'right', size: 10 });
  y += rowH + 10;

  // Amount in words, reference, who took it.
  const note = (label: string, value: string, labelW: number, color = INK) => {
    doc.font('Helvetica').fontSize(9).fillColor(GREY).text(label, L, y);
    doc.font('Helvetica-Bold').fontSize(9).fillColor(color).text(value, L + labelW, y - 0.3, { width: CW - labelW });
    y = doc.y + 5;
  };
  note('In Words:', amountInWords(payment.amount), 48, NAVY);
  if (payment.reference) note('Reference:', payment.reference, 48);
  if (collector?.name) note('Received by:', collector.name, 56);

  // PAID stamp (left) and signatory (right), above the footer.
  const bottom = H - M - 40;
  const stampX = L + 44;
  const stampY = bottom - 40;
  const voided = payment.status === 'void';
  const stampColor = voided ? RED : GREEN;
  doc.save();
  doc.opacity(0.85).lineWidth(2).strokeColor(stampColor).circle(stampX, stampY, 30).stroke();
  doc.lineWidth(0.8).circle(stampX, stampY, 25).stroke();
  doc.rotate(-12, { origin: [stampX, stampY] });
  doc
    .font('Helvetica-Bold')
    .fontSize(voided ? 9 : 14)
    .fillColor(stampColor)
    .text(voided ? 'CANCELLED' : 'PAID', stampX - 30, stampY - (voided ? 5 : 8), { width: 60, align: 'center' });
  doc.font('Helvetica').fontSize(6).text(istDate(payment.paidAt), stampX - 30, stampY + 8, { width: 60, align: 'center' });
  doc.restore();

  doc.lineWidth(0.7).strokeColor(INK).moveTo(R - 120, bottom - 14).lineTo(R, bottom - 14).stroke();
  doc.font('Helvetica-Bold').fontSize(8).fillColor(INK).text(`For ${hostelName}`, R - 150, bottom - 10, { width: 150, align: 'right' });
  doc.font('Helvetica').fontSize(7.5).fillColor(GREY).text('Authorised Signatory', R - 150, bottom, { width: 150, align: 'right' });

  if (voided) {
    doc.save();
    doc.rotate(-30, { origin: [W / 2, H / 2] });
    doc.font('Helvetica-Bold').fontSize(54).fillColor(RED).opacity(0.14).text('CANCELLED', 0, H / 2 - 28, { width: W, align: 'center' });
    doc.restore();
  }

  // Footer band.
  doc.rect(M + 4, H - M - 26, W - 2 * M - 8, 22).fill(NAVY);
  doc.font('Helvetica').fontSize(6.5).fillColor('#D9DCF2').opacity(1);
  doc.text('Computer generated receipt, valid without signature.', L, H - M - 22, { width: CW, align: 'center', lineBreak: false });
  doc.text('Powered by atLease, a product of AAYAM Career Institute Pvt Ltd.', L, H - M - 13, { width: CW, align: 'center', lineBreak: false });
  doc.end();

  // Receipt numbers have slashes (RCPT/2026-27/00001), which file names cannot.
  return { pdf: await done, filename: `Receipt-${payment.receiptNumber.replace(/[^A-Za-z0-9-]+/g, '-')}.pdf` };
}
