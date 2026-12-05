// W3a-2: the WhatsApp fallback transport (Baileys), used by the connector store when the Matrix bridge is missing or
// fails. The connector store only knows this interface; the Baileys implementation lives in whatsapp-baileys.ts.
import type { ConnectorLinkState, ConnectorMode } from "@althius/contracts";

export interface WhatsAppFallbackLink {
  id: string;
  spaceId: string;
  userId: string;
  provider: string;
}

export interface WhatsAppFallback {
  start(
    link: WhatsAppFallbackLink,
    options: { mode: ConnectorMode; method: "qr" | "code"; phoneNumber: string | null },
  ): Promise<ConnectorLinkState>;
  wait(link: WhatsAppFallbackLink): Promise<ConnectorLinkState>;
  requestCode(link: WhatsAppFallbackLink, phoneNumber: string): Promise<ConnectorLinkState>;
  cancel(linkId: string): Promise<void>;
  logout(linkId: string): Promise<void>;
  groups(linkId: string): Promise<Array<{ id: string; name: string }>>;
}
