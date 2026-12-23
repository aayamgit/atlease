import { z } from 'zod';
import { EXPENSE_CATEGORIES, EXPENSE_PAY_MODES, SALARY_EXPENSE_CATEGORIES, STAFF_DOCUMENT_KINDS } from '../constants';
import { isoDateSchema, objectIdSchema, paiseSchema } from './common';

const positivePaise = paiseSchema.refine((v) => v > 0, 'Enter an amount');

/** Money spent. Salary and salary advances name the staff member they were paid to. */
export const createExpenseSchema = z
  .object({
    category: z.enum(EXPENSE_CATEGORIES, { message: 'Choose what it was for' }),
    amount: positivePaise,
    date: isoDateSchema,
    hostelId: objectIdSchema.optional(),
    /** The staff member's id (their membership), for salary and advances. */
    staffId: objectIdSchema.optional(),
    /** Who was paid, for anything other than salary: "MPEB", "Ramesh plumber", "Sharma Kirana". */
    party: z.string().trim().max(80).optional(),
    /** Cash, UPI, bank transfer, card or cheque. */
    payMode: z.enum(EXPENSE_PAY_MODES).optional(),
    note: z.string().trim().max(300).optional(),
  })
  .refine((v) => !(SALARY_EXPENSE_CATEGORIES as readonly string[]).includes(v.category) || v.staffId !== undefined, {
    message: 'Choose the staff member',
    path: ['staffId'],
  });
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;

/** "YYYY-MM" */
export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');

export const expenseListQuerySchema = z.object({
  month: monthSchema.optional(),
  hostelId: objectIdSchema.optional(),
  staffId: objectIdSchema.optional(),
});

export const staffDocumentKindQuerySchema = z.object({
  kind: z.enum(STAFF_DOCUMENT_KINDS, { message: 'Say which paper this is' }),
});
