# Adaptadores e provedores

Nenhum fornecedor é obrigatório para rodar o produto. Modelos, computadores, memória, voz, e-mail, mensageria e serviços de dados ficam **opcionais** e **atrás de interfaces neutras**. Este documento explica o desenho e como acrescentar um provedor.

## O desenho

```
@althius/adapter-kit   →  interfaces neutras (SandboxProvider, VoiceProvider, ...)
@althius/adapters      →  implementações, uma por fornecedor, e as fábricas
apps/api, apps/worker  →  raízes de composição: escolhem e montam os adaptadores
```

Regras:

- **SDK, configuração e tradução de um fornecedor** vivem **só no adaptador**. Nada de `import` de SDK fora de `packages/adapters`.
- Um provedor novo **reutiliza os contratos e os testes de conformidade** existentes, que são **determinísticos e offline**.
- Pacotes que a maioria não usa carregam por **`import()` dinâmico**, só quando configurados, e precisam ser pacotes de reputação ou a **API direta** de uma marca estabelecida.
- **Não crie variáveis de ambiente por provedor ou modelo** quando a conexão genérica (por exemplo, a compatível com OpenAI) resolve.

## As interfaces principais

Estão em `packages/adapter-kit/src/interfaces.ts`:

| Interface | Para quê | Exemplos de implementação |
| --- | --- | --- |
| `ModelProvider` | Falar com modelos de IA. | OpenAI, Anthropic, OpenRouter, Ollama, servidores compatíveis com OpenAI. |
| `AgentRuntime` | O laço do agente (ferramentas, contexto). | Pi. |
| `SandboxProvider` | O **computador** do bot. | Docker, E2B, Daytona, Novita, CreateOS, Boat, Boxd, Wuying, e `desktop` (dev). |
| `VoiceProvider` | Falar e transcrever. | Vozes do Althius (Kokoro e Whisper), Cartesia e outros. |
| `TransactionalEmailProvider` | E-mail de convite e redefinição. | Resend, SMTP. |
| `MemoryStore` e `SemanticMemoryProvider` | Memória dos bots. | Arquivo local, Honcho, Serenity, Supermemory. |
| `ConnectorProvider` e `ManagedConnectorProvider` | Aplicativos conectáveis. | Composio, MCP. |
| `MessagingSurface` | Canais de mensagens. | Telegram, WhatsApp (ponte Matrix), Slack. |
| `KeyProvider` e `SecretStore` | Chaves e segredos. | Local, AWS KMS, Infisical. |
| `ObjectStorage` e `ArtifactStore` | Arquivos. | Disco, S3 compatível. |
| `BillingProvider` | Cobrança. | Emulador e provedor real. |
| `AutoReviewProvider` | Decide ações no modo **Auto**. | Um LLM, ou o Laya (modelo aberto de decisão). |
| `WebSearchProvider`, `WebFetchProvider`, `BrowserProvider` | Web e navegador. | Provedores de busca e navegadores gerenciados. |
| `CloudAgentProvider` | Agentes de código na nuvem. | Cursor e outros. |
| `JobPublisher` e `JobWorkerHost` | Filas de jobs. | Graphile Worker (Postgres). |

## Fábricas e registro

Cada área tem uma **fábrica** em `packages/adapters/src`, que lê a configuração e devolve o adaptador certo: `sandbox-factory.ts`, `voice-factory.ts`, `auto-review-factory.ts`, `browser-provider-factory.ts` e outras. Os adaptadores também se registram em `adapter-kit/src/registry.ts`. As raízes de composição só chamam a fábrica.

## Acrescentar um provedor

1. **Existe a interface?** Se sim, siga em frente. Se não, proponha a interface em `adapter-kit` **antes** de implementar, e descreva a fronteira externa que ela protege.
2. **Implemente o adaptador** em `packages/adapters/src/<nome>.ts`. Importe o SDK só ali.
3. **Traduza erros** para os tipos do `adapter-kit` (`model-errors`, `sandbox-errors`, `voice-errors`…), para a interface do usuário tratar de forma uniforme.
4. **Registre na fábrica**, com o valor de configuração (por exemplo, `SANDBOX_PROVIDER=meu-provedor`).
5. **Teste** com o **teste de conformidade offline** da interface. Não chame a rede nos testes.
6. **Documente** a configuração em `docs/` e, se for opcional e pesado, carregue com `import()` dinâmico.
7. **Descreva no PR** o provedor novo, a configuração e por que é necessário. Revisores sinalizam mudanças que a descrição não menciona.

## Modelos, papéis e respostas rápidas

O Althius escolhe o modelo de cada execução por **papel**:

| Papel | Uso |
| --- | --- |
| `main` | Conversas e tarefas. |
| `approval` | Decide no modo Auto. |
| `fast` | Mensagens curtas e leves. |

A lógica fica em `packages/adapters/src/executor.ts` (`runModelChoice`, `fastReplyChoice`) e `model-roles.ts`; a heurística de "mensagem rápida" (texto curto, sem link, código, `@` ou verbo de ação) fica em `packages/core/src/quick-message.ts`. Os papéis e os modelos de reserva são salvos por espaço e por conta.

## Voz aberta

O `BuiltInVoiceProvider` (`packages/adapters/src/builtin-voice.ts`) usa o servidor de `infra/voice` (Kokoro-82M para falar, faster-whisper para transcrever), com o protocolo compatível com a OpenAI: `GET /v1/models`, `GET /v1/audio/voices`, `POST /v1/audio/speech` e `POST /v1/audio/transcriptions`. `VOICE_SERVER_URL` liga o serviço. O ditado do cliente (`apps/web/src/lib/dictation.ts`) prefere o servidor quando há um.

## Decisões do modo Auto

O `AutoReviewProvider` recebe um pedido de aprovação e devolve decisão e confiança. Há verificadores de tipos `llm`, `jev`, `laya` e `scripted`. O servidor do Laya (`infra/decide`) expõe `/v1/systemone`. Configure com `ALTHIUS_AUTO_REVIEW_PROVIDER=laya`, `ALTHIUS_LAYA_URL` e `ALTHIUS_LAYA_API_KEY`. Abaixo da confiança mínima (0,5), o pedido vai para a pessoa. Veja [`self-host-models.md`](../self-host-models.md).

## Conectores curados

O catálogo de aplicativos curado fica em `packages/core/src/connector-curation.ts`: cerca de cem conectores de um provedor gerenciado (Composio), organizados por categoria, e alguns plugins. Para acrescentar um, inclua a linha na lista; o teste confere a contagem. Aplicativos que entram com **chave de API** (como o Higgsfield) são conectores do catálogo, e não servidores MCP.
