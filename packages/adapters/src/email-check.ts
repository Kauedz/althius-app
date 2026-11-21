import { resolveMx } from "node:dns/promises";

/** "invalid" addresses are dropped before they are saved or charged; "unknown" means the check could not tell. */
export type EmailVerdict = "valid" | "invalid" | "unknown";

/** Checks an address before it is kept. A mailbox verification service can stand behind the same interface. */
export interface EmailCheck {
  check(email: string): Promise<EmailVerdict>;
}

export type MxResolver = (domain: string) => Promise<Array<{ exchange: string; priority: number }>>;

const LOCAL_PART = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** An address written the way mail can be delivered to: one @, a plain local part, a domain with a real top level. */
export function emailSyntaxValid(email: string): boolean {
  const at = email.lastIndexOf("@");
  if (email.length > 254 || at < 1 || email.indexOf("@") !== at) return false;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  return local.length <= 64 && LOCAL_PART.test(local) && DOMAIN.test(domain);
}

/** DNS answers that say the domain does not exist or publishes no mail exchanger. */
const NO_MAIL_DOMAIN = new Set(["ENOTFOUND", "ENODATA", "NXDOMAIN"]);
const DEFAULT_TIMEOUT_MS = 3_000;

/**
 * The address's syntax, then its domain's mail exchangers. A domain that does not exist, publishes no MX or a null MX
 * (RFC 7505) cannot take mail. A DNS failure on our side (timeout, refused, server error) is "unknown", never
 * "invalid": the address is not punished for it.
 */
export function dnsEmailCheck(
  options: { resolveMx?: MxResolver; timeoutMs?: number } = {},
): EmailCheck {
  const resolve = options.resolveMx ?? resolveMx;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return {
    async check(email) {
      const clean = email.trim().toLowerCase();
      if (!emailSyntaxValid(clean)) return "invalid";
      const domain = clean.slice(clean.lastIndexOf("@") + 1);
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const records = await Promise.race([
          resolve(domain),
          new Promise<undefined>((done) => {
            timer = setTimeout(() => done(undefined), timeoutMs);
          }),
        ]);
        if (!records) return "unknown";
        const exchanges = records.filter((record) => record.exchange && record.exchange !== ".");
        return exchanges.length > 0 ? "valid" : "invalid";
      } catch (error) {
        const code = (error as { code?: unknown }).code;
        return typeof code === "string" && NO_MAIL_DOMAIN.has(code) ? "invalid" : "unknown";
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
