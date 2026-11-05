/** @jsxRuntime automatic */
import type { TransactionalEmail } from "@althius/adapter-kit";
import { displayName } from "@althius/core";
import { Link, Text } from "react-email";
import { linkStyle, message } from "./email.js";

export function teamInviteEmail(
  toEmail: string,
  input: {
    inviterName: string;
    organizationName: string;
    role: string;
    acceptUrl: string;
  },
): Promise<TransactionalEmail> {
  const who = displayName(input.inviterName, "A teammate");
  return message(
    toEmail,
    `${who} invited you to Althius`,
    <>
      <Text>
        {who} invited you to join {input.organizationName} on Althius as {input.role}.
      </Text>
      <Text>
        <Link href={input.acceptUrl} style={linkStyle}>
          Accept invitation
        </Link>
      </Text>
      <Text>If you were not expecting this, you can ignore the email.</Text>
      <Text>Equipe Althius</Text>
    </>,
  );
}
