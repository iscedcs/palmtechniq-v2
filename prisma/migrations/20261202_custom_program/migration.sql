-- Request-only programs: an admin can create a program that is not in the
-- published catalogue (data/programs.ts) so a negotiated payment link can be
-- issued for it. Unlisted programs never appear on /programs, /enroll or in
-- the sitemap, all of which read the static catalogue.
--
-- Additive and idempotent: existing rows are catalogue programs, which are
-- listed by definition, so the default is true.
ALTER TABLE "professional_programs" ADD COLUMN IF NOT EXISTS "isListed" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "professional_programs" ADD COLUMN IF NOT EXISTS "createdById" TEXT;
