import { randomUUID } from "node:crypto";
import type { AdapterContext, ConnectorProvider } from "@althius/adapter-kit";
import { getLogger } from "@althius/logging";

export type SchemaDivergence = {
  field: string;
  reason: string;
};

export type SchemaValidationResult =
  | { valid: true }
  | { valid: false; divergentFields: SchemaDivergence[] };

export type ComposioSchemaCheckResult =
  | { ok: true }
  | {
      ok: false;
      error: "schema_mismatch" | "schema_unavailable";
      message: string;
      divergentFields: SchemaDivergence[];
    };

export interface ComposioSchemaGuard {
  validate(input: {
    composio: Pick<ConnectorProvider, "execute">;
    context: AdapterContext;
    toolSlug: string;
    args: Record<string, unknown>;
  }): Promise<ComposioSchemaCheckResult>;
  invalidate(toolSlug?: string): void;
  readonly size: number;
}

const DEFAULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function matchesJsonType(value: unknown, expected: string): boolean {
  if (expected === "string") return typeof value === "string";
  if (expected === "number") return typeof value === "number" && Number.isFinite(value);
  if (expected === "integer") return typeof value === "number" && Number.isInteger(value);
  if (expected === "boolean") return typeof value === "boolean";
  if (expected === "array") return Array.isArray(value);
  if (expected === "object") return isRecord(value);
  if (expected === "null") return value === null;
  return true;
}

function allowedTypesOf(propSchema: Record<string, unknown>): string[] {
  if (typeof propSchema.type === "string") return [propSchema.type];
  if (Array.isArray(propSchema.type)) {
    return propSchema.type.filter((item): item is string => typeof item === "string");
  }
  return [];
}

function validateValueAgainstProperty(
  field: string,
  value: unknown,
  propSchema: Record<string, unknown>,
  divergentFields: SchemaDivergence[],
): void {
  const types = allowedTypesOf(propSchema);
  if (types.length > 0 && !types.some((expected) => matchesJsonType(value, expected))) {
    divergentFields.push({ field, reason: `wrong_type:expected_${types.join("|")}` });
    return;
  }
  if (Array.isArray(propSchema.enum) && !propSchema.enum.includes(value)) {
    divergentFields.push({ field, reason: "invalid_enum_value" });
    return;
  }
  if (Array.isArray(value) && isRecord(propSchema.items)) {
    const itemTypes = allowedTypesOf(propSchema.items);
    if (itemTypes.length > 0) {
      for (const [index, entry] of value.entries()) {
        if (!itemTypes.some((expected) => matchesJsonType(entry, expected))) {
          divergentFields.push({
            field: `${field}[${index}]`,
            reason: `wrong_type:expected_${itemTypes.join("|")}`,
          });
        }
      }
    }
  }
}

/**
 * Validates outgoing arguments against a JSON Schema returned by a third-party provider
 * so schema drift blocks execution loudly instead of silently failing or corrupting data.
 */
export function validateArgsAgainstJsonSchema(
  args: Record<string, unknown>,
  schema: Record<string, unknown>,
): SchemaValidationResult {
  const divergentFields: SchemaDivergence[] = [];
  const required = Array.isArray(schema.required)
    ? schema.required.filter((entry): entry is string => typeof entry === "string")
    : [];
  const properties = isRecord(schema.properties) ? schema.properties : undefined;

  for (const field of required) {
    const val = args[field];
    if (val === undefined || val === null) {
      divergentFields.push({ field, reason: "missing_required" });
    }
  }

  const rejectUnknown =
    schema.additionalProperties === false ||
    (properties !== undefined &&
      Object.keys(properties).length > 0 &&
      schema.additionalProperties !== true);

  for (const [key, val] of Object.entries(args)) {
    if (val === undefined) continue;
    const prop = properties ? properties[key] : undefined;
    if (!prop) {
      if (rejectUnknown) {
        divergentFields.push({ field: key, reason: "unknown_field" });
      }
      continue;
    }
    if (isRecord(prop)) {
      validateValueAgainstProperty(key, val, prop, divergentFields);
    }
  }

  return divergentFields.length === 0 ? { valid: true } : { valid: false, divergentFields };
}

function unwrapSchemaPayload(raw: unknown): unknown {
  let current = raw;
  for (let depth = 0; depth < 4; depth += 1) {
    if (typeof current === "string") {
      try {
        current = JSON.parse(current);
      } catch {
        return current;
      }
      continue;
    }
    if (isRecord(current) && "data" in current && !("properties" in current)) {
      current = current.data;
      continue;
    }
    if (isRecord(current) && isRecord(current.response_data)) {
      current = current.response_data;
      continue;
    }
    break;
  }
  return current;
}

function extractEntrySchema(entry: unknown): Record<string, unknown> | null {
  if (!isRecord(entry)) return null;
  for (const key of [
    "input_parameters",
    "inputParameters",
    "parameters",
    "inputSchema",
    "schema",
  ]) {
    const candidate = entry[key];
    if (isRecord(candidate)) return candidate;
  }
  if ("properties" in entry || "required" in entry || entry.type === "object") {
    return entry;
  }
  return null;
}

/** Extracts a tool's input JSON Schema from any shape emitted by `COMPOSIO_GET_TOOL_SCHEMAS`. */
export function extractToolSchemaFromResponse(
  raw: unknown,
  toolSlug: string,
): Record<string, unknown> | null {
  const data = unwrapSchemaPayload(raw);
  if (!isRecord(data)) return null;

  const direct = extractEntrySchema(data[toolSlug]);
  if (direct) return direct;

  if (isRecord(data.schemas)) {
    const fromSchemas = extractEntrySchema(data.schemas[toolSlug]);
    if (fromSchemas) return fromSchemas;
  }

  for (const listKey of ["tools", "results", "items"]) {
    const list = data[listKey];
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!isRecord(item)) continue;
      const slug = item.slug ?? item.tool_slug ?? item.name;
      if (slug === toolSlug) {
        const extracted = extractEntrySchema(item);
        if (extracted) return extracted;
      }
    }
  }

  return extractEntrySchema(data);
}

/**
 * Caches Composio action input schemas for 24 hours and blocks calls when generated
 * arguments diverge from the provider's schema.
 */
export function createComposioSchemaGuard(options?: {
  ttlMs?: number;
  now?: () => number;
}): ComposioSchemaGuard {
  const ttlMs = options?.ttlMs ?? DEFAULT_CACHE_TTL_MS;
  const now = options?.now ?? (() => Date.now());
  const cache = new Map<string, { schema: Record<string, unknown>; fetchedAt: number }>();

  async function fetchSchema(
    composio: Pick<ConnectorProvider, "execute">,
    context: AdapterContext,
    toolSlug: string,
  ): Promise<Record<string, unknown> | null> {
    const cached = cache.get(toolSlug);
    if (cached && now() - cached.fetchedAt < ttlMs) {
      return cached.schema;
    }

    for await (const event of composio.execute(
      {
        tool: "COMPOSIO_GET_TOOL_SCHEMAS",
        args: { tool_slugs: [toolSlug] },
        executionId: randomUUID(),
      },
      context,
    )) {
      if (event.type === "error") {
        getLogger().warn("composio.input_schema_unavailable", {
          "composio.tool": toolSlug,
          error: event.message,
        });
        return null;
      }
      if (event.type === "result") {
        const schema = extractToolSchemaFromResponse(event.data, toolSlug);
        if (schema) {
          cache.set(toolSlug, { schema, fetchedAt: now() });
        }
        return schema;
      }
    }
    return null;
  }

  return {
    get size() {
      return cache.size;
    },
    invalidate(toolSlug?: string) {
      if (toolSlug) cache.delete(toolSlug);
      else cache.clear();
    },
    async validate({ composio, context, toolSlug, args }) {
      let schema: Record<string, unknown> | null = null;
      try {
        schema = await fetchSchema(composio, context, toolSlug);
      } catch (error) {
        getLogger().warn("composio.input_schema_unavailable", {
          "composio.tool": toolSlug,
          error: error instanceof Error ? error.message : String(error),
        });
      }

      if (!schema) {
        return {
          ok: false,
          error: "schema_unavailable",
          message: `Input schema unavailable for Composio tool ${toolSlug}.`,
          divergentFields: [],
        };
      }

      const validation = validateArgsAgainstJsonSchema(args, schema);
      if (!validation.valid) {
        getLogger().warn("composio.input_schema_mismatch", {
          "composio.tool": toolSlug,
          "composio.divergent_fields": validation.divergentFields.map(
            (item) => `${item.field}:${item.reason}`,
          ),
        });
        return {
          ok: false,
          error: "schema_mismatch",
          message: `Input schema mismatch for ${toolSlug}: ${validation.divergentFields
            .map((item) => `${item.field} (${item.reason})`)
            .join(", ")}.`,
          divergentFields: validation.divergentFields,
        };
      }

      return { ok: true };
    },
  };
}
