import { db } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { generatePasswordResetToken } from "@/lib/token";
import { SITE_URL } from "@/lib/site";
import { randomBytes } from "crypto";

/**
 * Provision a user account after a successful program enrollment payment.
 * - If the user already exists, links the enrollment to that user.
 * - If not, creates an account with temporary credentials and a password
 *   reset link so they can set their own password.
 * - Either way, leaves them with the STUDENT role and a Student profile,
 *   which is what /student, assignment submission and the student stats all
 *   gate on. The role is re-read from the database in the jwt callback, so
 *   an existing signed-in user picks it up on their next request.
 *
 * Shared by the public enroll-form verify flow and the admin payment-link
 * verify flow — one implementation so both behave identically.
 *
 * Returns { isNew, userId, tempPassword?, resetLink? }
 */
export async function provisionUserAccount(enrollment: {
  id: string;
  email: string;
  fullName: string;
  phone?: string | null;
}) {
  const existingUser = await db.user.findUnique({
    where: { email: enrollment.email },
    select: { id: true, role: true },
  });

  if (existingUser) {
    // Paying for a program makes them a student, the same way the course
    // checkout promotes in finalizePaystack. Only USER is promoted: a tutor,
    // mentor or admin who buys a program keeps the role they work under, and
    // the Student profile is what their dashboard reads either way.
    if (existingUser.role === "USER") {
      await db.user.update({
        where: { id: existingUser.id },
        data: { role: "STUDENT" },
      });
    }

    await db.student.upsert({
      where: { userId: existingUser.id },
      update: {},
      create: { userId: existingUser.id, interests: [], goals: [] },
    });

    await db.programEnrollment.update({
      where: { id: enrollment.id },
      data: { userId: existingUser.id },
    });
    return { isNew: false, userId: existingUser.id };
  }

  const tempPassword = generateTempPassword();
  const hashedPassword = await hashPassword(tempPassword);

  const newUser = await db.user.create({
    data: {
      email: enrollment.email,
      name: enrollment.fullName,
      phone: enrollment.phone ?? undefined,
      password: hashedPassword,
      // They paid for a program before this account existed, so STUDENT is
      // what they are. Left at USER, /student answers Forbidden and the
      // self-heal in data/studentdata.ts cannot reach them: it runs after the
      // role guard and keys on a missing Student profile, which they have.
      role: "STUDENT",
      emailVerified: new Date(), // Auto-verified since they paid
      isVerified: true,
    },
  });

  await db.student.create({
    data: { userId: newUser.id },
  });

  await db.programEnrollment.update({
    where: { id: enrollment.id },
    data: { userId: newUser.id },
  });

  const resetToken = await generatePasswordResetToken(enrollment.email);

  return {
    isNew: true,
    userId: newUser.id,
    tempPassword,
    resetLink: `${SITE_URL}/new-password?token=${resetToken.token}`,
  };
}

function generateTempPassword(length = 12): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%";
  const bytes = randomBytes(length);
  return Array.from(bytes, (byte) => chars[byte % chars.length]).join("");
}
