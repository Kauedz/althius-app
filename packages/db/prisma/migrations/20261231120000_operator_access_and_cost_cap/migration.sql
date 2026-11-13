-- Who asked to come in without being approved, the rate and ceiling the operator keeps for what the data services cost,
-- and the holds that keep a call's room under that ceiling. All of it is added: the previous release never reads it, and
-- the rows it writes keep working (a cost row without a rate counts at the deployment's rate).
CREATE TABLE "waitlist_entries" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "waitlist_entries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "waitlist_entries_email_key" ON "waitlist_entries"("email");

ALTER TABLE "deployment_settings" ADD COLUMN     "brlPerUsd" DOUBLE PRECISION NOT NULL DEFAULT 5.5,
ADD COLUMN     "providerCostCapBrlCents" INTEGER NOT NULL DEFAULT 10000;

ALTER TABLE "platform_credit_accounts" ADD COLUMN     "providerCostCapBrlCents" INTEGER;

ALTER TABLE "platform_provider_costs" ADD COLUMN     "costBrlMicros" BIGINT,
ADD COLUMN     "rateBrlPerUsd" DOUBLE PRECISION,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'spent',
ADD COLUMN     "expiresAt" TIMESTAMP(3);
