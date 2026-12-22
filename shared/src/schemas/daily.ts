import { z } from 'zod';
import { MEALS, MOVEMENT_TYPES, NIGHT_STATUSES, WEEKDAYS } from '../constants';
import { isoDateSchema, objectIdSchema } from './common';

const dishSchema = z.string().trim().max(200);

/** One day's meals, e.g. { breakfast: "Poha, tea", dinner: "Dal, rice, roti" }. */
const dayMenuSchema = z.object(Object.fromEntries(MEALS.map((m) => [m, dishSchema.optional()])) as Record<(typeof MEALS)[number], z.ZodOptional<typeof dishSchema>>);

/** The weekly menu, repeated every week. */
export const updateMenuSchema = z.object({
  days: z.object(Object.fromEntries(WEEKDAYS.map((d) => [d, dayMenuSchema.optional()])) as Record<(typeof WEEKDAYS)[number], z.ZodOptional<typeof dayMenuSchema>>),
});
export type UpdateMenuInput = z.infer<typeof updateMenuSchema>;

export const mealQuerySchema = z.object({
  date: isoDateSchema,
  meal: z.enum(MEALS),
});

/** Who ate a meal: the full list of tenants who ate (others did not). */
export const saveMealAttendanceSchema = z.object({
  date: isoDateSchema,
  meal: z.enum(MEALS),
  studentIds: z.array(objectIdSchema).max(2000),
});

export const dateQuerySchema = z.object({ date: isoDateSchema.optional() });

/** A tenant going out or coming back in. */
export const recordMovementSchema = z.object({
  studentId: objectIdSchema,
  type: z.enum(MOVEMENT_TYPES),
  note: z.string().trim().max(200).optional(),
});

/** Night roll call for a date. Tenants left out are not marked. */
export const saveNightAttendanceSchema = z.object({
  date: isoDateSchema,
  records: z
    .array(z.object({ studentId: objectIdSchema, status: z.enum(NIGHT_STATUSES) }))
    .max(2000),
});
