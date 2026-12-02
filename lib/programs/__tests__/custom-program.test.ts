import { describe, expect, it } from "vitest";

import { PROGRAMS, type ProgramDurationKey } from "@/data/programs";
import { REVENUE } from "@/lib/payments/revenue";
import {
  buildCustomProgramDefinition,
  catalogueInstallmentUplift,
  deriveProgramPricing,
  slugifyProgramName,
} from "../custom-program";

const DURATIONS: ProgramDurationKey[] = [
  "ONE_MONTH",
  "THREE_MONTHS",
  "SIX_MONTHS",
  "ONE_YEAR",
];

describe("the slug a request-only program gets", () => {
  it("reads like a catalogue slug", () => {
    expect(slugifyProgramName("Desktop Publishing", "ONE_MONTH")).toBe(
      "desktop-publishing-crash",
    );
    expect(slugifyProgramName("Desktop Publishing", "THREE_MONTHS")).toBe(
      "desktop-publishing-3m",
    );
  });

  it("carries the duration, because the same subject is sold at several", () => {
    const slugs = DURATIONS.map((d) => slugifyProgramName("Data Analytics", d));
    expect(new Set(slugs).size).toBe(DURATIONS.length);
  });

  it("survives punctuation, spacing and case", () => {
    expect(slugifyProgramName("  UI/UX   Design  ", "SIX_MONTHS")).toBe(
      "ui-ux-design-6m",
    );
    expect(slugifyProgramName("C++ for Engineers", "ONE_MONTH")).toBe(
      "c-for-engineers-crash",
    );
  });

  it("folds accents, so one subject cannot become two programs", () => {
    expect(slugifyProgramName("Diseño Gráfico", "ONE_MONTH")).toBe(
      slugifyProgramName("Diseno Grafico", "ONE_MONTH"),
    );
  });

  it("collides with the catalogue when it names a catalogue program", () => {
    // This collision is the check the create action relies on: a request-only
    // program must never take a published program's slug.
    const slug = slugifyProgramName("Graphic Design", "ONE_MONTH");
    expect(PROGRAMS.some((p) => p.slug === slug)).toBe(true);
  });
});

describe("the prices derived for a request-only program", () => {
  it("splits the installment total 70/30, as every catalogue program does", () => {
    const pricing = deriveProgramPricing({
      duration: "ONE_MONTH",
      fullPrice: 90_000,
      installTotal: 95_000,
    });

    expect(pricing.firstInstall).toBe(66_500);
    expect(pricing.secondInstall).toBe(28_500);
    expect(pricing.firstInstall + pricing.secondInstall).toBe(
      pricing.installTotal,
    );
  });

  it("matches the crash-course catalogue price exactly, with no override", () => {
    // A ₦90,000 one-month program should come out at the figures the twelve
    // catalogue crash courses already use.
    const pricing = deriveProgramPricing({
      duration: "ONE_MONTH",
      fullPrice: 90_000,
    });

    expect(pricing.installTotal).toBe(95_000);
    expect(pricing.firstInstall).toBe(66_500);
    expect(pricing.secondInstall).toBe(28_500);
  });

  it.each(DURATIONS)(
    "takes an uplift for %s that some catalogue program of that duration uses",
    (duration) => {
      const uplift = catalogueInstallmentUplift(duration, 100_000);
      const tier = PROGRAMS.filter((p) => p.duration === duration);

      expect(tier.length).toBeGreaterThan(0);
      expect(
        tier.some((p) => p.installTotal - p.fullPrice === uplift),
        `no ${duration} program has an uplift of ${uplift}`,
      ).toBe(true);
    },
  );

  it.each(DURATIONS)(
    "always charges more over time than up front, for %s",
    (duration) => {
      const pricing = deriveProgramPricing({ duration, fullPrice: 250_000 });
      expect(pricing.installTotal).toBeGreaterThan(pricing.fullPrice);
    },
  );

  it("keeps the two parts summing to an overridden total", () => {
    // Odd numbers are where a 70/30 split would otherwise lose or invent a
    // naira, and the installment machinery assumes the parts reconcile.
    for (const total of [99_999, 100_001, 333_333, 1_000_003]) {
      const pricing = deriveProgramPricing({
        duration: "THREE_MONTHS",
        fullPrice: 90_000,
        installTotal: total,
      });
      expect(pricing.firstInstall + pricing.secondInstall).toBe(total);
    }
  });

  it("puts 70% in the first part, as the programme installment rule says", () => {
    const pricing = deriveProgramPricing({
      duration: "SIX_MONTHS",
      fullPrice: 800_000,
      installTotal: 840_000,
    });
    expect(pricing.firstInstall).toBe(
      840_000 * REVENUE.programInstallment.defaultFirstPercent,
    );
  });
});

describe("the definition handed to the database", () => {
  it("is the same shape a catalogue program has", () => {
    const def = buildCustomProgramDefinition({
      name: "Desktop Publishing",
      duration: "ONE_MONTH",
      fullPrice: 90_000,
    });

    const sample = PROGRAMS[0];
    expect(Object.keys(def).sort()).toEqual(Object.keys(sample).sort());
  });

  it("trims the name it was given and labels the duration", () => {
    const def = buildCustomProgramDefinition({
      name: "  Desktop Publishing  ",
      duration: "ONE_MONTH",
      fullPrice: 90_000,
    });

    expect(def.name).toBe("Desktop Publishing");
    expect(def.durationLabel).toBe("1 Month (Crash Course)");
    expect(def.slug).toBe("desktop-publishing-crash");
  });

  it("accepts an empty curriculum, because these are sold in conversation", () => {
    const def = buildCustomProgramDefinition({
      name: "Desktop Publishing",
      duration: "ONE_MONTH",
      fullPrice: 90_000,
    });

    expect(def.careerOutcomes).toEqual([]);
    expect(def.curriculum).toEqual([]);
  });
});
