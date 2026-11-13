/** @jsxRuntime automatic */
import type { TransactionalEmail } from "@althius/adapter-kit";
import { Link, Text } from "react-email";
import { greeting, linkStyle, message } from "./email.js";

export function referralEmail(
  user: { email: string; name: string },
  invitePageUrl: string,
  unsubscribeUrl: string,
): Promise<TransactionalEmail> {
  return message(
    user.email,
    "Indique a Althius",
    <>
      <Text>{greeting(user.name)}</Text>
      <Text>
        Indique a Althius e ganhe um mês grátis quando a pessoa indicada assinar um plano com um
        cartão novo.{" "}
        <Link href={invitePageUrl} style={linkStyle}>
          Abra a Althius
        </Link>{" "}
        e escolha Convidar amigos para pegar o seu link.
      </Text>
      <Text>Dúvidas? Responda este e-mail.</Text>
      <Text>Equipe Althius</Text>
    </>,
    unsubscribeUrl,
  );
}
