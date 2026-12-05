// W3a: checks an IMAP/SMTP e-mail login before the connector store saves it.
// SMTP is checked with nodemailer's verify(). IMAP is checked with a LOGIN command over TLS (or STARTTLS on 143),
// since this server has no IMAP library. The password is sent to the servers only and never logged or returned.

import { connect as netConnect, type Socket } from "node:net";
import { type TLSSocket, connect as tlsConnect } from "node:tls";
import nodemailer from "nodemailer";

export interface EmailServerSettings {
  host: string;
  port: number;
  security: "tls" | "starttls";
}

const TIMEOUT_MS = 10_000;

export async function verifySmtpLogin(input: {
  smtp: EmailServerSettings;
  username: string;
  password: string;
}): Promise<boolean> {
  const transport = nodemailer.createTransport({
    host: input.smtp.host,
    port: input.smtp.port,
    secure: input.smtp.security === "tls",
    requireTLS: input.smtp.security === "starttls",
    auth: { user: input.username, pass: input.password },
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
  });
  try {
    await transport.verify();
    return true;
  } catch {
    return false;
  } finally {
    transport.close();
  }
}

const quote = (value: string) => `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** true = logged in; false = refused; null = the server could not be reached. */
export function verifyImapLogin(input: {
  imap: EmailServerSettings;
  username: string;
  password: string;
}): Promise<boolean | null> {
  return new Promise((resolve) => {
    let settled = false;
    let buffer = "";
    let stage: "greeting" | "starttls" | "login" =
      input.imap.security === "tls" ? "greeting" : "starttls";
    let socket: Socket | TLSSocket =
      input.imap.security === "tls"
        ? tlsConnect({ host: input.imap.host, port: input.imap.port, servername: input.imap.host })
        : netConnect({ host: input.imap.host, port: input.imap.port });
    const done = (result: boolean | null) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };
    const timer = setTimeout(() => done(null), TIMEOUT_MS);
    const attach = (s: Socket | TLSSocket) => {
      s.setEncoding("utf8");
      s.on("data", (chunk: string) => {
        buffer += chunk;
        if (stage === "greeting" && /^\* OK/im.test(buffer)) {
          buffer = "";
          stage = "login";
          s.write(`a1 LOGIN ${quote(input.username)} ${quote(input.password)}\r\n`);
          return;
        }
        if (stage === "starttls" && /^\* OK/im.test(buffer)) {
          buffer = "";
          s.write("a0 STARTTLS\r\n");
          stage = "greeting";
          const plain = s;
          plain.once("data", (reply: string) => {
            if (!/^a0 OK/im.test(reply)) return done(false);
            const secure = tlsConnect(
              { socket: plain, servername: input.imap.host },
              () => undefined,
            );
            socket = secure;
            attach(secure);
          });
          return;
        }
        if (stage === "login" && /^a1 (OK|NO|BAD)/im.test(buffer)) {
          clearTimeout(timer);
          done(/^a1 OK/im.test(buffer));
        }
      });
      s.on("error", () => {
        clearTimeout(timer);
        done(null);
      });
    };
    attach(socket);
  });
}
