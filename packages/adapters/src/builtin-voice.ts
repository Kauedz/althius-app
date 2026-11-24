import type {
  AdapterContext,
  AdapterDescriptor,
  SpeechClip,
  VoiceCapabilities,
  VoiceInfo,
  VoiceProvider,
  VoiceSynthesizeRequest,
  VoiceTranscribeRequest,
  VoiceVerifyResult,
} from "@althius/adapter-kit";
import { normalizeOpenAiCompatibleBaseUrl } from "./openai-compatible-url.js";
import { OpenAiCompatibleVoiceProvider } from "./openai-compatible-voice.js";

export const BUILT_IN_VOICE_PROVIDER_ID = "althius";

export const BUILT_IN_VOICE_CATALOG_ENTRY = {
  id: BUILT_IN_VOICE_PROVIDER_ID,
  name: "Althius",
  description: "Open voices in Portuguese and dictation, with no key and no per-use cost.",
  transcribe: true,
  keyless: true,
} as const;

/**
 * The deployment's own voice server (`infra/voice`), reached at the address the operator set. It speaks the same
 * protocol as a self-hosted speech server, but the person has nothing to enter: no address and no key. The address
 * is the operator's, never a person's, so it may be a private one.
 */
export class BuiltInVoiceProvider implements VoiceProvider {
  private readonly inner: OpenAiCompatibleVoiceProvider;
  private readonly secret: string;

  constructor(
    serverUrl: string,
    options: { fetch?: typeof globalThis.fetch; transcribeDeadlineMs?: number } = {},
  ) {
    this.inner = new OpenAiCompatibleVoiceProvider({
      fetch: options.fetch,
      allowPrivateEndpoint: true,
      transcribeDeadlineMs: options.transcribeDeadlineMs,
    });
    this.secret = JSON.stringify({
      kind: "openai_compatible",
      baseUrl: normalizeOpenAiCompatibleBaseUrl(serverUrl),
      ttsModel: "kokoro",
      sttModel: "whisper-small",
    });
  }

  describe(): AdapterDescriptor<VoiceCapabilities> {
    return {
      id: BUILT_IN_VOICE_PROVIDER_ID,
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: { catalog: true, synthesize: true, transcribe: true },
    };
  }

  verify(_apiKey: string, context: AdapterContext): Promise<VoiceVerifyResult> {
    return this.inner.verify(this.secret, context);
  }

  listVoices(_apiKey: string, context: AdapterContext): Promise<VoiceInfo[]> {
    return this.inner.listVoices(this.secret, context);
  }

  synthesize(request: VoiceSynthesizeRequest, context: AdapterContext): Promise<SpeechClip> {
    return this.inner.synthesize({ ...request, apiKey: this.secret }, context);
  }

  transcribe(request: VoiceTranscribeRequest, context: AdapterContext): Promise<{ text: string }> {
    return this.inner.transcribe({ ...request, apiKey: this.secret }, context);
  }
}
