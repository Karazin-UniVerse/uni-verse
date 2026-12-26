-- AlterTable
ALTER TABLE "Opportunity" ADD COLUMN "submittedAt" TIMESTAMP(3);

-- Backfill existing moderation queue items with their last update timestamp
UPDATE "Opportunity"
SET "submittedAt" = "updatedAt"
WHERE "status" = 'READY_FOR_REVIEW';
