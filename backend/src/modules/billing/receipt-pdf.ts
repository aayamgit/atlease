/** A payment receipt as a PDF, for the tenant to download from the link in their message. */
import { formatPhone, PAYMENT_MODE_LABELS, type PaymentMode } from '@atlease/shared';
import PDFDocument from 'pdfkit';
import { AppError } from '../../lib/errors';
import { idOf } from '../../lib/ids';
import { User } from '../../models/identity';
import { Invoice, Payment } from '../../models/finance';
import { Bed, Hostel } from '../../models/property';
import { Student } from '../../models/residents';

const NAVY = '#1F2266';
const GREY = '#5D6178';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// The built-in PDF fonts have no rupee sign, so amounts read "Rs 6,500".
const money = (paise: number) => `Rs ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const day = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const istDateTime = (d: Date) =>
  d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** "ASYN-101-A" → "101-A". */
const bedShort = (label: string) => {
  const parts = label.split('-');
  return parts.length >= 3 ? parts.slice(1).join('-') : label;
};

type Bill = { kind: string; number: string; periodFrom?: string | null; periodTo?: string | null; items: { description: string }[] };

function billLabel(bill: Bill | undefined): string {
  if (!bill) return 'Fees';
  if (bill.kind === 'caution') return 'Caution money (refundable deposit)';
  if (bill.kind === 'rent' && bill.periodFrom && bill.periodTo) return `Rent: ${day(bill.periodFrom)} to ${day(bill.periodTo)}`;
  return bill.items[0]?.description ?? 'Charges';
}

/** Builds the receipt PDF for a receipt link's secret. */
export async function receiptPdf(token: string): Promise<{ pdf: Buffer; filename: string }> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) throw new AppError(404, 'NOT_FOUND', 'Receipt not found');
  const payment = await Payment.findOne({ receiptToken: token }).lean();
  if (!payment) throw new AppError(404, 'NOT_FOUND', 'Receipt not found');

  const [student, hostel, bills, collector] = await Promise.all([
    Student.findById(payment.studentId).select('name phone memberCode currentBedId').lean(),
    Hostel.findById(payment.hostelId).select('name address contactPhones contactPhone email').lean(),
    Invoice.find({ _id: { $in: payment.allocations.map((a) => a.invoiceId) } }).select('kind number periodFrom periodTo items').lean(),
    payment.collectedBy ? User.findById(payment.collectedBy).select('name').lean() : null,
  ]);
  const bed = student?.currentBedId ? await Bed.findById(student.currentBedId).select('label').lean() : null;
  const billById = new Map(bills.map((b) => [idOf(b._id), b as Bill]));

  const doc = new PDFDocument({ size: 'A5', margin: 32, info: { Title: `Receipt ${payment.receiptNumber}`, Author: hostel?.name ?? 'atLease' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;

  // Header band: the hostel.
  doc.rect(0, 0, doc.page.width, 92).fill(NAVY);
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(16).text(hostel?.name ?? 'Hostel', left, 24, { width });
  const address = [hostel?.address?.line1, hostel?.address?.line2, hostel?.address?.city, hostel?.address?.state, hostel?.address?.pincode]
    .filter(Boolean)
    .join(', ');
  const phones = hostel?.contactPhones?.length ? hostel.contactPhones : hostel?.contactPhone ? [hostel.contactPhone] : [];
  doc.font('Helvetica').fontSize(8).fillColor('#D9DCF2').text([address, phones.map((p) => formatPhone(p)).join(', ')].filter(Boolean).join('  |  '), left, 46, { width });

  // Title and receipt facts.
  let y = 110;
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(13).text('PAYMENT RECEIPT', left, y);
  doc.font('Helvetica').fontSize(9).fillColor(GREY).text(`No. ${payment.receiptNumber}`, left, y + 2, { width, align: 'right' });
  y += 22;
  doc.fontSize(9).fillColor(GREY).text(`Date: ${istDateTime(payment.paidAt)}`, left, y);
  y += 22;

  const row = (label: string, value: string) => {
    doc.font('Helvetica').fontSize(9).fillColor(GREY).text(label, left, y, { width: 110 });
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#16194A').text(value, left + 110, y, { width: width - 110 });
    y += 16;
  };
  row('Received from', student?.name ?? 'Tenant');
  if (student?.memberCode) row('Member ID', student.memberCode);
  if (bed?.label) row('Room / bed', bedShort(bed.label));
  if (student?.phone) row('Mobile', formatPhone(student.phone));

  // What the money paid for.
  y += 8;
  doc.rect(left, y, width, 20).fill('#EEF1F9');
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(9).text('Towards', left + 8, y + 6);
  doc.text('Amount', left, y + 6, { width: width - 8, align: 'right' });
  y += 26;
  const line = (label: string, amount: number) => {
    doc.font('Helvetica').fontSize(9).fillColor('#16194A').text(label, left + 8, y, { width: width - 100 });
    doc.text(money(amount), left, y, { width: width - 8, align: 'right' });
    y += 16;
  };
  for (const a of payment.allocations) line(billLabel(billById.get(idOf(a.invoiceId))), a.amount);
  if (payment.unallocated > 0) line('Advance (used for the next bills)', payment.unallocated);

  // Total.
  y += 4;
  doc.moveTo(left, y).lineTo(left + width, y).strokeColor('#D5D8E8').stroke();
  y += 10;
  doc.font('Helvetica-Bold').fontSize(12).fillColor(NAVY).text('Total received', left + 8, y);
  doc.text(money(payment.amount), left, y, { width: width - 8, align: 'right' });
  y += 26;

  const mode = PAYMENT_MODE_LABELS[payment.mode as PaymentMode] ?? payment.mode;
  row('Paid by', payment.mode === 'cashfree' ? 'Online (Cashfree)' : mode);
  if (payment.reference) row('Reference', payment.reference);
  if (collector?.name) row('Received by', collector.name);

  if (payment.status === 'void') {
    doc.save();
    doc.rotate(-30, { origin: [doc.page.width / 2, doc.page.height / 2] });
    doc.font('Helvetica-Bold').fontSize(60).fillColor('#DC2626').opacity(0.18).text('CANCELLED', 0, doc.page.height / 2 - 30, { width: doc.page.width, align: 'center' });
    doc.restore();
  }

  // Two short lines, kept above the bottom margin so nothing spills onto a second page.
  const footerY = doc.page.height - doc.page.margins.bottom - 26;
  doc.font('Helvetica').fontSize(7).fillColor(GREY).opacity(1);
  doc.text('This is a computer generated receipt and needs no signature.', left, footerY, { width, align: 'center', lineBreak: false });
  doc.text('Powered by atLease, a product of AAYAM Career Institute Pvt Ltd.', left, footerY + 11, { width, align: 'center', lineBreak: false });
  doc.end();

  // Receipt numbers have slashes (RCPT/2026-27/00001), which file names cannot.
  return { pdf: await done, filename: `Receipt-${payment.receiptNumber.replace(/[^A-Za-z0-9-]+/g, '-')}.pdf` };
}
