import { describe, expect, it } from "vitest";
import { matrixChannels, matrixConfigFromEnv } from "./settings.js";

describe("matrixConfigFromEnv", () => {
  it("stays off without the server or the token", () => {
    expect(matrixConfigFromEnv({})).toBeUndefined();
    expect(matrixConfigFromEnv({ MATRIX_HOMESERVER_URL: "http://hs" })).toBeUndefined();
    expect(matrixConfigFromEnv({ MATRIX_AS_TOKEN: "t" })).toBeUndefined();
  });

  it("reads the server and only the bridges that have both an address and a secret", () => {
    const config = matrixConfigFromEnv({
      MATRIX_HOMESERVER_URL: "http://hs:8008",
      MATRIX_AS_TOKEN: "as",
      MATRIX_HS_TOKEN: "hs",
      MATRIX_BRIDGE_WHATSAPP_URL: "http://wa:29318",
      MATRIX_BRIDGE_WHATSAPP_SECRET: "s1",
      MATRIX_BRIDGE_LINKEDIN_URL: "http://li:29319",
    });
    expect(config).toEqual({
      homeserverUrl: "http://hs:8008",
      serverName: "althius.local",
      asToken: "as",
      hsToken: "hs",
      bridges: { whatsapp: { url: "http://wa:29318", secret: "s1" } },
    });
    expect(config && matrixChannels(config)).toEqual(["whatsapp"]);
  });
});
