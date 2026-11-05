// The hidden-customer WhatsApp: a second WhatsApp a person connects only for tests. It lives under its own Matrix
// user, so its login and its rooms are never the sequences' and a sequence can never send from it.
import { randomUUID } from "node:crypto";
import type { MatrixClient } from "./client.js";
import { whatsappIdentifier } from "./sender.js";

/** The Matrix user behind a person's hidden-customer WhatsApp. */
export function probeMatrixUser(userId: string): string {
  return `${userId}-probe`;
}

/**
 * Sends one approved test from the person's hidden-customer WhatsApp. The chat is remembered before anything goes
 * out, so the company's answer is found for the test; a failure before the message left throws and nothing was sent.
 */
export async function sendProbeMessage(deps: {
  client: MatrixClient;
  userId: string;
  phone: string;
  text: string;
  remember(roomId: string): Promise<void>;
}): Promise<void> {
  const identifier = whatsappIdentifier(deps.phone);
  if (!identifier) throw new Error("invalid_phone");
  const matrixUser = probeMatrixUser(deps.userId);
  await deps.client.ensureUser(matrixUser);
  const [login] = await deps.client.logins(matrixUser, "whatsapp");
  if (!login) throw new Error("no_probe_account");
  const { roomId } = await deps.client.startChat(matrixUser, "whatsapp", login, identifier);
  await deps.client.joinRoom(matrixUser, roomId);
  await deps.remember(roomId);
  await deps.client.sendText(matrixUser, roomId, deps.text, randomUUID());
}
