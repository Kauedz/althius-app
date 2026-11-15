import { describe, expect, it } from "vitest";
import { voiceDescriptionLabel } from "./voice-description";

describe("voiceDescriptionLabel", () => {
  it("words a Kokoro voice's language and gender", () => {
    expect(voiceDescriptionLabel("Brazilian Portuguese, female")).toBe(
      "Brazilian Portuguese, female",
    );
    expect(voiceDescriptionLabel("American English, male")).toBe("American English, male");
  });

  it("leaves any other description as the server wrote it", () => {
    expect(voiceDescriptionLabel("Warm and calm")).toBe("Warm and calm");
    expect(voiceDescriptionLabel("Brazilian Portuguese, female, young")).toBe(
      "Brazilian Portuguese, female, young",
    );
  });
});
