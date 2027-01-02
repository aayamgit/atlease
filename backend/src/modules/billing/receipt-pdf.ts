/**
 * A payment receipt as a PDF, for the tenant to download from the link in their message.
 * Navy header with the hostel, "Hostel fee receipt" with a PAID badge, receipt number and time,
 * tenant, room, bed, member ID and fee month (not the tenant's mobile), the bills paid, the total in rupees and in words, how it was
 * paid, and an atLease footer. Uses the bundled Inter font, which has the rupee sign.
 */
import { formatPhone, PAYMENT_MODE_LABELS, type PaymentMode } from '@atlease/shared';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { AppError } from '../../lib/errors';
import { idOf } from '../../lib/ids';
import { User } from '../../models/identity';
import { Invoice, Payment } from '../../models/finance';
import { Bed, Hostel } from '../../models/property';
import { Student } from '../../models/residents';

const NAVY = '#1F2266';
const NAVY_DARK = '#171A4F';
const NAVY_LIGHT = '#2E3488';
const YELLOW = '#FCC419';
const INK = '#16194A';
const GREY = '#6B7085';
const LINE = '#E1E4EE';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * The fonts folder: backend/assets/fonts, found from src/modules/billing (dev, tests) or from
 * dist (the built server).
 */
const here = dirname(fileURLToPath(import.meta.url));
const FONT_DIR = [resolve(here, '../../../assets/fonts'), resolve(here, '../assets/fonts')].find((d) => existsSync(resolve(d, 'Inter-regular.ttf')));

const money = (paise: number) => (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const monthName = (iso: string) => `${FULL_MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const shortMonth = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const istDateTime = (d: Date) =>
  `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}, ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}`;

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

const lastDayOf = (iso: string) => new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), 0)).getUTCDate();

/** One table line per bill paid: a title and, under it, what it covers. */
function billLine(bill: Bill | undefined): { title: string; detail: string } {
  if (!bill) return { title: 'Hostel fees', detail: '' };
  if (bill.kind === 'caution') return { title: 'Caution money', detail: 'Refundable deposit' };
  if (bill.kind === 'rent' && bill.periodFrom && bill.periodTo) {
    const fullMonth =
      bill.periodFrom.slice(8, 10) === '01' &&
      bill.periodFrom.slice(0, 7) === bill.periodTo.slice(0, 7) &&
      Number(bill.periodTo.slice(8, 10)) === lastDayOf(bill.periodTo);
    return { title: 'Hostel rent', detail: fullMonth ? monthName(bill.periodFrom) : `${day(bill.periodFrom)} to ${day(bill.periodTo)} ${bill.periodTo.slice(0, 4)}` };
  }
  return { title: bill.items[0]?.description ?? 'Charges', detail: monthName(bill.issueDate) };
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
    Student.findById(payment.studentId).select('name memberCode currentBedId').lean(),
    Hostel.findById(payment.hostelId).select('name address contactPhones contactPhone email').lean(),
    Invoice.find({ _id: { $in: payment.allocations.map((a) => a.invoiceId) } }).select('kind number periodFrom periodTo issueDate items').lean(),
    payment.collectedBy ? User.findById(payment.collectedBy).select('name').lean() : null,
  ]);
  const bed = student?.currentBedId ? await Bed.findById(student.currentBedId).select('label').lean() : null;
  const billById = new Map(bills.map((b) => [idOf(b._id), b as Bill]));
  const hostelName = hostel?.name ?? 'Hostel';
  const place = bed?.label ? roomAndBed(bed.label) : null;
  const voided = payment.status === 'void';

  const doc = new PDFDocument({ size: 'A5', margin: 0, info: { Title: `Receipt ${payment.receiptNumber}`, Author: hostelName } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  // Inter when bundled (it has ₹); the built-in Helvetica otherwise, with "Rs".
  const hasInter = Boolean(FONT_DIR);
  if (FONT_DIR) {
    for (const w of ['regular', 'medium', 'semibold', 'bold']) doc.registerFont(w, resolve(FONT_DIR, `Inter-${w}.ttf`));
  } else {
    doc.registerFont('regular', 'Helvetica');
    doc.registerFont('medium', 'Helvetica');
    doc.registerFont('semibold', 'Helvetica-Bold');
    doc.registerFont('bold', 'Helvetica-Bold');
  }
  const rupee = hasInter ? '₹' : 'Rs ';

  const W = doc.page.width;
  const H = doc.page.height;
  const L = 24;
  const R = W - 24;
  const CW = R - L;
  const t = (font: string, size: number, color: string) => doc.font(font).fontSize(size).fillColor(color);

  // Header: navy band with a yellow line under it, a house, the hostel name and address.
  const grad = doc.linearGradient(0, 0, W, 84);
  grad.stop(0, NAVY_DARK).stop(1, NAVY_LIGHT);
  doc.rect(0, 0, W, 84).fill(grad);
  doc.rect(0, 84, W, 2.5).fill(YELLOW);
  const hx = L;
  const hy = 24;
  doc.lineWidth(2.6).lineJoin('round').lineCap('round').strokeColor(YELLOW);
  doc.moveTo(hx, hy + 16).lineTo(hx + 18, hy).lineTo(hx + 36, hy + 16).stroke();
  doc.moveTo(hx + 4.5, hy + 13).lineTo(hx + 4.5, hy + 36).lineTo(hx + 31.5, hy + 36).lineTo(hx + 31.5, hy + 13).stroke();
  doc.rect(hx + 13.5, hy + 25, 9, 11).stroke();
  doc.lineWidth(1.8).rect(hx + 10.5, hy + 15, 3.4, 3.4).stroke().rect(hx + 22.1, hy + 15, 3.4, 3.4).stroke();
  const tx = hx + 54;
  t('bold', 18, '#FFFFFF').text(hostelName, tx, 24, { width: R - tx, lineBreak: false, ellipsis: true });
  const address = [hostel?.address?.line1, hostel?.address?.line2, hostel?.address?.city, hostel?.address?.state, hostel?.address?.pincode]
    .filter(Boolean)
    .join(', ');
  const phones = hostel?.contactPhones?.length ? hostel.contactPhones : hostel?.contactPhone ? [hostel.contactPhone] : [];
  t('regular', 8, '#D9DCF2').text(address, tx, 50, { width: R - tx, lineBreak: false, ellipsis: true });
  if (phones.length) t('regular', 8, '#D9DCF2').text(phones.map((p) => formatPhone(p)).join(', '), tx, 62, { width: R - tx, lineBreak: false });

  // Title and status badge.
  let y = 104;
  t('bold', 15, INK).text('Hostel fee receipt', L, y);
  const badge = voided ? { text: 'CANCELLED', bg: '#FDE2E2', fg: '#B91C1C', w: 70 } : { text: '✓  PAID', bg: '#DCFCE7', fg: '#15803D', w: 52 };
  doc.roundedRect(R - badge.w, y - 1, badge.w, 19, 9.5).fill(badge.bg);
  t('semibold', 8.5, badge.fg).text(badge.text, R - badge.w, y + 4.2, { width: badge.w, align: 'center', characterSpacing: 0.4 });

  // Receipt number and time.
  y = 136;
  t('regular', 8, GREY).text('Receipt no.', L, y);
  t('regular', 8, GREY).text('Payment date & time', L, y, { width: CW, align: 'right' });
  t('semibold', 10, INK).text(payment.receiptNumber, L, y + 11);
  t('semibold', 10, INK).text(istDateTime(payment.paidAt), L, y + 11, { width: CW, align: 'right' });
  y = 168;
  doc.lineWidth(0.6).strokeColor('#C9CDDB').dash(2, { space: 2 }).moveTo(L, y).lineTo(R, y).stroke().undash();

  // Tenant, room, bed; mobile, member ID, fee month.
  const col = [L, L + 167, L + 274];
  const fact = (x: number, top: number, label: string, value: string, big: boolean, width: number) => {
    t('regular', 8, GREY).text(label, x, top);
    t(big ? 'bold' : 'semibold', big ? 13 : 10.5, big ? NAVY : INK).text(value, x, top + 11, { width, lineBreak: false, ellipsis: true });
  };
  y = 182;
  fact(col[0]!, y, 'Received from', student?.name ?? 'Tenant', true, 160);
  fact(col[1]!, y, 'Room no.', place?.room ?? '-', true, 100);
  fact(col[2]!, y, 'Bed', place?.bed || '-', true, R - col[2]!);
  y = 218;
  // The tenant's mobile number is left off the receipt on purpose: it is shared and downloaded.
  fact(col[0]!, y, 'Member ID', student?.memberCode ?? '-', false, 160);
  fact(col[1]!, y, 'Fee month', monthsFor(bills as Bill[], payment.unallocated > 0), false, R - col[1]!);

  // Bills paid.
  y = 256;
  doc.roundedRect(L, y, CW, 23, 6).fill('#EEF2FB');
  t('semibold', 8.5, NAVY).text('Particulars', L + 8, y + 7.5);
  t('semibold', 8.5, NAVY).text(`Amount (${hasInter ? '₹' : 'Rs'})`, L, y + 7.5, { width: CW - 8, align: 'right' });
  y += 23;
  const lines = payment.allocations.map((a) => ({ ...billLine(billById.get(idOf(a.invoiceId))), amount: a.amount }));
  if (payment.unallocated > 0) lines.push({ title: 'Advance', detail: 'Adjusted in the next bills', amount: payment.unallocated });
  // Tighter rows when many bills were paid at once, so it stays on one page.
  const rowH = lines.length > 4 ? Math.max(24, 150 / lines.length) : 38;
  for (const line of lines) {
    const mid = y + rowH / 2;
    t('semibold', 9.5, INK).text(line.title, L + 8, line.detail ? mid - 10 : mid - 5.5, { width: CW - 110, lineBreak: false, ellipsis: true });
    if (line.detail) t('regular', 8, GREY).text(line.detail, L + 8, mid + 1.5, { width: CW - 110, lineBreak: false, ellipsis: true });
    t('semibold', 9.5, INK).text(money(line.amount), L, mid - 5.5, { width: CW - 8, align: 'right' });
    y += rowH;
    doc.lineWidth(0.6).strokeColor(LINE).moveTo(L, y).lineTo(R, y).stroke();
  }

  // Total paid.
  y += 1;
  doc.rect(L, y, CW, 36).fill('#FFF3CD');
  doc.rect(L, y, 3, 36).fill(YELLOW);
  t('semibold', 10, INK).text('Total paid', L + 12, y + 12.5);
  t('bold', 17, NAVY).text(`${rupee}${money(payment.amount)}`, L, y + 8.5, { width: CW - 8, align: 'right' });
  y += 46;
  t('regular', 8.5, GREY).text(amountInWords(payment.amount), L, y, { width: CW });
  y = doc.y + 10;
  doc.lineWidth(0.6).strokeColor(LINE).moveTo(L, y).lineTo(R, y).stroke();

  // How it was paid.
  y += 12;
  const mode = payment.mode === 'cashfree' ? 'Online (Cashfree)' : (PAYMENT_MODE_LABELS[payment.mode as PaymentMode] ?? payment.mode);
  t('regular', 8, GREY).text('Payment method', L, y);
  t('semibold', 10, INK).text(mode, L, y + 11, { width: 140, lineBreak: false, ellipsis: true });
  t('regular', 8, GREY).text('Transaction reference', L + 143, y);
  t('semibold', 10, INK).text(payment.reference ?? '-', L + 143, y + 11, { width: 130, lineBreak: false, ellipsis: true });
  t('regular', 8, GREY).text('Received by', L, y, { width: CW, align: 'right' });
  t('semibold', 10, INK).text(payment.paidTo ?? collector?.name ?? '-', L + 160, y + 11, { width: CW - 160, align: 'right', lineBreak: false, ellipsis: true });

  // Thanks and signatory, above the footer.
  const footerTop = H - 38;
  const signY = footerTop - 44;
  t('regular', 9.5, INK).text(voided ? 'This receipt was cancelled.' : 'Thank you for your payment.', L, signY + 12);
  doc.lineWidth(0.7).strokeColor('#9AA0B5').moveTo(R - 140, signY).lineTo(R, signY).stroke();
  t('semibold', 9, INK).text(`For ${hostelName}`, R - 180, signY + 6, { width: 180, align: 'right', lineBreak: false, ellipsis: true });
  t('regular', 8, GREY).text('Authorised signatory', R - 180, signY + 19, { width: 180, align: 'right' });

  if (voided) {
    doc.save();
    doc.rotate(-30, { origin: [W / 2, H / 2] });
    t('bold', 54, '#DC2626').opacity(0.12).text('CANCELLED', 0, H / 2 - 30, { width: W, align: 'center' });
    doc.restore();
    doc.opacity(1);
  }

  // Footer: grey band, notes on the left, "Powered by atLease" on the right.
  doc.rect(0, footerTop, W, 38).fill('#F3F4F8');
  t('regular', 7, GREY).text('Computer-generated receipt. Valid without a signature.', L, footerTop + 10, { lineBreak: false });
  t('regular', 7, GREY).text('A product of Allied Business Management Pvt. Ltd.', L, footerTop + 20, { lineBreak: false });
  t('bold', 12, NAVY);
  const atW = doc.widthOfString('at');
  const leaseW = doc.widthOfString('Lease');
  const brandX = R - atW - leaseW;
  doc.text('at', brandX, footerTop + 12, { lineBreak: false });
  t('bold', 12, '#B7860B').text('Lease', brandX + atW, footerTop + 12, { lineBreak: false });
  t('regular', 7.5, GREY);
  doc.text('Powered by', brandX - doc.widthOfString('Powered by') - 5, footerTop + 15.5, { lineBreak: false });
  doc.end();

  // Receipt numbers have slashes (RCPT/2026-27/00001), which file names cannot.
  return { pdf: await done, filename: `Receipt-${payment.receiptNumber.replace(/[^A-Za-z0-9-]+/g, '-')}.pdf` };
}
