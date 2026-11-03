-- A LinkedIn step is a message, a connection request or a connection request with a note.
ALTER TABLE "target_sequence_steps" ADD COLUMN "linkedinKind" TEXT NOT NULL DEFAULT 'message';
