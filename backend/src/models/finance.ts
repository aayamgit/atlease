import {
  CAUTION_ENTRY_KINDS,
  CHARGE_CATEGORIES,
  GATEWAY_ENVIRONMENTS,
  GATEWAY_ORDER_STATUSES,
  INVOICE_KINDS,
  INVOICE_STATUSES,
  PAYMENT_MODES,
  PAYMENT_STATUSES,
  UPI_CLAIM_STATUSES,
} from '@atlease/shared';
import { randomBytes } from 'node:crypto';
import { model, Schema, type HydratedDocument, type InferSchemaType, type Types } from 'mongoose';

const { ObjectId } = Schema.Types;

/* -------------------------------- counters -------------------------------- */

/** Gap-free document numbers, e.g. key "<orgId>:INV:2026-27". Incremented inside transactions. */
const counterSchema = new Schema({ _id: { type: String, required: true }, seq: { type: Number, default: 0 } });
export const Counter = model('Counter', counterSchema);

/* -------------------------------- invoices -------------------------------- */

const invoiceItemSchema = new Schema(
  {
    category: { type: String, enum: CHARGE_CATEGORIES, required: true },
    description: { type: String, required: true },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

/** History of money changes made to an invoice after it was issued. */
const invoiceAdjustmentSchema = new Schema(
  {
    kind: { type: String, enum: ['discount', 'waiver', 'void', 'late_fee'], required: true },
    amount: { type: Number, required: true },
    reason: { type: String },
    by: { type: ObjectId, ref: 'User' },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const invoiceSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel', required: true },
    studentId: { type: ObjectId, ref: 'Student', required: true },
    stayId: { type: ObjectId, ref: 'Stay', required: true },
    /** e.g. "INV/2026-27/00042", unique inside the organization. */
    number: { type: String, required: true },
    kind: { type: String, enum: INVOICE_KINDS, required: true },
    status: { type: String, enum: INVOICE_STATUSES, default: 'open', required: true },
    /** Rent invoices only: the dates the rent covers. */
    periodFrom: { type: String },
    periodTo: { type: String },
    issueDate: { type: String, required: true },
    dueDate: { type: String, required: true },
    items: { type: [invoiceItemSchema], default: [] },
    /** All amounts in paise. total = items - discount; balance = total - paid - waived. */
    discount: { type: Number, default: 0, required: true },
    waived: { type: Number, default: 0, required: true },
    total: { type: Number, required: true },
    paid: { type: Number, default: 0, required: true },
    balance: { type: Number, required: true },
    adjustments: { type: [invoiceAdjustmentSchema], default: [] },
    createdBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
invoiceSchema.index({ organizationId: 1, number: 1 }, { unique: true });
// One rent invoice per stay per period, even if billing runs twice at once.
invoiceSchema.index(
  { stayId: 1, periodFrom: 1 },
  { unique: true, partialFilterExpression: { kind: 'rent' }, name: 'one_rent_invoice_per_period' },
);
invoiceSchema.index({ studentId: 1, status: 1, dueDate: 1 });
invoiceSchema.index({ organizationId: 1, hostelId: 1, status: 1, dueDate: 1 });
invoiceSchema.index({ organizationId: 1, issueDate: 1 });
export type InvoiceRecord = InferSchemaType<typeof invoiceSchema> & { _id: Types.ObjectId };
export type InvoiceDoc = HydratedDocument<InferSchemaType<typeof invoiceSchema>>;
export const Invoice = model('Invoice', invoiceSchema);

/* ------------------------------ payments (receipts) ------------------------ */

const allocationSchema = new Schema(
  {
    invoiceId: { type: ObjectId, ref: 'Invoice', required: true },
    amount: { type: Number, required: true, min: 1 },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const paymentSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel', required: true },
    studentId: { type: ObjectId, ref: 'Student', required: true },
    stayId: { type: ObjectId, ref: 'Stay' },
    /** e.g. "RCPT/2026-27/00042", unique inside the organization. */
    receiptNumber: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 },
    mode: { type: String, enum: PAYMENT_MODES, required: true },
    reference: { type: String },
    /** Who got the money, as written by staff: a name, UPI number, or the name on a cheque. */
    paidTo: { type: String },
    paidAt: { type: Date, required: true },
    /** Staff member who took the money; empty for online payments. */
    collectedBy: { type: ObjectId, ref: 'User' },
    remarks: { type: String },
    /** Which invoices this money paid. Advance money is allocated later as new invoices appear. */
    allocations: { type: [allocationSchema], default: [] },
    /** Not yet used against any invoice (advance / credit). */
    unallocated: { type: Number, default: 0, required: true, min: 0 },
    status: { type: String, enum: PAYMENT_STATUSES, default: 'success', required: true },
    /** Secret for the public receipt PDF link (/r/<token>): 16 characters, fits one DLT SMS variable. */
    receiptToken: { type: String, default: () => randomBytes(12).toString('base64url') },
    voidInfo: {
      reason: { type: String },
      by: { type: ObjectId, ref: 'User' },
      at: { type: Date },
    },
    gateway: {
      provider: { type: String },
      orderId: { type: String },
      cfPaymentId: { type: String },
      paymentGroup: { type: String },
      bankReference: { type: String },
    },
  },
  { timestamps: true },
);
paymentSchema.index({ organizationId: 1, receiptNumber: 1 }, { unique: true });
paymentSchema.index({ receiptToken: 1 }, { unique: true, partialFilterExpression: { receiptToken: { $type: 'string' } } });
// A gateway payment is recorded once, however many times Cashfree notifies us.
paymentSchema.index(
  { 'gateway.cfPaymentId': 1 },
  { unique: true, partialFilterExpression: { 'gateway.cfPaymentId': { $exists: true } }, name: 'one_receipt_per_gateway_payment' },
);
paymentSchema.index({ studentId: 1, paidAt: -1 });
paymentSchema.index({ organizationId: 1, hostelId: 1, paidAt: -1 });
export type PaymentRecord = InferSchemaType<typeof paymentSchema> & { _id: Types.ObjectId };
export type PaymentDoc = HydratedDocument<InferSchemaType<typeof paymentSchema>>;
export const Payment = model('Payment', paymentSchema);

/* ---------------------------- caution money ledger ------------------------- */

/** Caution money is a refundable deposit, kept apart from income. Held = collected - everything else. */
const cautionEntrySchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel', required: true },
    studentId: { type: ObjectId, ref: 'Student', required: true },
    stayId: { type: ObjectId, ref: 'Stay', required: true },
    kind: { type: String, enum: CAUTION_ENTRY_KINDS, required: true },
    amount: { type: Number, required: true, min: 1 },
    paymentId: { type: ObjectId, ref: 'Payment' },
    invoiceId: { type: ObjectId, ref: 'Invoice' },
    reason: { type: String },
    createdBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
cautionEntrySchema.index({ organizationId: 1, hostelId: 1 });
cautionEntrySchema.index({ studentId: 1, createdAt: 1 });
export const CautionEntry = model('CautionEntry', cautionEntrySchema);

/* --------------------------- payment gateway (Cashfree) -------------------- */

/**
 * Cashfree keys, added by the super admin, so money settles straight to the owner. A business can
 * have one set for all its hostels (hostelId null) and its own set for any hostel whose money goes
 * to a different account. A hostel's own keys win over the business's.
 */
const gatewayConfigSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel', default: null },
    provider: { type: String, enum: ['cashfree'], default: 'cashfree', required: true },
    environment: { type: String, enum: GATEWAY_ENVIRONMENTS, required: true },
    appId: { type: String, required: true },
    /** AES-256-GCM encrypted secret key. */
    secretEnc: { type: String, required: true, select: false },
    secretLast4: { type: String, required: true },
    /** When Cashfree last said this account may not make payment links; tenants' pages leave them out for a while. */
    linksRefusedAt: { type: Date },
    updatedBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
gatewayConfigSchema.index({ organizationId: 1, hostelId: 1 }, { unique: true });
export const GatewayConfig = model('GatewayConfig', gatewayConfigSchema);

const gatewayAttemptSchema = new Schema(
  {
    cfPaymentId: { type: String, required: true },
    status: { type: String, required: true },
    amount: { type: Number },
    message: { type: String },
    at: { type: Date },
  },
  { _id: false },
);

/** A Cashfree order created for a student to pay online. */
const gatewayOrderSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel', required: true },
    studentId: { type: ObjectId, ref: 'Student', required: true },
    environment: { type: String, enum: GATEWAY_ENVIRONMENTS, required: true },
    /** Whose keys made the order: a hostel's own (its id) or the business's (null). Checks use the same. */
    keysHostelId: { type: ObjectId, ref: 'Hostel', default: null },
    /** Our order id, sent to Cashfree as order_id. */
    orderId: { type: String, required: true, unique: true },
    cfOrderId: { type: String },
    paymentSessionId: { type: String },
    /** Set when this is a payment link on Cashfree's site; `orderId` is then its link_id. */
    linkUrl: { type: String },
    amount: { type: Number, required: true, min: 100 },
    invoiceIds: { type: [{ type: ObjectId, ref: 'Invoice' }], default: [] },
    status: { type: String, enum: GATEWAY_ORDER_STATUSES, default: 'active', required: true },
    attempts: { type: [gatewayAttemptSchema], default: [] },
    paymentId: { type: ObjectId, ref: 'Payment' },
    expiresAt: { type: Date },
    createdBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
gatewayOrderSchema.index({ studentId: 1, createdAt: -1 });
export type GatewayOrderDoc = HydratedDocument<InferSchemaType<typeof gatewayOrderSchema>>;
export const GatewayOrder = model('GatewayOrder', gatewayOrderSchema);

/* --------------------------- cash confirmations --------------------------- */

/**
 * Cash a tenant handed to someone other than the person recording it, waiting for that person's
 * OTP. The amount and the person are fixed here, so an OTP confirms exactly this payment.
 * Also used for money paid elsewhere (`other`), which the owner confirms.
 */
const cashConfirmationSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    studentId: { type: ObjectId, ref: 'Student', required: true },
    amount: { type: Number, required: true, min: 1 },
    collectorMembershipId: { type: ObjectId, ref: 'Membership', required: true },
    collectorUserId: { type: ObjectId, ref: 'User', required: true },
    requestedBy: { type: ObjectId, ref: 'User', required: true },
    /** Set for UPI to another number, cheque...: what will be recorded. Empty for cash. */
    other: {
      type: new Schema(
        {
          mode: { type: String, enum: PAYMENT_MODES, required: true },
          paidTo: { type: String },
          reference: { type: String },
          paidOn: { type: String, required: true },
          remarks: { type: String },
        },
        { _id: false },
      ),
      default: null,
    },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
    paymentId: { type: ObjectId, ref: 'Payment' },
  },
  { timestamps: true },
);
cashConfirmationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 86_400 });
export const CashConfirmation = model('CashConfirmation', cashConfirmationSchema);

/* ------------------------- paid straight to a UPI ID ----------------------- */

/** A tenant says they paid to the hostel's own UPI ID. A receipt is made only when the owner approves. */
const upiClaimSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel', required: true },
    studentId: { type: ObjectId, ref: 'Student', required: true },
    amount: { type: Number, required: true, min: 1 },
    note: { type: String, required: true },
    status: { type: String, enum: UPI_CLAIM_STATUSES, default: 'pending', required: true },
    /** Optional; helps the owner match it. */
    screenshot: { key: { type: String }, contentType: { type: String } },
    decidedBy: { type: ObjectId, ref: 'User' },
    paymentId: { type: ObjectId, ref: 'Payment' },
  },
  { timestamps: true },
);
upiClaimSchema.index({ studentId: 1 }, { unique: true, partialFilterExpression: { status: 'pending' }, name: 'one_pending_upi_claim' });
upiClaimSchema.index({ studentId: 1, createdAt: -1 });
upiClaimSchema.index({ organizationId: 1, status: 1, createdAt: 1 });
export const UpiClaim = model('UpiClaim', upiClaimSchema);
