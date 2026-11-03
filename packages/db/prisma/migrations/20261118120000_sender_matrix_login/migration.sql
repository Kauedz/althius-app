-- A sender account can be a login of a Matrix bridge, with the date the person accepted the risk of using it.
ALTER TABLE "sender_accounts"
  ADD COLUMN "matrixLoginId" TEXT,
  ADD COLUMN "riskAcceptedAt" TIMESTAMP(3);
