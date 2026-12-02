import "server-only";

import { db } from "@/lib/db";
import {
  getProgramBySlug,
  type ProgramDefinition,
  type ProgramDurationKey,
} from "@/data/programs";
import { DURATION_LABELS } from "@/lib/programs/custom-program";

/**
 * Resolving a program slug to its definition, catalogue or not.
 *
 * `data/programs.ts` holds the 36 published programs and is the source of
 * truth for all of them: the public listing, the enroll form and the sitemap
 * read it directly, and the `professional_programs` row for a catalogue
 * program is only a materialisation of the file, refreshed from it on every
 * enrollment.
 *
 * A request-only program has no entry in that file. It exists as a row and
 * nothing else, created by an admin so a payment link could be issued for it.
 * This module is the one place that knows both kinds exist, so the rest of the
 * program machinery keeps working with one shape.
 *
 * The catalogue is checked FIRST and wins on a slug collision. A listed
 * program's prices are decided in the file, and a row must never be able to
 * quietly re-price one.
 */

export type ResolvedProgram = ProgramDefinition & {
  /** True when this came from a row rather than the published catalogue. */
  isCustom: boolean;
};

type ProgramRow = {
  name: string;
  slug: string;
  duration: string;
  fullPrice: number;
  installTotal: number;
  firstInstall: number;
  secondInstall: number;
  careerOutcomes: string[];
  curriculum: string[];
};

function fromRow(row: ProgramRow): ResolvedProgram {
  const duration = row.duration as ProgramDurationKey;
  return {
    slug: row.slug,
    name: row.name,
    duration,
    // Rows do not store a label; the duration decides it, same as the file.
    durationLabel: DURATION_LABELS[duration] ?? row.duration,
    fullPrice: row.fullPrice,
    installTotal: row.installTotal,
    firstInstall: row.firstInstall,
    secondInstall: row.secondInstall,
    careerOutcomes: row.careerOutcomes,
    curriculum: row.curriculum,
    isCustom: true,
  };
}

const ROW_SELECT = {
  name: true,
  slug: true,
  duration: true,
  fullPrice: true,
  installTotal: true,
  firstInstall: true,
  secondInstall: true,
  careerOutcomes: true,
  curriculum: true,
} as const;

/**
 * Resolve many slugs at once, so a payment link with several programs on it
 * costs one query rather than one per program.
 *
 * Slugs that resolve to nothing are simply absent from the map; the caller
 * decides what to say about them, since the wording differs between a public
 * form and an admin one.
 */
export async function resolveProgramsBySlug(
  slugs: string[],
): Promise<Map<string, ResolvedProgram>> {
  const out = new Map<string, ResolvedProgram>();
  const missing: string[] = [];

  for (const slug of new Set(slugs)) {
    const def = getProgramBySlug(slug);
    if (def) out.set(slug, { ...def, isCustom: false });
    else missing.push(slug);
  }

  if (missing.length === 0) return out;

  const rows = await db.professionalProgram.findMany({
    // Retired programs do not resolve: a request-only program is switched off
    // rather than deleted, because its enrollments and certificates remain.
    where: { slug: { in: missing }, isActive: true },
    select: ROW_SELECT,
  });

  for (const row of rows as ProgramRow[]) out.set(row.slug, fromRow(row));

  return out;
}

/** One slug. Null when neither the catalogue nor an active row has it. */
export async function resolveProgramBySlug(
  slug: string,
): Promise<ResolvedProgram | null> {
  const resolved = await resolveProgramsBySlug([slug]);
  return resolved.get(slug) ?? null;
}

/**
 * Every request-only program, for the admin program picker.
 *
 * Unlisted by construction: this is the only screen that offers them, and
 * nothing public reads this function.
 */
export async function listCustomPrograms(): Promise<ResolvedProgram[]> {
  const rows = await db.professionalProgram.findMany({
    where: { isListed: false, isActive: true },
    orderBy: { name: "asc" },
    select: ROW_SELECT,
  });

  return (rows as ProgramRow[]).map(fromRow);
}
