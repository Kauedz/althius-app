import type { TransactionalEmailProvider } from "@althius/adapter-kit";
import { ResendEmailProvider, SmtpEmailProvider } from "@althius/adapters";
import { LogEmailProvider, maskEmail } from "@althius/auth";
import type { AppEnv } from "./env.js";

export { LogEmailProvider, maskEmail };

export function configuredEmailProvider(
  env: Pick<AppEnv, "emailProvider" | "emailApiKey" | "emailFrom" | "emailReplyTo" | "smtpUrl">,
): TransactionalEmailProvider | undefined {
  // Preserve existing SMTP deployments when no provider is selected explicitly; fall back to "log" when no keys are configured.
  const provider = env.emailProvider ?? (env.smtpUrl ? "smtp" : "log");
  switch (provider) {
    case "none":
      return undefined;
    case "log":
      return new LogEmailProvider();
    case "smtp":
      return new SmtpEmailProvider({
        url: env.smtpUrl ?? "",
        from: env.emailFrom ?? "",
        replyTo: env.emailReplyTo,
      });
    case "resend":
      return new ResendEmailProvider({
        apiKey: env.emailApiKey ?? "",
        from: env.emailFrom ?? "",
        replyTo: env.emailReplyTo,
      });
    default:
      throw new Error("EMAIL_PROVIDER must be none, smtp, resend, or log");
  }
}
