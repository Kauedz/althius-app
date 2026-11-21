import type {
  ContactDataConfidence,
  ContactDataSource,
  ContactDatumOrigin,
} from "@althius/contracts";
import { useLingui } from "@lingui/react/macro";

/**
 * Where a contact detail came from and how sure it is, in the reader's words: "Althius Intelligence · verified". The
 * platform's own intelligence is always Althius Intelligence; the connections the person made are named.
 */
export function useContactOriginLabel(): (origin: ContactDatumOrigin | undefined) => string {
  const { t } = useLingui();
  const source = (value: ContactDataSource) => {
    switch (value) {
      case "platform_ai":
        return t`Althius Intelligence`;
      case "apollo":
        return "Apollo";
      case "clay":
        return "Clay";
      case "public_records":
        return t`Public records`;
      case "manual":
        return t`Added by hand`;
      case "note":
        return t`From a note`;
    }
  };
  const confidence = (value: ContactDataConfidence) => {
    switch (value) {
      case "verified":
        return t`verified`;
      case "probable":
        return t`probable`;
      case "unverified":
        return t`not verified`;
    }
  };
  return (origin) => (origin ? `${source(origin.source)} · ${confidence(origin.confidence)}` : "");
}
