-- A voice message the person sent through a bridge: where the bridge keeps it, its type and length.
ALTER TABLE "target_interactions" ADD COLUMN "mediaUrl" TEXT;
ALTER TABLE "target_interactions" ADD COLUMN "mediaType" TEXT;
ALTER TABLE "target_interactions" ADD COLUMN "mediaDurationMs" INTEGER;
