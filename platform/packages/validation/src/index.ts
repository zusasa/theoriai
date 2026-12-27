import { z } from "zod";
/** Shared validation primitives. Domain schemas live in @sheszo/contracts. */
export const Uuid = z.string().uuid();
export const Email = z.string().trim().toLowerCase().email();
export const Slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).min(2).max(63);
export class ValidationError extends Error {
  constructor(readonly issues: z.ZodIssue[]) { super("Validation failed"); }
}
export function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new ValidationError(r.error.issues);
  return r.data;
}
