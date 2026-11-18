# Glossário de Domínio — Althius (Assistente & Marketing Enxuto)

Termos canônicos usados nas especificações, modelos de dados, contratos oRPC, ferramentas do assistente e interface.

## Entidades Existentes (Core B2B)
- **Conta (`TargetAccount`)**: Empresa-alvo (B2B) prospectada ou acompanhada em um espaço (`Space`). Não existem leads de pessoa física como entidades independentes; todo contato e sinal pertence a uma empresa.
- **Contato (`TargetContact`)**: Pessoa vinculada a uma `TargetAccount`, com canais/identificadores em `TargetContactHandle` (`phone`, `email`, `linkedin`, `instagram`).
- **Sinal (`TargetAccountSignal`)**: Evidência objetiva de momento ou intenção ligada a uma `TargetAccount` (ex.: vagas, notícias, anúncios, ou `engajou-instagram`).
- **Pendência (`ScratchpadItem`)**: Item de trabalho aberto em um bot (`open`, `parked`, `done`), com prazo (`dueAt`), prioridade (`low`, `normal`, `high`) e conta opcional (`accountId`). Distinto da tabela técnica `Task`, que representa o pedido de entrada de uma `Run`.

## Entidades de Marketing Enxuto & Aprovação
- **Canal (`MarketingChannel`)**: Perfil ou página conectada via Composio para publicação orgânica (`instagram`, `linkedin_person`, `linkedin_org`), com `connectionId`, `externalId`, fuso horário (`timezone`) e limite diário (`dailyLimit`).
- **Post (`ContentPost` / `ContentAsset`)**: Item do calendário editorial para publicação em um `MarketingChannel` (`post` ou `carousel`). Estados: `idea`, `draft`, `proposed`, `approved`, `publishing`, `published`, `uncertain`, `failed`, `rejected`, `missed`. Só entra na fila determinística de publicação após aprovação humana e verificação de `approvedHash`.
- **Campanha (`AdAccount`, `AdCampaign`, `AdMetricDaily`, `AdSyncRun`)**: Dados somente-leitura de mídia paga sincronizados periodicamente do Meta Ads, Google Ads ou LinkedIn Ads por conta de anúncio (`AdAccount`). Métricas diárias são agregadas por campanha e moeda (`spendMicros`, `impressions`, `clicks`, `leads`), sem dados pessoais (PII) e sem soma entre moedas distintas.
- **Engajamento (`InstagramEngagement` / `InstagramProfileCache`)**: Interação pública (comentário, ou curtida quando habilitado) em um post **próprio** do espaço no Instagram. Só gera `TargetAccountSignal` (`engajou-instagram`) e `TargetContact` (sem e-mail/telefone) quando a resolução para empresa atinge confiança `high`. Empresas não cadastradas ficam em `company_unmatched` (retenção máxima de 30 dias); perfis pessoais são descartados (`discarded`).
- **Aprovação (`ChatApproval | SequenceProposal | PostProposal`)**: União tipada da fila unificada de Aprovações (`/app/aprovacoes`), cobrindo cards de confirmação em chat, sequências propostas e posts propostos (`ContentPost` em estado `proposed`).
