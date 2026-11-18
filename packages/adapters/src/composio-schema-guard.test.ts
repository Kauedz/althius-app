import type { AdapterContext } from "@althius/adapter-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ComposioConnector } from "./composio-connector.js";
import { FakeComposioClient } from "./composio-fake.js";
import {
  createComposioSchemaGuard,
  validateArgsAgainstJsonSchema,
} from "./composio-schema-guard.js";

function makeContext(): AdapterContext {
  return {
    operationId: "op-schema-test",
    traceId: "trace-schema-test",
    spaceId: "space-1",
    userId: "user-1",
    signal: AbortSignal.timeout(5_000),
    connectedConnections: [
      {
        id: "conn-ig",
        connectorId: "composio",
        externalId: "instagram",
        displayName: "Instagram",
      },
    ],
    connectedProviders: ["instagram"],
  };
}

describe("validateArgsAgainstJsonSchema", () => {
  const schema = {
    type: "object",
    properties: {
      ig_user_id: { type: "string" },
      caption: { type: "string" },
      limit: { type: "integer" },
      mode: { type: "string", enum: ["a", "b"] },
      children: { type: "array", items: { type: "string" } },
    },
    required: ["ig_user_id"],
  };

  it("accepts matching arguments", () => {
    expect(
      validateArgsAgainstJsonSchema(
        { ig_user_id: "ig_1", caption: "Oi", limit: 10, mode: "a", children: ["c1", "c2"] },
        schema,
      ),
    ).toEqual({ valid: true });
  });

  it("reports missing required fields, wrong types, invalid enums, and unknown fields", () => {
    const res = validateArgsAgainstJsonSchema(
      { caption: 123, limit: 1.5, mode: "c", children: ["ok", 99], drifted_field: "x" },
      schema,
    );
    expect(res.valid).toBe(false);
    if (!res.valid) {
      expect(res.divergentFields).toEqual(
        expect.arrayContaining([
          { field: "ig_user_id", reason: "missing_required" },
          { field: "caption", reason: "wrong_type:expected_string" },
          { field: "limit", reason: "wrong_type:expected_integer" },
          { field: "mode", reason: "invalid_enum_value" },
          { field: "children[1]", reason: "wrong_type:expected_string" },
          { field: "drifted_field", reason: "unknown_field" },
        ]),
      );
    }
  });
});

describe("createComposioSchemaGuard", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("caches fetched schemas for 24h and refreshes after expiry", async () => {
    const fake = new FakeComposioClient();
    fake.connect("user-1", "instagram");
    const composio = new ComposioConnector({ client: fake });
    let currentTime = 1_000;
    const guard = createComposioSchemaGuard({
      ttlMs: 24 * 60 * 60 * 1000,
      now: () => currentTime,
    });
    const ctx = makeContext();

    const first = await guard.validate({
      composio,
      context: ctx,
      toolSlug: "INSTAGRAM_CREATE_MEDIA_CONTAINER",
      args: { ig_user_id: "ig_1", image_url: "https://example.test/a.jpg" },
    });
    expect(first).toEqual({ ok: true });
    expect(fake.executions.filter((e) => e.tool === "COMPOSIO_GET_TOOL_SCHEMAS")).toHaveLength(1);

    currentTime += 60 * 60 * 1000;
    const second = await guard.validate({
      composio,
      context: ctx,
      toolSlug: "INSTAGRAM_CREATE_MEDIA_CONTAINER",
      args: { ig_user_id: "ig_1", caption: "cached" },
    });
    expect(second).toEqual({ ok: true });
    expect(fake.executions.filter((e) => e.tool === "COMPOSIO_GET_TOOL_SCHEMAS")).toHaveLength(1);

    currentTime += 24 * 60 * 60 * 1000;
    await guard.validate({
      composio,
      context: ctx,
      toolSlug: "INSTAGRAM_CREATE_MEDIA_CONTAINER",
      args: { ig_user_id: "ig_1" },
    });
    expect(fake.executions.filter((e) => e.tool === "COMPOSIO_GET_TOOL_SCHEMAS")).toHaveLength(2);
  });

  it("aborts and returns schema_mismatch when the provider schema drifts", async () => {
    const fake = new FakeComposioClient();
    fake.connect("user-1", "instagram");
    fake.seedToolSchema("INSTAGRAM_CREATE_POST", {
      type: "object",
      properties: {
        account_id: { type: "string" },
      },
      required: ["account_id"],
    });
    const composio = new ComposioConnector({ client: fake });
    const guard = createComposioSchemaGuard();

    const check = await guard.validate({
      composio,
      context: makeContext(),
      toolSlug: "INSTAGRAM_CREATE_POST",
      args: { ig_user_id: "ig_1" },
    });

    expect(check.ok).toBe(false);
    if (!check.ok) {
      expect(check.error).toBe("schema_mismatch");
      expect(check.divergentFields).toEqual(
        expect.arrayContaining([
          { field: "account_id", reason: "missing_required" },
          { field: "ig_user_id", reason: "unknown_field" },
        ]),
      );
    }
    expect(fake.executions.filter((e) => e.tool === "INSTAGRAM_CREATE_POST")).toHaveLength(0);
  });

  it("fails closed when schema fetch errors", async () => {
    const fake = new FakeComposioClient();
    fake.connect("user-1", "instagram");
    fake.seedToolError("COMPOSIO_GET_TOOL_SCHEMAS", "upstream error");
    const composio = new ComposioConnector({ client: fake });
    const guard = createComposioSchemaGuard();

    const check = await guard.validate({
      composio,
      context: makeContext(),
      toolSlug: "INSTAGRAM_CREATE_POST",
      args: { ig_user_id: "ig_1" },
    });

    expect(check.ok).toBe(false);
    if (!check.ok) {
      expect(check.error).toBe("schema_unavailable");
    }
  });
});
