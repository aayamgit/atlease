import type { z } from 'zod';
import { AppError } from './errors';

/** Parses input with a shared zod schema, or throws a 400 listing every problem. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      path: issue.path.map(String).join('.'),
      message: issue.message,
    }));
    throw new AppError(400, 'VALIDATION_ERROR', details[0]?.message ?? 'Invalid input', details);
  }
  return result.data;
}
