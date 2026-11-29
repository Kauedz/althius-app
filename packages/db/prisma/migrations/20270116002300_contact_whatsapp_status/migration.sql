-- Whether a contact's phone is on WhatsApp, once someone asked.
ALTER TABLE "target_contacts" ADD COLUMN IF NOT EXISTS "whatsappStatus" TEXT;
ALTER TABLE "target_contacts" ADD COLUMN IF NOT EXISTS "whatsappCheckedAt" TIMESTAMP(3);
