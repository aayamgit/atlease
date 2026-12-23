import { todayISO, type ReceiptDTO } from '@atlease/shared';
import { writeFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { startOfMonth } from '../src/lib/dates';
import { getSmsProvider, type ReceiptSms } from '../src/modules/auth/sms';
import { notifyPaymentReceived } from '../src/modules/billing/receipt-notify';
import { amountInWords } from '../src/modules/billing/receipt-pdf';
import { api, bearer, createOwner, setupHostel, studentInput } from './helpers';

describe('payment received: message and receipt PDF', () => {
  it('gives each receipt a PDF link and tells the tenant', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const student = (
      await api()
        .post(`/v1/hostels/${hostel.id}/admissions`)
        .set(bearer(owner.token))
        .send({ student: studentInput({ name: 'Riya Sharma' }), bedId: rooms[0]!.beds[0]!.id, admissionDate: startOfMonth(todayISO()), expectedCheckoutDate: '2099-12-31' })
        .expect(201)
    ).body.data;
    const receipt = (
      await api().post(`/v1/students/${student.id}/payments`).set(bearer(owner.token)).send({ amount: 1_150_000, mode: 'upi', reference: 'UTR998877' }).expect(201)
    ).body.data as ReceiptDTO;
    expect(receipt.pdfUrl).toMatch(/\/r\/[A-Za-z0-9_-]{16}$/);

    const token = receipt.pdfUrl!.split('/r/')[1]!;
    const pdf = await api().get(`/v1/public/receipts/${token}`).buffer(true).parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => done(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['content-disposition']).toMatch(/filename="Receipt-RCPT-[0-9-]+\.pdf"/);
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    // The bundled Inter font is used (it has the rupee sign).
    expect((pdf.body as Buffer).toString('latin1')).toContain('Inter');
    // One page only.
    expect((pdf.body as Buffer).toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(1);
    if (process.env.SAVE_RECEIPT_PDF) writeFileSync(process.env.SAVE_RECEIPT_PDF, pdf.body as Buffer);
    await api().get('/v1/public/receipts/short').expect(404);
    await api().get(`/v1/public/receipts/${'z'.repeat(16)}`).expect(404);

    const sent: ReceiptSms[] = [];
    const spy = vi.spyOn(getSmsProvider(), 'sendReceipt').mockImplementation(async (_phone, r) => {
      sent.push(r);
    });
    expect(await notifyPaymentReceived(receipt.id)).toMatchObject({ sms: 'sent' });
    expect(sent[0]).toMatchObject({ name: 'Riya', amount: '11,500', receipt: receipt.receiptNumber, link: receipt.pdfUrl });
    expect(sent[0]!.month).toMatch(/^[A-Z][a-z]+ \d{4}$/);

    // A cancelled receipt sends nothing.
    await api().post(`/v1/payments/${receipt.id}/void`).set(bearer(owner.token)).send({ reason: 'Entered twice' }).expect(200);
    expect(await notifyPaymentReceived(receipt.id)).toMatchObject({ sms: 'skipped' });
    spy.mockRestore();
  });

  it('writes amounts in Indian words', () => {
    expect(amountInWords(1_150_000)).toBe('Eleven Thousand Five Hundred Rupees Only');
    expect(amountInWords(12_345_678_950)).toBe('Twelve Crore Thirty Four Lakh Fifty Six Thousand Seven Hundred Eighty Nine Rupees and Fifty Paise Only');
    expect(amountInWords(100)).toBe('One Rupee Only');
  });
});
