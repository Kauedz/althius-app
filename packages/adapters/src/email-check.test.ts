import { describe, expect, it, vi } from "vitest";
import { dnsEmailCheck, emailSyntaxValid, type MxResolver } from "./email-check.js";

const dnsError = (code: string) => Object.assign(new Error(code), { code });

/** A DNS that answers from a table, offline: a domain missing from it does not exist. */
function fakeDns(table: Record<string, Array<{ exchange: string; priority: number }> | Error>) {
  return vi.fn<MxResolver>(async (domain) => {
    const answer = table[domain];
    if (answer === undefined) throw dnsError("ENOTFOUND");
    if (answer instanceof Error) throw answer;
    return answer;
  });
}

describe("emailSyntaxValid", () => {
  it("accepts ordinary addresses and refuses broken ones", () => {
    for (const ok of ["ana@acme.com.br", "ana.souza+vendas@acme.com", "a_b-c@sub.acme.io"]) {
      expect(emailSyntaxValid(ok), ok).toBe(true);
    }
    for (const bad of [
      "ana",
      "ana@",
      "@acme.com",
      "ana@@acme.com",
      "ana@acme",
      "ana..souza@acme.com",
      ".ana@acme.com",
      "ana souza@acme.com",
      "ana@acme..com",
      "ana@-acme.com",
      `${"a".repeat(65)}@acme.com`,
    ]) {
      expect(emailSyntaxValid(bad), bad).toBe(false);
    }
  });
});

describe("dnsEmailCheck", () => {
  const dns = fakeDns({
    "acme.com.br": [{ exchange: "mx.acme.com.br", priority: 10 }],
    "nomail.com.br": [{ exchange: ".", priority: 0 }],
    "empty.com.br": [],
    "nodata.com.br": dnsError("ENODATA"),
    "flaky.com.br": dnsError("ETIMEOUT"),
    "refused.com.br": dnsError("ECONNREFUSED"),
  });
  const check = dnsEmailCheck({ resolveMx: dns });

  it("is valid when the domain publishes a mail exchanger", async () => {
    expect(await check.check(" Ana@ACME.com.br ")).toBe("valid");
    expect(dns).toHaveBeenCalledWith("acme.com.br");
  });

  it("is invalid for bad syntax without asking the DNS", async () => {
    dns.mockClear();
    expect(await check.check("ana@acme")).toBe("invalid");
    expect(dns).not.toHaveBeenCalled();
  });

  it("is invalid when the domain does not exist, has no MX or a null MX", async () => {
    expect(await check.check("ana@doesnotexist.com.br")).toBe("invalid");
    expect(await check.check("ana@nodata.com.br")).toBe("invalid");
    expect(await check.check("ana@empty.com.br")).toBe("invalid");
    expect(await check.check("ana@nomail.com.br")).toBe("invalid");
  });

  it("is unknown, never invalid, when the DNS fails on our side or does not answer in time", async () => {
    expect(await check.check("ana@flaky.com.br")).toBe("unknown");
    expect(await check.check("ana@refused.com.br")).toBe("unknown");
    vi.useFakeTimers();
    try {
      const slow = dnsEmailCheck({ resolveMx: () => new Promise(() => {}), timeoutMs: 3_000 });
      const verdict = slow.check("ana@acme.com.br");
      await vi.advanceTimersByTimeAsync(3_000);
      expect(await verdict).toBe("unknown");
    } finally {
      vi.useRealTimers();
    }
  });
});
