-- Idle tracking for exam attempts. Safe to run more than once.
ALTER TYPE "ExamEventType" ADD VALUE IF NOT EXISTS 'IDLE_STARTED';
ALTER TYPE "ExamEventType" ADD VALUE IF NOT EXISTS 'IDLE_ENDED';
