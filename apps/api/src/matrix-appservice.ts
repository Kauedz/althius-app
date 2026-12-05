import type {
  ConnectorInbound,
  MatrixLineInbound,
  MatrixPortalInbound,
  MatrixReplyDb,
} from "@althius/adapters";
import { handleMatrixTransaction } from "@althius/adapters";
import type { Hono } from "hono";
import { readBoundedBody } from "./http-body.js";

/** Where the Matrix server pushes events, as the appservice API says (the second path is the one older servers use). */
export const MATRIX_TRANSACTION_PATHS = [
  "/_matrix/app/v1/transactions/:txnId",
  "/transactions/:txnId",
] as const;

/** A batch is a few dozen events; a larger body is not the homeserver's. */
export const MATRIX_TRANSACTION_MAX_BODY_BYTES = 4 * 1024 * 1024;

/**
 * The single place the homeserver calls with the events of the rooms Althius users are in. The token it presents is
 * checked before the body is read. Needs a system-side database context: events carry no space.
 */
export function mountMatrixAppservice(
  app: Hono,
  deps: {
    hsToken: string;
    ownPrefix: string;
    db: MatrixReplyDb;
    line?: MatrixLineInbound;
    connectors?: ConnectorInbound;
    portals?: MatrixPortalInbound;
  },
): void {
  for (const path of MATRIX_TRANSACTION_PATHS) {
    app.put(path, async (c) => {
      const raw = await readBoundedBody(c.req.raw, MATRIX_TRANSACTION_MAX_BODY_BYTES);
      if (raw === null) return c.json({ errcode: "M_TOO_LARGE", error: "Payload too large" }, 413);
      let body: unknown = null;
      try {
        body = JSON.parse(raw);
      } catch {
        // Handled below as a request without events, after the token is checked.
      }
      const result = await handleMatrixTransaction({
        authorization: c.req.header("authorization") ?? null,
        hsToken: deps.hsToken,
        ownPrefix: deps.ownPrefix,
        body,
        db: deps.db,
        line: deps.line,
        connectors: deps.connectors,
        portals: deps.portals,
      });
      return c.json(result.body, result.status);
    });
  }
}
