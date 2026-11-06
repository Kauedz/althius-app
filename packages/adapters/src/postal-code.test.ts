import { describe, expect, it, vi } from "vitest";
import { BrasilApiPostalCode, FallbackPostalCode, ViaCepPostalCode } from "./postal-code.js";

const answer = (status: number, body: unknown = {}) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("BrasilApiPostalCode", () => {
  it("reads the address and the point of a CEP", async () => {
    const provider = new BrasilApiPostalCode(
      answer(200, {
        cep: "01310100",
        state: "SP",
        city: "São Paulo",
        neighborhood: "Bela Vista",
        street: "Avenida Paulista",
        location: { coordinates: { latitude: "-23.56", longitude: "-46.65" } },
      }),
    );
    expect(await provider.lookup("01310100")).toEqual({
      street: "Avenida Paulista",
      district: "Bela Vista",
      city: "São Paulo",
      state: "SP",
      latitude: -23.56,
      longitude: -46.65,
      postalCode: "01310100",
      country: "BR",
      source: "postal_code",
    });
  });

  it("gives the address without a point when the service has none", async () => {
    const provider = new BrasilApiPostalCode(
      answer(200, { state: "PE", city: "Recife", location: { coordinates: {} } }),
    );
    const found = await provider.lookup("50000000");
    expect(found).toMatchObject({ city: "Recife", state: "PE" });
    expect(found).not.toHaveProperty("latitude");
  });

  it("is null for a CEP it does not know and throws with the status when it is down", async () => {
    expect(await new BrasilApiPostalCode(answer(404)).lookup("00000000")).toBeNull();
    await expect(new BrasilApiPostalCode(answer(503)).lookup("01310100")).rejects.toMatchObject({
      status: 503,
    });
  });
});

describe("ViaCepPostalCode", () => {
  it("reads the address and says nothing of a point", async () => {
    const provider = new ViaCepPostalCode(
      answer(200, { logradouro: "Rua A", bairro: "Centro", localidade: "Recife", uf: "PE" }),
    );
    expect(await provider.lookup("50000000")).toEqual({
      street: "Rua A",
      district: "Centro",
      city: "Recife",
      state: "PE",
      postalCode: "50000000",
      country: "BR",
      source: "postal_code",
    });
  });

  it("is null when the service flags an error for the CEP", async () => {
    expect(await new ViaCepPostalCode(answer(200, { erro: true })).lookup("00000000")).toBeNull();
  });
});

describe("FallbackPostalCode", () => {
  it("asks the second service only when the first is down", async () => {
    const down = new BrasilApiPostalCode(answer(503));
    const up = new ViaCepPostalCode(answer(200, { localidade: "Recife", uf: "PE" }));
    expect(await new FallbackPostalCode(down, up).lookup("50000000")).toMatchObject({
      city: "Recife",
    });
  });

  it("does not ask again when the first simply does not know the CEP", async () => {
    const second = vi.fn(async () => ({ city: "x" }));
    const first = new BrasilApiPostalCode(answer(404));
    expect(await new FallbackPostalCode(first, { lookup: second }).lookup("00000000")).toBeNull();
    expect(second).not.toHaveBeenCalled();
  });
});
