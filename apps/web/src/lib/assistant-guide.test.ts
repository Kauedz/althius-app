import { describe, expect, it } from "vitest";
import { assistantOfClient, isPublicAddress } from "./assistant-guide";

describe("isPublicAddress", () => {
  it.each([
    "https://app.example/api/mcp",
    "https://app.example:8443/api/mcp",
    "https://203.0.113.9/api/mcp",
  ])("accepts %s", (address) => expect(isPublicAddress(address)).toBe(true));

  it.each([
    "http://app.example/api/mcp",
    "http://127.0.0.1:3100/api/mcp",
    "https://localhost/api/mcp",
    "https://127.0.0.1/api/mcp",
    "https://10.0.0.5/api/mcp",
    "https://172.20.1.1/api/mcp",
    "https://192.168.0.10/api/mcp",
    "https://169.254.1.1/api/mcp",
    "https://[::1]/api/mcp",
    "https://my-pc.local/api/mcp",
    "https://api.localhost/api/mcp",
    "not an address",
    "",
  ])("refuses %s", (address) => expect(isPublicAddress(address)).toBe(false));

  it("accepts a public address in the 172 range outside the private block", () => {
    expect(isPublicAddress("https://172.32.0.1/api/mcp")).toBe(true);
  });
});

describe("assistantOfClient", () => {
  it("reads the assistant from the name it registered with", () => {
    expect(assistantOfClient("Claude")).toBe("claude");
    expect(assistantOfClient("claude-code")).toBe("claude");
    expect(assistantOfClient("ChatGPT")).toBe("chatgpt");
    expect(assistantOfClient("Grok")).toBe("grok");
    expect(assistantOfClient("Grok Bot")).toBe("grokbot");
    expect(assistantOfClient("grok-bot")).toBe("grokbot");
    expect(assistantOfClient("Something else")).toBeNull();
  });
});
