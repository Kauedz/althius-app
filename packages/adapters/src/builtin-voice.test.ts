import { describe, expect, it, vi } from "vitest";
import { BUILT_IN_VOICE_PROVIDER_ID, BuiltInVoiceProvider } from "./builtin-voice.js";
import {
  createVoiceProvider,
  isVoiceProviderId,
  listVoiceCatalog,
  voiceCatalogEntry,
} from "./voice-factory.js";

const ctx = {
  operationId: "voice",
  traceId: "voice",
  spaceId: "w",
  userId: "u",
  signal: new AbortController().signal,
};

const server = "http://127.0.0.1:8890";

function provider(fetchMock: ReturnType<typeof vi.fn>) {
  return new BuiltInVoiceProvider(server, { fetch: fetchMock as unknown as typeof fetch });
}

describe("the Althius voice provider", () => {
  it("is offered, first, only where the deployment runs a voice server", () => {
    expect(listVoiceCatalog({}).some((entry) => entry.id === BUILT_IN_VOICE_PROVIDER_ID)).toBe(
      false,
    );
    const [first] = listVoiceCatalog({ builtInUrl: server });
    expect(first).toMatchObject({ id: "althius", keyless: true, transcribe: true });
    expect(voiceCatalogEntry("althius")?.keyless).toBe(true);
    expect(isVoiceProviderId("althius", { builtInUrl: server })).toBe(true);
    expect(isVoiceProviderId("althius")).toBe(false);
    expect(() => createVoiceProvider("althius")).toThrow();
    expect(createVoiceProvider("althius", { builtInUrl: server }).describe().id).toBe("althius");
  });

  it("speaks through the server at the operator's address, ignoring any key it is handed", async () => {
    const fetchMock = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } }),
    );
    const clip = await provider(fetchMock).synthesize(
      { apiKey: "althius", voiceId: "pf_dora", text: "Olá" },
      ctx,
    );
    expect(clip).toEqual({ bytes: expect.any(Uint8Array), mimeType: "audio/mpeg" });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`${server}/v1/audio/speech`);
    const init = fetchMock.mock.calls[0]?.[1] as unknown as RequestInit;
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ voice: "pf_dora", input: "Olá", model: "kokoro", lang_code: "p" });
    expect(init.headers).not.toHaveProperty("authorization");
  });

  it("lists the voices the server has and verifies the connection", async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
      String(url).endsWith("/models")
        ? new Response("{}", { status: 200 })
        : Response.json({
            voices: [
              { id: "pf_dora", name: "Dora" },
              {
                id: "pt_BR-faber-medium",
                name: "Faber",
                description: "Brazilian Portuguese, male",
              },
            ],
          }),
    );
    await expect(provider(fetchMock).verify("", ctx)).resolves.toEqual({ ok: true });
    const voices = await provider(fetchMock).listVoices("", ctx);
    expect(voices).toEqual([
      { id: "pf_dora", label: "Dora", description: "Brazilian Portuguese, female" },
      { id: "pt_BR-faber-medium", label: "Faber", description: "Brazilian Portuguese, male" },
    ]);
  });

  it("transcribes through the same server", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({ text: "Olá, tudo bem?" }),
    );
    await expect(
      provider(fetchMock).transcribe(
        { apiKey: "", audio: new Uint8Array([1]), mimeType: "audio/webm", language: "pt-BR" },
        ctx,
      ),
    ).resolves.toEqual({ text: "Olá, tudo bem?" });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`${server}/v1/audio/transcriptions`);
  });
});
