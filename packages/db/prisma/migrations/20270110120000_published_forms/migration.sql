-- Published lead-capture forms and submissions
CREATE TABLE "published_forms" (
  "id" TEXT NOT NULL,
  "spaceId" TEXT NOT NULL,
  "pageId" TEXT,
  "createdById" TEXT,
  "slug" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "submitLabel" TEXT NOT NULL DEFAULT 'Enviar',
  "successMessage" TEXT NOT NULL DEFAULT 'Recebemos seu contato.',
  "consentLabel" TEXT NOT NULL DEFAULT 'Concordo em compartilhar meus dados para contato comercial.',
  "privacyText" TEXT,
  "fields" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'live',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "published_forms_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "published_form_submissions" (
  "id" TEXT NOT NULL,
  "spaceId" TEXT NOT NULL,
  "formId" TEXT NOT NULL,
  "accountId" TEXT,
  "contactId" TEXT,
  "status" TEXT NOT NULL,
  "reason" TEXT,
  "payload" JSONB NOT NULL,
  "consentAcceptedAt" TIMESTAMP(3),
  "consentKind" TEXT,
  "consentTermVersion" TEXT,
  "ipHash" TEXT,
  "userAgent" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "published_form_submissions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "published_forms_slug_key" ON "published_forms"("slug");
CREATE INDEX "published_forms_spaceId_status_createdAt_idx" ON "published_forms"("spaceId", "status", "createdAt");
CREATE INDEX "published_forms_pageId_idx" ON "published_forms"("pageId");
CREATE INDEX "published_form_submissions_spaceId_formId_createdAt_idx" ON "published_form_submissions"("spaceId", "formId", "createdAt");
CREATE INDEX "published_form_submissions_spaceId_accountId_createdAt_idx" ON "published_form_submissions"("spaceId", "accountId", "createdAt");
CREATE INDEX "published_form_submissions_formId_status_createdAt_idx" ON "published_form_submissions"("formId", "status", "createdAt");

ALTER TABLE "published_forms" ADD CONSTRAINT "published_forms_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "published_forms" ADD CONSTRAINT "published_forms_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "published_pages"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "published_forms" ADD CONSTRAINT "published_forms_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "published_form_submissions" ADD CONSTRAINT "published_form_submissions_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "published_form_submissions" ADD CONSTRAINT "published_form_submissions_formId_fkey" FOREIGN KEY ("formId") REFERENCES "published_forms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "published_form_submissions" ADD CONSTRAINT "published_form_submissions_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "target_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "published_form_submissions" ADD CONSTRAINT "published_form_submissions_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "target_contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "published_forms" ENABLE ROW LEVEL SECURITY;
CREATE POLICY published_forms_tenant ON "published_forms"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY published_forms_system ON "published_forms"
  USING (current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "published_form_submissions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY published_form_submissions_tenant ON "published_form_submissions"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY published_form_submissions_system ON "published_form_submissions"
  USING (current_setting('app.rls_bypass', true) = 'on');
