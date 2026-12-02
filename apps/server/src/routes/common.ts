import { z } from "zod";

/**
 * Every error response. `error` is a stable code the clients translate (guardrail 5: the server
 * sends no user-facing text); `details` carries the values the message needs.
 */
export const ApiError = z
  .object({
    error: z.string(),
    details: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  })
  .meta({ id: "ApiError" });

export type ApiErrorBody = z.infer<typeof ApiError>;

/** A decimal string in JSON (D10). */
export const Decimal = z
  .string()
  .regex(/^-?\d+(\.\d+)?$/)
  .meta({ id: "Decimal", description: 'Exact decimal as a string, e.g. "1234.56"' });

export const CalendarDate = z.iso.date().meta({ id: "CalendarDate" });

export const Id = z.coerce.number().int().positive();
