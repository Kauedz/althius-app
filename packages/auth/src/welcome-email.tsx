/** @jsxRuntime automatic */
import type { TransactionalEmail } from "@althius/adapter-kit";
import { Text } from "react-email";
import { greeting, message } from "./email.js";

export function welcomeEmail(
  user: { email: string; name: string },
  unsubscribeUrl: string,
): Promise<TransactionalEmail> {
  return message(
    user.email,
    "Boas-vindas à Althius",
    <>
      <Text>{greeting(user.name)}</Text>
      <Text>
        Que bom ter você na Althius. Seu bot já pode encontrar empresas, mapear quem decide e
        preparar a abordagem: é só pedir na conversa.
      </Text>
      <Text>Dúvidas ou ideias? Responda este e-mail.</Text>
      <Text>Equipe Althius</Text>
    </>,
    unsubscribeUrl,
  );
}
