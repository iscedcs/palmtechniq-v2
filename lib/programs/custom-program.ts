/**
 * Request-only programs: the rules for creating a program that is not in the
 * published catalogue.
 *
 * Some programs are sold on request and never listed. Desktop Publishing is
 * the case this was written for: a student asked for it, it is not one of the
 * 36 definitions in `data/programs.ts`, and until now the only way to take
 * their money was a developer adding it to that file and deploying.
 *
 * PURE, like revenue.ts and refund.ts: no `db`, no I/O, no session. The
 * catalogue is read only as a reference for pricing conventions.
 */

import {
  PROGRAMS,
  type ProgramDefinition,
  type ProgramDurationKey,
} from "@/data/programs";
import { REVENUE, roundCurrency } from "@/lib/payments/revenue";

/** The label the catalogue uses for each duration, so both read alike. */
export const DURATION_LABELS: Record<ProgramDurationKey, string> = {
  ONE_MONTH: "1 Month (Crash Course)",
  THREE_MONTHS: "3 Months",
  SIX_MONTHS: "6 Months",
  ONE_YEAR: "1 Year",
};

/** The suffix the catalogue's slugs carry, so a new slug reads the same. */
export const DURATION_SLUG_SUFFIX: Record<ProgramDurationKey, string> = {
  ONE_MONTH: "crash",
  THREE_MONTHS: "3m",
  SIX_MONTHS: "6m",
  ONE_YEAR: "1y",
};

/**
 * Fallback uplift when a duration has no catalogue program to learn from,
 * expressed as a fraction of the full price.
 */
const FALLBACK_UPLIFT_PERCENT = 0.05;

/**
 * What the catalogue charges for paying a program of this duration in
 * installments, over paying in full.
 *
 * Taken from the catalogue rather than from a formula, because the catalogue
 * does not use one. The uplift is a flat naira figure per tier (₦5,000 on a
 * crash course, ₦20,000 at three months) and the tiers are not perfectly
 * consistent with each other, so the most common figure in the tier is the
 * honest default. It is only a default: the admin sees the resulting
 * installment total and can change it.
 */
export function catalogueInstallmentUplift(
  duration: ProgramDurationKey,
  fullPrice: number,
): number {
  const counts = new Map<number, number>();
  for (const program of PROGRAMS) {
    if (program.duration !== duration) continue;
    const uplift = program.installTotal - program.fullPrice;
    counts.set(uplift, (counts.get(uplift) ?? 0) + 1);
  }

  let best: number | null = null;
  let bestCount = 0;
  for (const [uplift, count] of counts) {
    // Ties break towards the smaller uplift, so a default never overcharges.
    if (count > bestCount || (count === bestCount && best !== null && uplift < best)) {
      best = uplift;
      bestCount = count;
    }
  }

  return best ?? roundCurrency(fullPrice * FALLBACK_UPLIFT_PERCENT);
}

/**
 * The four prices a program needs, from the one or two an admin types.
 *
 * `firstInstall` is 70% of the installment total for every program in the
 * catalogue without exception, so it is derived rather than asked for, and the
 * second installment is whatever is left. The two always sum to the total,
 * which is what the installment machinery assumes.
 */
export function deriveProgramPricing({
  duration,
  fullPrice,
  installTotal,
}: {
  duration: ProgramDurationKey;
  fullPrice: number;
  /** Omit to take the catalogue's convention for this duration. */
  installTotal?: number;
}): {
  fullPrice: number;
  installTotal: number;
  firstInstall: number;
  secondInstall: number;
} {
  const total =
    installTotal ?? fullPrice + catalogueInstallmentUplift(duration, fullPrice);
  const firstInstall = roundCurrency(
    total * REVENUE.programInstallment.defaultFirstPercent,
  );

  return {
    fullPrice: roundCurrency(fullPrice),
    installTotal: roundCurrency(total),
    firstInstall,
    secondInstall: roundCurrency(total - firstInstall),
  };
}

/**
 * A slug for a program name, in the catalogue's own shape: the name, then the
 * duration, as in `desktop-publishing-crash`.
 *
 * The duration is part of the slug because the same subject is sold at several
 * durations, and the catalogue distinguishes them exactly this way.
 */
export function slugifyProgramName(
  name: string,
  duration: ProgramDurationKey,
): string {
  const base = name
    .normalize("NFKD")
    // Drop accents, so "Diseño" and "Diseno" cannot become two programs.
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    // "UI/UX" and "C++" have to survive as words, not vanish.
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return `${base}-${DURATION_SLUG_SUFFIX[duration]}`;
}

/**
 * Turn an admin's three fields into a full program definition.
 *
 * Career outcomes and curriculum are optional: a request-only program is sold
 * in a conversation, not off a page, so there is often nothing to put there
 * and an empty list is honest. Everything else the program machinery needs is
 * derived here, so a request-only program is the same shape as a catalogue one
 * everywhere downstream.
 */
export function buildCustomProgramDefinition({
  name,
  duration,
  fullPrice,
  installTotal,
  careerOutcomes = [],
  curriculum = [],
}: {
  name: string;
  duration: ProgramDurationKey;
  fullPrice: number;
  installTotal?: number;
  careerOutcomes?: string[];
  curriculum?: string[];
}): ProgramDefinition {
  const trimmed = name.trim();
  return {
    slug: slugifyProgramName(trimmed, duration),
    name: trimmed,
    duration,
    durationLabel: DURATION_LABELS[duration],
    ...deriveProgramPricing({ duration, fullPrice, installTotal }),
    careerOutcomes,
    curriculum,
  };
}
