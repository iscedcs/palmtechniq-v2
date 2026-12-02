import { z } from "zod";

/**
 * A program an admin creates for a single request, from the payment-link
 * screen. Three fields are required; the rest of what the program machinery
 * needs is derived in lib/programs/custom-program.ts.
 */
export const createRequestProgramSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "Program name must be at least 3 characters")
    .max(80, "Program name must be under 80 characters"),
  duration: z.enum(["ONE_MONTH", "THREE_MONTHS", "SIX_MONTHS", "ONE_YEAR"]),
  // Whole naira: every program price in the catalogue is a whole-naira figure,
  // and the installment split is computed off it.
  fullPrice: z
    .number()
    .int("Price must be a whole naira value (no kobo)")
    .min(500, "Price must be at least ₦500"),
  /** Omit to take the catalogue's installment convention for this duration. */
  installTotal: z
    .number()
    .int("Installment total must be a whole naira value (no kobo)")
    .min(500, "Installment total must be at least ₦500")
    .optional(),
  careerOutcomes: z.array(z.string().trim().min(1)).max(10).optional(),
  curriculum: z.array(z.string().trim().min(1)).max(20).optional(),
});

export type CreateRequestProgramInput = z.infer<
  typeof createRequestProgramSchema
>;
