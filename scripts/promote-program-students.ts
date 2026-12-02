/**
 * Backfill the STUDENT role for people who paid for a program.
 *
 * `provisionUserAccount` used to create program enrollees with role USER, so
 * anyone who enrolled through the public enroll form or an admin payment link
 * before that was fixed is stuck: /student answers "Forbidden", assignment
 * submission rejects them, and the self-heal in data/studentdata.ts cannot
 * reach them because it runs after the role guard and keys on a missing
 * Student profile, which provisioning already gave them.
 *
 * Reports by default. Pass --apply to write. (Unlike the other scripts here,
 * which opt INTO a dry run: this one changes roles on live accounts, so the
 * harmless thing is the default.)
 *
 *   pnpm tsx scripts/promote-program-students.ts
 *   pnpm tsx scripts/promote-program-students.ts --apply
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is not set. Make sure .env is configured.");
  process.exit(1);
}

const apply = process.argv.includes("--apply");
const adapter = new PrismaNeon({ connectionString });
const db = new PrismaClient({ adapter });

/** Enrollments that mean money arrived. A seat held for an unpaid checkout does not. */
const PAID = ["FIRST_INSTALLMENT_PAID", "FULLY_PAID", "ACTIVE", "COMPLETED"] as const;

async function main() {
  // Only USER is promoted. A tutor, mentor or admin who bought a program
  // keeps the role they work under.
  const stuck = await db.user.findMany({
    where: {
      role: "USER",
      programEnrollments: { some: { status: { in: [...PAID] } } },
    },
    select: {
      id: true,
      name: true,
      email: true,
      studentProfile: { select: { id: true } },
      programEnrollments: {
        where: { status: { in: [...PAID] } },
        select: { status: true, program: { select: { name: true } } },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  console.log(
    `${stuck.length} paid program enrollee(s) still on role USER.${apply ? "" : " Reporting only; pass --apply to write."}`,
  );

  if (stuck.length === 0) return;

  let promoted = 0;
  let profiles = 0;

  for (const user of stuck) {
    const programs = user.programEnrollments
      .map((e) => `${e.program.name} (${e.status})`)
      .join(", ");
    console.log(`\n${user.name ?? "(no name)"} <${user.email}>`);
    console.log(`  ${programs}`);
    if (!user.studentProfile) console.log("  no Student profile either");

    if (!apply) continue;

    await db.user.update({ where: { id: user.id }, data: { role: "STUDENT" } });
    promoted += 1;
    console.log("  -> role STUDENT");

    if (!user.studentProfile) {
      await db.student.create({
        data: { userId: user.id, interests: [], goals: [] },
      });
      profiles += 1;
      console.log("  -> Student profile created");
    }
  }

  if (apply) {
    console.log(
      `\nDone. Promoted ${promoted} user(s), created ${profiles} Student profile(s).`,
    );
    console.log(
      "The jwt callback re-reads role from the database, so anyone signed in picks this up on their next request. No re-login needed.",
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => void db.$disconnect());
