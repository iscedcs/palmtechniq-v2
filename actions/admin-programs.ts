"use server";

import { auth } from "@/auth";
import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";

import { getProgramBySlug } from "@/data/programs";
import {
  buildCustomProgramDefinition,
  DURATION_LABELS,
} from "@/lib/programs/custom-program";
import {
  createRequestProgramSchema,
  type CreateRequestProgramInput,
} from "@/schemas/program";

/**
 * Request-only programs.
 *
 * PalmTechnIQ publishes 36 programs in `data/programs.ts`, and some subjects
 * are sold only when somebody asks for them. Desktop Publishing is the case
 * this exists for: a student wanted it, the catalogue does not carry it, and
 * the only way to take their money was a developer editing that file and
 * deploying before the student lost interest.
 *
 * A program created here is a real `ProfessionalProgram` row and works
 * everywhere rows are read: payment links, enrollments, installments, the
 * lead instructor's accrual, certificates and the revenue-share screen. What
 * it does not do is appear in the catalogue. `isListed: false` keeps it off
 * /programs, /enroll and the sitemap, which all read the static file, so
 * creating one cannot quietly add a program to the public price list.
 *
 * Pricing is deliberately NOT negotiable here. This sets the program's list
 * price, which is the basis for the instructor's share if anyone ever enrolls
 * at list; the negotiated figure for one student belongs on the payment link,
 * where it already lives as `negotiatedAmount`.
 */

async function requireAdmin() {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== "ADMIN") return null;
  return session.user;
}

/** Create a program that is not in the published catalogue. */
export async function createRequestProgram(data: CreateRequestProgramInput) {
  const admin = await requireAdmin();
  if (!admin) return { ok: false as const, error: "Forbidden" };

  const parsed = createRequestProgramSchema.safeParse(data);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message || "Invalid program details",
    };
  }

  const form = parsed.data;

  if (form.installTotal !== undefined && form.installTotal < form.fullPrice) {
    return {
      ok: false as const,
      error:
        "The installment total cannot be below the full price. Paying over time costs more, not less.",
    };
  }

  const def = buildCustomProgramDefinition(form);

  // A catalogue program owns its slug. Were a row allowed to take the same
  // one, the resolver would keep returning the file's definition and the row
  // would sit there unreachable, quietly collecting nothing.
  if (getProgramBySlug(def.slug)) {
    return {
      ok: false as const,
      error: `${def.name} (${DURATION_LABELS[form.duration]}) is already a published program. Select it from the list instead.`,
    };
  }

  const clash = await db.professionalProgram.findUnique({
    where: { slug: def.slug },
    select: { id: true, name: true, isActive: true, isListed: true },
  });

  if (clash) {
    return {
      ok: false as const,
      error: clash.isActive
        ? `${clash.name} already exists at this duration. Select it from the list instead.`
        : `${clash.name} exists at this duration but was retired. Reactivate it rather than creating a second one.`,
    };
  }

  const program = await db.professionalProgram.create({
    data: {
      name: def.name,
      slug: def.slug,
      duration: def.duration,
      fullPrice: def.fullPrice,
      installTotal: def.installTotal,
      firstInstall: def.firstInstall,
      secondInstall: def.secondInstall,
      careerOutcomes: def.careerOutcomes,
      curriculum: def.curriculum,
      isListed: false,
      createdById: admin.id,
    },
    select: { id: true, slug: true, name: true },
  });

  revalidatePath("/admin/finance/payment-links");

  return {
    ok: true as const,
    program: {
      id: program.id,
      slug: program.slug,
      name: program.name,
      durationLabel: def.durationLabel,
      fullPrice: def.fullPrice,
      installTotal: def.installTotal,
    },
  };
}


/**
 * Retire a request-only program.
 *
 * Never deleted: its enrollments, installments, certificates and any
 * instructor earnings all point at it, and a program that somebody was taught
 * is a record. Retiring takes it out of the picker and out of the resolver,
 * which is all that was ever wanted.
 */
export async function retireRequestProgram(slug: string) {
  const admin = await requireAdmin();
  if (!admin) return { ok: false as const, error: "Forbidden" };

  const program = await db.professionalProgram.findUnique({
    where: { slug },
    select: { id: true, name: true, isListed: true, isActive: true },
  });

  if (!program) return { ok: false as const, error: "Program not found" };

  // Catalogue programs are decided in the file, not here.
  if (program.isListed) {
    return {
      ok: false as const,
      error: `${program.name} is a published program. It is retired by editing the catalogue, not from this screen.`,
    };
  }

  if (!program.isActive) {
    return { ok: false as const, error: `${program.name} is already retired.` };
  }

  // Conditional on still being active, so two admins clicking at once is one
  // retirement rather than a second one reporting success over nothing.
  const claimed = await db.professionalProgram.updateMany({
    where: { id: program.id, isActive: true, isListed: false },
    data: { isActive: false },
  });

  if (claimed.count === 0) {
    return {
      ok: false as const,
      error: "This program was just changed by someone else. Reload to see it.",
    };
  }

  revalidatePath("/admin/finance/payment-links");

  return { ok: true as const, name: program.name };
}
