import { describe, expect, it } from "vitest";
import { createCallSpeechStream } from "./call-speech-stream.js";

describe("createCallSpeechStream", () => {
  it("emits complete sentences as deltas arrive without repeating them on finish", () => {
    const stream = createCallSpeechStream();

    expect(stream.pushDelta("run-1", "Olá, tudo")).toEqual([]);
    expect(stream.pushDelta("run-1", "Olá, tudo bem?")).toEqual(["Olá, tudo bem?"]);
    expect(stream.hasEmitted("run-1")).toBe(true);

    expect(stream.pushDelta("run-1", "Olá, tudo bem? A prospecção")).toEqual([]);
    expect(stream.pushDelta("run-1", "Olá, tudo bem? A prospecção está em dia. Vamos")).toEqual([
      "A prospecção está em dia.",
    ]);

    expect(
      stream.finish("run-1", "Olá, tudo bem? A prospecção está em dia. Vamos fechar hoje"),
    ).toEqual(["Vamos fechar hoje"]);
    expect(stream.hasEmitted("run-1")).toBe(false);
  });

  it("emits nothing extra on finish when every sentence was already streamed", () => {
    const stream = createCallSpeechStream();

    expect(stream.pushDelta("run-1", "Primeira frase pronta. Segunda frase também.")).toEqual([
      "Primeira frase pronta.",
      "Segunda frase também.",
    ]);
    expect(stream.finish("run-1", "Primeira frase pronta. Segunda frase também.")).toEqual([]);
  });

  it("waits on incomplete punctuation, decimals, ellipses, abbreviations, and open code fences", () => {
    const stream = createCallSpeechStream();

    expect(stream.pushDelta("run-1", "Hey,")).toEqual([]);
    expect(stream.pushDelta("run-1", "Booked")).toEqual([]);
    expect(stream.pushDelta("run-1", "Falei com o Dr.")).toEqual([]);
    expect(stream.pushDelta("run-1", "O valor é 3.")).toEqual([]);
    expect(stream.pushDelta("run-1", "Aguarde...")).toEqual([]);
    expect(stream.pushDelta("run-1", "```ts\nconst x = 1.")).toEqual([]);

    expect(stream.finish("run-1", "Falei com o Dr. Silva.")).toEqual(["Falei com o Dr. Silva."]);
  });

  it("resets cleanly on interruption so a new run starts fresh", () => {
    const stream = createCallSpeechStream();

    expect(stream.pushDelta("run-1", "Primeira frase completa.")).toEqual([
      "Primeira frase completa.",
    ]);
    stream.reset("run-1");
    expect(stream.hasEmitted("run-1")).toBe(false);
    expect(stream.finish("run-2", "Nova resposta completa.")).toEqual(["Nova resposta completa."]);
  });
});
