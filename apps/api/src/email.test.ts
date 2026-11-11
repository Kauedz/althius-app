import { describe, expect, it, vi } from "vitest";
import { configuredEmailProvider, LogEmailProvider, maskEmail } from "./email.js";

const smtp = { smtpUrl: "smtps://smtp.example.test", emailFrom: "hello@example.test" };

describe("configuredEmailProvider", () => {
  it("falls back to log email provider when no credentials are configured and respects explicit none", () => {
    expect(
      configuredEmailProvider({ smtpUrl: undefined, emailFrom: undefined })?.describe().id,
    ).toBe("log");
    expect(configuredEmailProvider(smtp)?.describe().id).toBe("smtp");
    expect(configuredEmailProvider({ ...smtp, emailProvider: "none" })).toBeUndefined();
    expect(configuredEmailProvider({ ...smtp, emailProvider: "log" })?.describe().id).toBe("log");
  });

  it("selects the Resend API explicitly even with old SMTP settings present", () => {
    expect(
      configuredEmailProvider({
        ...smtp,
        emailProvider: "resend",
        emailApiKey: "fake-key",
      })?.describe().id,
    ).toBe("resend");
  });

  it("rejects unknown or incomplete configurations instead of disabling recovery silently", () => {
    expect(() => configuredEmailProvider({ ...smtp, emailProvider: "typo" })).toThrow(
      "EMAIL_PROVIDER",
    );
    expect(() => configuredEmailProvider({ ...smtp, emailProvider: "resend" })).toThrow(
      "EMAIL_API_KEY",
    );
    expect(() =>
      configuredEmailProvider({ smtpUrl: undefined, emailFrom: undefined, emailProvider: "smtp" }),
    ).toThrow("SMTP_URL");
  });
});

describe("LogEmailProvider", () => {
  it("masks emails correctly", () => {
    expect(maskEmail("ada@example.test")).toBe("a***@example.test");
    expect(maskEmail("john.doe@company.org")).toBe("j***@company.org");
    expect(maskEmail("invalid")).toBe("***");
  });

  it("logs reset link only in non-production", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const provider = new LogEmailProvider("development");

    await provider.send({
      to: "ada@example.test",
      subject: "Reset your password",
      text: "Click here to reset: https://example.test/reset-password?token=abc",
    });

    expect(logSpy).toHaveBeenCalledWith(
      "password reset link for a***@example.test: https://example.test/reset-password?token=abc",
    );
    logSpy.mockRestore();
  });

  it("logs a warning without url in production", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const provider = new LogEmailProvider("production");

    await provider.send({
      to: "ada@example.test",
      subject: "Reset your password",
      text: "Click here to reset: https://example.test/reset-password?token=abc",
    });

    expect(logSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalled();
    const warnCall = warnSpy.mock.calls[0]?.[0];
    expect(warnCall).toContain("a***@example.test");
    expect(warnCall).not.toContain("https://example.test/reset-password?token=abc");
    logSpy.mockRestore();
    warnSpy.mockRestore();
  });
});
