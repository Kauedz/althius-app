// Adaptador fino entre o Althius e o motor de workflows clonado do OpenBot (pacote @althius/openbot-workflow-engine).
import type { WorkflowsDependencies, WorkflowsHandle } from "@althius/openbot-workflow-engine";

export type OpenBotEngineDependencies = WorkflowsDependencies;
export type OpenBotEngineHandle = WorkflowsHandle;
