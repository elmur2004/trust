-- New status values, alone in their own migration: PostgreSQL lets a new enum value be used only after the transaction
-- that added it has committed, and the next migration uses both in constraints.

-- AlterEnum
ALTER TYPE "ProjectStatus" ADD VALUE 'CANCELLED';

-- AlterEnum
ALTER TYPE "QuotationStatus" ADD VALUE 'CANCELLED';
