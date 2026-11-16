# Voz, ditado e chamadas

Você pode falar com os bots em vez de digitar, ouvir as respostas em voz alta e atender ligações do bot. O Althius traz uma voz e um reconhecimento de fala **abertos e sem chave**, que rodam no próprio servidor, e também aceita provedores de voz externos.

## Ditar uma mensagem

No campo de mensagem, toque em **Ditar** (o microfone). Fale normalmente e o texto aparece no campo, com pontuação. O desenho de ondas mostra que o microfone está ouvindo. Toque em **Parar o ditado** quando terminar e revise antes de enviar.

Na primeira vez, o navegador pede permissão para usar o microfone. Se negar, o ditado não funciona, e você precisa liberar nas configurações do navegador ou do sistema.

> **Qual transcrição é usada?** Se o seu servidor tem o reconhecimento de fala do Althius, é ele. Se não, o app tenta usar o do próprio navegador (funciona melhor no Chrome e no app de desktop). Se nenhum estiver disponível, o app avisa e sugere conectar um provedor de voz.

## Segurar para falar

Segure o botão de gravar, fale e **solte para enviar**. Deslize para cima para **travar** a gravação, e use **Descartar gravação** para cancelar. Enquanto transcreve, aparece *Transcrevendo…*.

## Ouvir as respostas

- **Em uma mensagem:** passe o mouse (ou toque) e escolha **Falar**. **Parar** interrompe a leitura.
- **Sempre:** no painel do bot, ligue **Leia as respostas em voz alta**. O bot passa a ler cada resposta sozinho.
- **A voz:** escolha a voz do bot no mesmo painel. Dá para **Ouvir uma amostra** antes de decidir.

## Chamadas

Em **Ligar**, no alto da conversa, você faz uma chamada de voz com o bot. A tela de chamada mostra o estado (*Ouvindo*, *Pensando*, *Falando*), a **transcrição** e os botões **Silenciar**, **Minimizar chamada** e **Desligar**.

O bot também pode **ligar para você** quando precisa de uma resposta ou quer avisar algo importante. Você vê *"{nome} está ligando para você"* e pode atender ou **Recusar**. Chamadas perdidas e recusadas ficam registradas na conversa, com a opção **Retornar a ligação**.

As preferências de chamadas ficam em **Configurações → Geral → Chamadas**.

## Configurar a voz

Em **Configurações → Voz** você escolhe de onde vêm a fala e a transcrição.

| Opção | Quando usar |
| --- | --- |
| **Vozes do Althius** | O padrão aberto, sem chave. Vozes em português e outros idiomas, e transcrição com pontuação. Depende de o servidor ter o serviço de voz ligado. |
| **Seu servidor próprio** | Você aponta a **URL do servidor** de um serviço compatível com o formato de voz da OpenAI. |
| **Um provedor externo** | Você cola uma **Chave de API** e escolhe o provedor. |

Campos que aparecem conforme o provedor: **Modelo de fala**, **Modelo de transcrição** e **Voz**. Em **Falar apenas** o provedor só lê as respostas, sem transcrever. Use **Ouvir uma amostra** para testar. **Desconectar** remove o provedor.

Se aparecer *Seu provedor de voz está sem crédito* ou *recusou a chave*, o problema está na conta do provedor. Corrija lá e tente de novo.

## Em um espaço específico

A voz pode ser personalizada por espaço, em **Configurações → Espaço**. Veja [Espaços, membros e convites](/docs/equipe/espacos).
