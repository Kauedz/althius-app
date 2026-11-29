/** @jsxRuntime automatic */
import type { TransactionalEmail } from "@althius/adapter-kit";
import { displayName } from "@althius/core";
import { Link, Text } from "react-email";
import { linkStyle, message } from "./email.js";

export type InviteLocale = "pt-BR" | "en";

const COPY = {
  "pt-BR": {
    someone: "Um colega",
    roles: { owner: "dono", admin: "administrador", member: "editor", viewer: "leitor" } as Record<
      string,
      string
    >,
    subject: (who: string, company: string) => `${who} convidou você para ${company} no Althius`,
    body: (who: string, company: string, role: string) =>
      `${who} convidou você para fazer parte de ${company} no Althius, como ${role}.`,
    accept: "Aceitar convite",
    valid: "O convite vale por 7 dias.",
    ignore: "Se você não esperava este convite, pode ignorar este e-mail.",
    signature: "Equipe Althius",
  },
  en: {
    someone: "A teammate",
    roles: { owner: "owner", admin: "admin", member: "editor", viewer: "reader" } as Record<
      string,
      string
    >,
    subject: (who: string, company: string) => `${who} invited you to ${company} on Althius`,
    body: (who: string, company: string, role: string) =>
      `${who} invited you to join ${company} on Althius as ${role}.`,
    accept: "Accept invitation",
    valid: "The invitation is valid for 7 days.",
    ignore: "If you were not expecting this, you can ignore the email.",
    signature: "The Althius team",
  },
} as const;

/** The invitation to a company's workspace, in the language of the people the product is sold to unless told otherwise. */
export function teamInviteEmail(
  toEmail: string,
  input: {
    inviterName: string;
    organizationName: string;
    role: string;
    acceptUrl: string;
    locale?: InviteLocale;
  },
): Promise<TransactionalEmail> {
  const copy = COPY[input.locale ?? "pt-BR"];
  const who = displayName(input.inviterName, copy.someone);
  const role = copy.roles[input.role] ?? input.role;
  return message(
    toEmail,
    copy.subject(who, input.organizationName),
    <>
      <Text>{copy.body(who, input.organizationName, role)}</Text>
      <Text>
        <Link href={input.acceptUrl} style={linkStyle}>
          {copy.accept}
        </Link>
      </Text>
      <Text>{copy.valid}</Text>
      <Text>{copy.ignore}</Text>
      <Text>{copy.signature}</Text>
    </>,
  );
}
