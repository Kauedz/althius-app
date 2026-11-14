/** @jsxRuntime automatic */
import type { TransactionalEmail } from "@althius/adapter-kit";
import { Text } from "react-email";
import { message } from "./email.js";

/** What the operator sends to their own address to see that the deployment's e-mail really goes out. */
export function testEmail(toEmail: string): Promise<TransactionalEmail> {
  return message(
    toEmail,
    "E-mail de teste do Althius",
    <>
      <Text>Se você está lendo isto, o envio de e-mails do Althius está funcionando.</Text>
      <Text>Equipe Althius</Text>
    </>,
  );
}
