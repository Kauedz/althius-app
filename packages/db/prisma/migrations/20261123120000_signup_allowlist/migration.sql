-- Who may create an account, kept by an admin in the app: an email or an @domain.
CREATE TABLE "signup_allowlist_entries" (
    "id" TEXT NOT NULL,
    "entry" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "signup_allowlist_entries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "signup_allowlist_entries_entry_key" ON "signup_allowlist_entries"("entry");
