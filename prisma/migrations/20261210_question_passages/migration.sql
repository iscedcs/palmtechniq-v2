-- Shared passages (scenarios, case studies, log excerpts) for exam questions.
--
-- A passage belongs to a question bank; bank questions may point at one.
-- Exam questions freeze a copy at publish (passageKey/Title/Body), so a later
-- edit or delete in the bank never changes a published paper.
--
-- Additive and idempotent: every new column is nullable and existing questions
-- simply have no passage.
CREATE TABLE IF NOT EXISTS "question_passages" (
    "id" TEXT NOT NULL,
    "bankId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "question_passages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "question_passages_bankId_idx" ON "question_passages"("bankId");

DO $$ BEGIN
  ALTER TABLE "question_passages" ADD CONSTRAINT "question_passages_bankId_fkey"
    FOREIGN KEY ("bankId") REFERENCES "question_banks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "bank_questions" ADD COLUMN IF NOT EXISTS "passageId" TEXT;
CREATE INDEX IF NOT EXISTS "bank_questions_passageId_idx" ON "bank_questions"("passageId");

DO $$ BEGIN
  ALTER TABLE "bank_questions" ADD CONSTRAINT "bank_questions_passageId_fkey"
    FOREIGN KEY ("passageId") REFERENCES "question_passages"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "exam_questions" ADD COLUMN IF NOT EXISTS "passageKey" TEXT;
ALTER TABLE "exam_questions" ADD COLUMN IF NOT EXISTS "passageTitle" TEXT;
ALTER TABLE "exam_questions" ADD COLUMN IF NOT EXISTS "passageBody" TEXT;
