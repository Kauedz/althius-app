// Barrel `@openbot/contracts/ipc` do OpenBot: no Althius reexporta só os arquivos de contrato de workflow copiados do
// OpenBot, com os mesmos nomes, para que os imports do motor clonado (`@openbot/contracts/ipc`) não mudem.
export * from "./agent-providers";
export * from "./attachment-files";
export * from "./credits";
export * from "./input-limits";
export * from "./ipc-agent-events";
export * from "./ipc-agent-identity";
export * from "./ipc-app-auth";
export * from "./ipc-bounded-values";
export * from "./ipc-events";
export * from "./ipc-routines";
export * from "./ipc-workflow-answer-paths";
export * from "./ipc-workflow-answers";
export * from "./ipc-workflow-discord";
export * from "./ipc-workflow-format";
export * from "./ipc-workflow-github";
export * from "./ipc-workflow-nodes";
export * from "./ipc-workflow-slack";
export * from "./ipc-workflow-telegram";
export * from "./ipc-workflow-trigger-fields";
export * from "./ipc-workflows";
export * from "./runtime-values";
