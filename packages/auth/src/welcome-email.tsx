/** @jsxRuntime automatic */
import type { TransactionalEmail } from "@althius/adapter-kit";
import { displayName } from "@althius/core";
import { Link, Text } from "react-email";
import { linkStyle, message } from "./email.js";

export function welcomeEmail(
  user: { email: string; name: string },
  unsubscribeUrl: string,
): Promise<TransactionalEmail> {
  return message(
    user.email,
    "Welcome to Althius",
    <>
      <Text>Hi {displayName(user.name, "there")},</Text>
      <Text>Thanks for signing up for Althius.</Text>
      <Text>
        Questions or ideas?{" "}
        <Link href="https://discord.gg/RWwKa2Sn7h" style={linkStyle}>
          Join us on Discord
        </Link>
        .
      </Text>
      <Text>Have any questions? Reply to this email.</Text>
      <Text>Equipe Althius</Text>
    </>,
    unsubscribeUrl,
  );
}
