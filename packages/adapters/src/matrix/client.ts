// Talks to the Matrix server and its bridges (mautrix) on behalf of Althius users. Althius is an appservice of the
// homeserver, so it acts as `@althius_<id>:<server>` with its own token: no password or access token is kept per
// person. A login to WhatsApp or LinkedIn goes through the bridge's provisioning API, and messages through the
// client API.

export const MATRIX_NETWORKS = ["whatsapp", "linkedin", "instagram"] as const;
export type MatrixNetwork = (typeof MATRIX_NETWORKS)[number];

export interface MatrixConfig {
  /** Where the homeserver listens, for example http://127.0.0.1:8008. */
  homeserverUrl: string;
  /** The homeserver's name, the part after the colon in a user id. */
  serverName: string;
  /** The token Althius presents to the homeserver as an appservice. */
  asToken: string;
  /** The token the homeserver presents to Althius when it pushes events; without it replies are not received. */
  hsToken?: string;
  /** The bridges Althius can log people into; a network without one is unavailable. */
  bridges: Partial<Record<MatrixNetwork, { url: string; secret: string }>>;
}

/** A field the person fills in during a login; a secret one (a password, a code) is never shown or kept. */
export interface LoginField {
  id: string;
  label: string;
  secret: boolean;
}

/** The way each network logs a person in: scan a code, or answer the questions of the bridge. */
export const LOGIN_FLOW: Record<MatrixNetwork, string> = {
  whatsapp: "qr",
  linkedin: "password",
  instagram: "password",
};

/** A step of a bridge login: a QR to show, fields to fill in, the end of it, or something not handled here. */
export type LoginStep =
  | { kind: "qr"; loginId: string; stepId: string; data: string }
  /** A pairing code to type on the phone (mautrix WhatsApp "phone" flow). */
  | { kind: "code"; loginId: string; stepId: string; data: string }
  | { kind: "input"; loginId: string; stepId: string; fields: LoginField[] }
  | { kind: "complete"; loginId: string }
  | { kind: "unsupported"; loginId: string; type: string };

/** The request was refused for good (HTTP 4xx); `status` is the HTTP code and `code` Matrix's errcode when it sent one. */
/** A file address on the homeserver: mxc://<server>/<media id>. */
const MXC_URL = /^mxc:\/\/([^/]+)\/([A-Za-z0-9_-]+)$/;
const MEDIA_TIMEOUT_MS = 30_000;

export class MatrixRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
  ) {
    super(message);
    this.name = "MatrixRequestError";
  }
}

export interface MatrixClient {
  /** The Matrix id of an Althius user. */
  userMxid(userId: string): string;
  /** Makes sure the user exists on the homeserver; an existing one is fine. */
  ensureUser(userId: string): Promise<void>;
  startLogin(userId: string, network: MatrixNetwork, flow: string): Promise<LoginStep>;
  /** Waits for the next step of a login: the QR refreshed, or the end. Null when nothing changed in the time given. */
  waitLogin(
    userId: string,
    network: MatrixNetwork,
    loginId: string,
    stepId: string,
    waitMs: number,
  ): Promise<LoginStep | null>;
  /** Answers the fields of an input step; the next step comes back. The values are passed on and never kept. */
  submitLogin(
    userId: string,
    network: MatrixNetwork,
    loginId: string,
    stepId: string,
    values: Record<string, string>,
  ): Promise<LoginStep>;
  cancelLogin(userId: string, network: MatrixNetwork, loginId: string): Promise<void>;
  /** The ids of the accounts the user has logged in to this network. */
  logins(userId: string, network: MatrixNetwork): Promise<string[]>;
  logout(userId: string, network: MatrixNetwork, loginId: string): Promise<void>;
  /** Opens (or finds) the chat with someone on the network and returns its room. */
  startChat(
    userId: string,
    network: MatrixNetwork,
    loginId: string,
    identifier: string,
  ): Promise<{ roomId: string; personMxid?: string }>;
  /**
   * Whether someone can be reached on the network, asked of the bridge without opening a chat: false when the bridge
   * says the identifier is not there (for WhatsApp, a number without an account).
   */
  resolveIdentifier(
    userId: string,
    network: MatrixNetwork,
    loginId: string,
    identifier: string,
  ): Promise<boolean>;
  joinRoom(userId: string, roomId: string): Promise<void>;
  /** The rooms the user has joined. */
  joinedRooms(userId: string): Promise<string[]>;
  /** Who is in a room the user joined. */
  joinedMembers(userId: string, roomId: string): Promise<string[]>;
  roomState(userId: string, roomId: string): Promise<unknown[]>;
  /** The one-to-one chats a bridge invited the user to and the user has not joined yet. */
  pendingDirectInvites(userId: string): Promise<Array<{ roomId: string; inviter: string }>>;
  /**
   * Who someone is on the network, asked of the bridge without opening a chat: their Matrix user and the phones the
   * bridge knows for them. Null when the bridge does not know them.
   */
  identify(
    userId: string,
    network: MatrixNetwork,
    loginId: string,
    identifier: string,
  ): Promise<{ mxid: string | null; phones: string[] } | null>;
  sendText(userId: string, roomId: string, text: string, txnId: string): Promise<void>;
  /** Uploads raw media bytes as the appservice user and returns the homeserver `mxc://` URI. */
  uploadMedia?(
    userId: string,
    bytes: Uint8Array,
    contentType: string,
    filename?: string,
  ): Promise<string>;
  /** Sends a native voice note (`m.audio` + MSC3245 voice marker) into a Matrix room. */
  sendAudio?(
    userId: string,
    roomId: string,
    audio: {
      mxcUrl: string;
      mimeType: string;
      sizeBytes: number;
      durationMs?: number | null;
      body?: string;
    },
    txnId: string,
  ): Promise<void>;
  /** Reacts to a message of a room (Matrix m.reaction), e.g. the 👀/✅ status reactions of WhatsApp. */
  sendReaction(
    userId: string,
    roomId: string,
    eventId: string,
    key: string,
    txnId: string,
  ): Promise<void>;
  /** The bytes of a file the homeserver keeps (an mxc:// address), read as the appservice; refused past `maxBytes`. */
  downloadMedia(
    mxcUrl: string,
    maxBytes: number,
  ): Promise<{ bytes: Uint8Array; contentType: string }>;
  /**
   * Sends a LinkedIn connection invitation, optionally with a note of up to 300 characters. Returns the person's Matrix
   * user when the bridge names it, so the chat that opens once they accept is found for them.
   */
  sendConnectionRequest(
    userId: string,
    loginId: string,
    identifier: string,
    note?: string,
  ): Promise<{ personMxid?: string } | undefined>;
}

type Fetch = typeof fetch;

function localpart(userId: string): string {
  return `althius_${userId.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
}

function toStep(raw: Record<string, unknown>): LoginStep {
  const loginId = String(raw.login_id ?? "");
  if (raw.type === "complete") {
    // The account that logged in has its own id; the id of the login in progress is not it.
    const account = (raw.complete as { user_login_id?: unknown } | undefined)?.user_login_id;
    return {
      kind: "complete",
      loginId: typeof account === "string" && account ? account : loginId,
    };
  }
  const display = raw.display_and_wait as { type?: string; data?: string } | undefined;
  if (
    raw.type === "display_and_wait" &&
    display?.type === "qr" &&
    typeof display.data === "string"
  ) {
    return { kind: "qr", loginId, stepId: String(raw.step_id ?? ""), data: display.data };
  }
  if (
    raw.type === "display_and_wait" &&
    display?.type === "code" &&
    typeof display.data === "string"
  ) {
    return { kind: "code", loginId, stepId: String(raw.step_id ?? ""), data: display.data };
  }
  const input = raw.user_input as { fields?: unknown } | undefined;
  if (raw.type === "user_input" && Array.isArray(input?.fields)) {
    const fields = input.fields.flatMap((field: Record<string, unknown>) =>
      typeof field.id === "string"
        ? [
            {
              id: field.id,
              label: String(field.name ?? field.id),
              secret: field.type === "password" || field.type === "2fa_code",
            },
          ]
        : [],
    );
    return { kind: "input", loginId, stepId: String(raw.step_id ?? ""), fields };
  }
  if (raw.type === "cookies") {
    return {
      kind: "input",
      loginId,
      stepId: String(raw.step_id ?? "fi.mau.linkedin.login.enter_cookies"),
      fields: [{ id: "cookies", label: "Browser cookies or cURL", secret: true }],
    };
  }
  return { kind: "unsupported", loginId, type: String(raw.type ?? "unknown") };
}

const DEFAULT_LI_TRACK = JSON.stringify({
  clientVersion: "1.13.3000",
  mpVersion: "1.13.3000",
  osName: "web",
  timezoneOffset: -3,
  deviceFormFactor: "DESKTOP",
  mpName: "voyager-web",
});
const DEFAULT_LI_PAGE = "urn:li:page:d_flagship3_feed;0";

function cleanShellArg(value: string): string {
  return value.replace(/\^(.)/g, "$1").trim();
}

function normalizeCookieHeader(raw: string): string {
  const cleaned = raw.replace(/^cookie:\s*/i, "").trim();
  const liAt = /(?:^|;\s*)li_at=([^;\s]+)/i.exec(cleaned)?.[1];
  const jsession = /(?:^|;\s*)JSESSIONID=([^;]+)/i.exec(cleaned)?.[1]?.trim();
  if (liAt && jsession) {
    const quotedJsession =
      jsession.startsWith('"') && jsession.endsWith('"') ? jsession : `"${jsession}"`;
    // Keep any other cookies intact while guaranteeing quoted JSESSIONID format.
    if (cleaned.includes("JSESSIONID=")) {
      return cleaned.replace(/JSESSIONID=([^;]+)/i, `JSESSIONID=${quotedJsession}`);
    }
    return `li_at=${liAt}; JSESSIONID=${quotedJsession}`;
  }
  return cleaned;
}

/**
 * Turns a pasted DevTools `Copy as cURL`, cookie JSON, Cookie header, or separate `li_at` / `JSESSIONID` values
 * into the header map expected by mautrix-linkedin's `/cookies` provisioning step.
 */
export function parseLinkedinCookiesInput(
  values: Record<string, string>,
): Record<string, string> | null {
  if (values["fi.mau.linkedin.login.cookie_header"]) {
    return {
      "fi.mau.linkedin.login.x_li_track": DEFAULT_LI_TRACK,
      "fi.mau.linkedin.login.x_li_page_instance": DEFAULT_LI_PAGE,
      ...values,
      "fi.mau.linkedin.login.cookie_header": normalizeCookieHeader(
        values["fi.mau.linkedin.login.cookie_header"],
      ),
    };
  }

  const directLiAt = values.li_at?.trim();
  const directJsession = values.jsessionid?.trim() ?? values.JSESSIONID?.trim();
  if (directLiAt && directJsession) {
    const jsessionVal =
      directJsession.startsWith('"') && directJsession.endsWith('"')
        ? directJsession
        : `"${directJsession}"`;
    return {
      "fi.mau.linkedin.login.cookie_header": `li_at=${directLiAt}; JSESSIONID=${jsessionVal}`,
      "fi.mau.linkedin.login.x_li_track": DEFAULT_LI_TRACK,
      "fi.mau.linkedin.login.x_li_page_instance": DEFAULT_LI_PAGE,
    };
  }

  const raw = (values.cookies ?? values.curl ?? Object.values(values)[0] ?? "").trim();
  if (!raw) return null;

  // 1) JSON object or Cookie-Editor JSON array
  if (raw.startsWith("{") || raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const pairs = parsed
          .filter((item): item is { name: string; value: string } =>
            Boolean(item && typeof item === "object" && "name" in item && "value" in item),
          )
          .map((item) => `${item.name}=${item.value}`);
        const header = normalizeCookieHeader(pairs.join("; "));
        if (!/\bli_at=/.test(header) || !/\bJSESSIONID=/.test(header)) return null;
        return {
          "fi.mau.linkedin.login.cookie_header": header,
          "fi.mau.linkedin.login.x_li_track": DEFAULT_LI_TRACK,
          "fi.mau.linkedin.login.x_li_page_instance": DEFAULT_LI_PAGE,
        };
      }
      if (parsed && typeof parsed === "object") {
        const obj = parsed as Record<string, unknown>;
        if (typeof obj["fi.mau.linkedin.login.cookie_header"] === "string") {
          const out: Record<string, string> = {};
          for (const [k, v] of Object.entries(obj)) {
            if (typeof v === "string") out[k] = v;
          }
          out["fi.mau.linkedin.login.cookie_header"] = normalizeCookieHeader(
            out["fi.mau.linkedin.login.cookie_header"]!,
          );
          out["fi.mau.linkedin.login.x_li_track"] ??= DEFAULT_LI_TRACK;
          out["fi.mau.linkedin.login.x_li_page_instance"] ??= DEFAULT_LI_PAGE;
          return out;
        }
        const liAtVal = typeof obj.li_at === "string" ? obj.li_at : undefined;
        const jsVal =
          typeof obj.JSESSIONID === "string"
            ? obj.JSESSIONID
            : typeof obj.jsessionid === "string"
              ? obj.jsessionid
              : undefined;
        if (liAtVal && jsVal) {
          return parseLinkedinCookiesInput({ li_at: liAtVal, jsessionid: jsVal });
        }
      }
    } catch {
      return null;
    }
  }

  // 2) cURL command copied from DevTools (bash single/double quotes or cmd ^ escapes)
  if (/^\s*curl\b/i.test(raw)) {
    const normalized = raw.replace(/\\\r?\n/g, " ").replace(/\^\r?\n/g, " ");
    const headerRegex = /(?:^|\s)(?:-H|--header)\s+(?:\$'([^']*)'|'([^']*)'|"((?:\\.|[^"])*)")/gi;
    const headers = new Map<string, string>();
    for (const match of normalized.matchAll(headerRegex)) {
      const content = cleanShellArg(match[1] ?? match[2] ?? match[3]?.replace(/\\"/g, '"') ?? "");
      const colon = content.indexOf(":");
      if (colon > 0) {
        headers.set(content.slice(0, colon).trim().toLowerCase(), content.slice(colon + 1).trim());
      }
    }
    const cookieFlag =
      /(?:^|\s)(?:-b|--cookie)\s+(?:\$'([^']*)'|'([^']*)'|"((?:\\.|[^"])*)")/i.exec(normalized);
    const flagCookie = cookieFlag
      ? cleanShellArg(cookieFlag[1] ?? cookieFlag[2] ?? cookieFlag[3]?.replace(/\\"/g, '"') ?? "")
      : undefined;
    const cookieHeader = normalizeCookieHeader(headers.get("cookie") ?? flagCookie ?? "");
    if (!/\bli_at=/.test(cookieHeader) || !/\bJSESSIONID=/.test(cookieHeader)) return null;
    const result: Record<string, string> = {
      "fi.mau.linkedin.login.cookie_header": cookieHeader,
      "fi.mau.linkedin.login.x_li_track": headers.get("x-li-track") || DEFAULT_LI_TRACK,
      "fi.mau.linkedin.login.x_li_page_instance":
        headers.get("x-li-page-instance") || DEFAULT_LI_PAGE,
    };
    const headerMap: Array<[string, string]> = [
      ["user-agent", "fi.mau.linkedin.login.header.user-agent"],
      ["sec-ch-ua", "fi.mau.linkedin.login.header.sec-ch-ua"],
      ["sec-ch-ua-platform", "fi.mau.linkedin.login.header.sec-ch-ua-platform"],
      ["sec-ch-ua-mobile", "fi.mau.linkedin.login.header.sec-ch-ua-mobile"],
      ["sec-ch-prefers-color-scheme", "fi.mau.linkedin.login.header.sec-ch-prefers-color-scheme"],
    ];
    for (const [src, dst] of headerMap) {
      const val = headers.get(src);
      if (val) result[dst] = val;
    }
    return result;
  }

  // 3) Raw Cookie header string containing li_at & JSESSIONID
  const header = normalizeCookieHeader(raw);
  if (/\bli_at=/.test(header) && /\bJSESSIONID=/.test(header)) {
    return {
      "fi.mau.linkedin.login.cookie_header": header,
      "fi.mau.linkedin.login.x_li_track": DEFAULT_LI_TRACK,
      "fi.mau.linkedin.login.x_li_page_instance": DEFAULT_LI_PAGE,
    };
  }
  return null;
}

export function createMatrixClient(
  config: MatrixConfig,
  deps: { fetcher?: Fetch } = {},
): MatrixClient {
  const fetcher = deps.fetcher ?? fetch;
  const userMxid = (userId: string) => `@${localpart(userId)}:${config.serverName}`;
  const home = config.homeserverUrl.replace(/\/$/, "");

  async function call(
    url: string,
    init: { method?: string; token: string; body?: unknown; timeoutMs?: number },
  ): Promise<Record<string, unknown>> {
    const response = await fetcher(url, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${init.token}`,
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      ...(init.timeoutMs ? { signal: AbortSignal.timeout(init.timeoutMs) } : {}),
    });
    const text = await response.text();
    const body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (response.ok) return body;
    // 4xx is a refusal; a server error leaves the outcome unknown, so it is thrown as it is.
    if (response.status >= 400 && response.status < 500) {
      const code = typeof body.errcode === "string" ? body.errcode : undefined;
      const message = String(body.error ?? body.message ?? `HTTP ${response.status}`);
      throw new MatrixRequestError(response.status, code, message);
    }
    throw new Error(`The Matrix server answered ${response.status}.`);
  }

  function bridge(network: MatrixNetwork) {
    const found = config.bridges[network];
    if (!found) throw new MatrixRequestError(404, "NO_BRIDGE", `No bridge for ${network}.`);
    return found;
  }

  function provision(
    userId: string,
    network: MatrixNetwork,
    path: string,
    init: {
      method?: string;
      body?: unknown;
      timeoutMs?: number;
      query?: Record<string, string>;
    } = {},
  ) {
    const { url, secret } = bridge(network);
    const query = new URLSearchParams({ user_id: userMxid(userId), ...init.query });
    return call(`${url.replace(/\/$/, "")}/_matrix/provision/v3${path}?${query}`, {
      token: secret,
      ...(init.method ? { method: init.method } : {}),
      ...(init.body !== undefined ? { body: init.body } : {}),
      ...(init.timeoutMs ? { timeoutMs: init.timeoutMs } : {}),
    });
  }

  const asUser = (userId: string) => `user_id=${encodeURIComponent(userMxid(userId))}`;

  return {
    userMxid,

    async ensureUser(userId) {
      try {
        await call(`${home}/_matrix/client/v3/register`, {
          method: "POST",
          token: config.asToken,
          body: { type: "m.login.application_service", username: localpart(userId) },
        });
      } catch (error) {
        if (error instanceof MatrixRequestError && error.code === "M_USER_IN_USE") return;
        throw error;
      }
    },

    async startLogin(userId, network, flow) {
      return toStep(
        await provision(userId, network, `/login/start/${encodeURIComponent(flow)}`, {
          method: "POST",
        }),
      );
    },

    async waitLogin(userId, network, loginId, stepId, waitMs) {
      try {
        return toStep(
          await provision(
            userId,
            network,
            `/login/step/${encodeURIComponent(loginId)}/${encodeURIComponent(stepId)}/display_and_wait`,
            { method: "POST", body: {}, timeoutMs: waitMs },
          ),
        );
      } catch (error) {
        // The wait ran out with nothing new: the caller asks again.
        if (error instanceof DOMException && error.name === "TimeoutError") return null;
        throw error;
      }
    },

    async submitLogin(userId, network, loginId, stepId, values) {
      if (stepId === "fi.mau.linkedin.login.enter_cookies") {
        const parsed = parseLinkedinCookiesInput(values);
        if (!parsed) {
          throw new MatrixRequestError(
            400,
            "LINKEDIN_COOKIES_INVALID",
            "Missing li_at or JSESSIONID session cookies.",
          );
        }
        const raw = await provision(
          userId,
          network,
          `/login/step/${encodeURIComponent(loginId)}/${encodeURIComponent(stepId)}/cookies`,
          { method: "POST", body: parsed },
        );
        return toStep(raw);
      }
      let raw = await provision(
        userId,
        network,
        `/login/step/${encodeURIComponent(loginId)}/${encodeURIComponent(stepId)}/user_input`,
        { method: "POST", body: values },
      );
      if (raw.type === "user_input" && raw.step_id === "fi.mau.linkedin.login.app_method") {
        const fields = (
          raw.user_input as { fields?: Array<{ id?: string; options?: unknown }> } | undefined
        )?.fields;
        const options = fields?.find((f) => f.id === "action")?.options;
        if (Array.isArray(options) && options.includes("Try another way")) {
          raw = await provision(
            userId,
            network,
            `/login/step/${encodeURIComponent(loginId)}/fi.mau.linkedin.login.app_method/user_input`,
            { method: "POST", body: { action: "Try another way" } },
          );
        }
      }
      if (raw.type === "user_input" && raw.step_id === "fi.mau.linkedin.login.browser_fallback") {
        const fields = (
          raw.user_input as { fields?: Array<{ id?: string; options?: unknown }> } | undefined
        )?.fields;
        const options = fields?.find((f) => f.id === "action")?.options;
        if (Array.isArray(options) && options.includes("Continue in browser")) {
          raw = await provision(
            userId,
            network,
            `/login/step/${encodeURIComponent(loginId)}/fi.mau.linkedin.login.browser_fallback/user_input`,
            { method: "POST", body: { action: "Continue in browser" } },
          );
          return toStep(raw);
        }
        await provision(
          userId,
          network,
          `/login/step/${encodeURIComponent(loginId)}/fi.mau.linkedin.login.browser_fallback/user_input`,
          { method: "POST", body: { action: "Try email and password again" } },
        ).catch(() => undefined);
        throw new MatrixRequestError(400, "M_FORBIDDEN", "The bridge refused the login input.");
      }
      if (raw.type === "user_input" && raw.step_id === stepId) {
        throw new MatrixRequestError(400, "M_FORBIDDEN", "The bridge refused the login input.");
      }
      return toStep(raw);
    },

    async cancelLogin(userId, network, loginId) {
      await provision(userId, network, `/login/cancel/${encodeURIComponent(loginId)}`, {
        method: "POST",
      });
    },

    async logins(userId, network) {
      const body = await provision(userId, network, "/logins");
      return Array.isArray(body.login_ids) ? body.login_ids.map(String) : [];
    },

    async logout(userId, network, loginId) {
      await provision(userId, network, `/logout/${encodeURIComponent(loginId)}`, {
        method: "POST",
      });
    },

    async startChat(userId, network, loginId, identifier) {
      const body = await provision(
        userId,
        network,
        `/create_dm/${encodeURIComponent(identifier)}`,
        { method: "POST", query: { login_id: loginId } },
      );
      const roomId = body.dm_room_mxid;
      if (typeof roomId !== "string") {
        throw new MatrixRequestError(404, "NO_ROOM", "The bridge returned no chat room.");
      }
      // The bridge names the other person's Matrix user too; it tells their messages from the account owner's own.
      const person = body.mxid;
      return { roomId, ...(typeof person === "string" && person ? { personMxid: person } : {}) };
    },

    async resolveIdentifier(userId, network, loginId, identifier) {
      try {
        await provision(userId, network, `/resolve_identifier/${encodeURIComponent(identifier)}`, {
          query: { login_id: loginId },
        });
        return true;
      } catch (error) {
        if (error instanceof MatrixRequestError && error.status === 404) return false;
        throw error;
      }
    },

    async joinRoom(userId, roomId) {
      await call(`${home}/_matrix/client/v3/join/${encodeURIComponent(roomId)}?${asUser(userId)}`, {
        method: "POST",
        token: config.asToken,
        body: {},
      });
    },

    async joinedRooms(userId) {
      const body = await call(`${home}/_matrix/client/v3/joined_rooms?${asUser(userId)}`, {
        token: config.asToken,
      });
      return Array.isArray(body.joined_rooms)
        ? body.joined_rooms.filter((room): room is string => typeof room === "string")
        : [];
    },

    async joinedMembers(userId, roomId) {
      const body = await call(
        `${home}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/joined_members?${asUser(userId)}`,
        { token: config.asToken },
      );
      const joined = body.joined;
      return joined && typeof joined === "object" ? Object.keys(joined) : [];
    },

    async roomState(userId, roomId) {
      const body = await call(
        `${home}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state?${asUser(userId)}`,
        { token: config.asToken },
      );
      return Array.isArray(body) ? body : [];
    },

    async pendingDirectInvites(userId) {
      // Only the invitations matter: no timeline, no state of joined rooms, nothing to wait for.
      const filter = JSON.stringify({
        presence: { not_types: ["*"] },
        account_data: { not_types: ["*"] },
        room: {
          timeline: { limit: 0 },
          state: { not_types: ["*"] },
          ephemeral: { not_types: ["*"] },
          account_data: { not_types: ["*"] },
        },
      });
      const body = await call(
        `${home}/_matrix/client/v3/sync?timeout=0&filter=${encodeURIComponent(filter)}&${asUser(userId)}`,
        { token: config.asToken, timeoutMs: 30_000 },
      );
      const invites =
        (body.rooms as { invite?: Record<string, unknown> } | undefined)?.invite ?? {};
      const self = userMxid(userId);
      const out: Array<{ roomId: string; inviter: string }> = [];
      for (const [roomId, room] of Object.entries(invites)) {
        const events =
          (room as { invite_state?: { events?: unknown[] } }).invite_state?.events ?? [];
        for (const raw of events) {
          const event = raw as {
            type?: unknown;
            state_key?: unknown;
            sender?: unknown;
            content?: { membership?: unknown; is_direct?: unknown };
          };
          if (
            event.type === "m.room.member" &&
            event.state_key === self &&
            event.content?.membership === "invite" &&
            event.content.is_direct === true &&
            typeof event.sender === "string"
          ) {
            out.push({ roomId, inviter: event.sender });
          }
        }
      }
      return out;
    },

    async identify(userId, network, loginId, identifier) {
      try {
        const body = await provision(
          userId,
          network,
          `/resolve_identifier/${encodeURIComponent(identifier)}`,
          { query: { login_id: loginId } },
        );
        const phones = (Array.isArray(body.identifiers) ? body.identifiers : [])
          .filter((value): value is string => typeof value === "string" && value.startsWith("tel:"))
          .map((value) => value.slice("tel:".length));
        return { mxid: typeof body.mxid === "string" && body.mxid ? body.mxid : null, phones };
      } catch (error) {
        if (error instanceof MatrixRequestError && error.status === 404) return null;
        throw error;
      }
    },

    async downloadMedia(mxcUrl, maxBytes) {
      const match = MXC_URL.exec(mxcUrl);
      if (!match) throw new MatrixRequestError(400, "M_INVALID_PARAM", "Not a media address.");
      const [, server = "", mediaId = ""] = match;
      const response = await fetcher(
        `${home}/_matrix/client/v1/media/download/${encodeURIComponent(server)}/${encodeURIComponent(mediaId)}`,
        {
          headers: { authorization: `Bearer ${config.asToken}` },
          signal: AbortSignal.timeout(MEDIA_TIMEOUT_MS),
        },
      );
      if (!response.ok) {
        throw new MatrixRequestError(response.status, undefined, "Media not available.");
      }
      const declared = Number(response.headers.get("content-length") ?? "0");
      if (declared > maxBytes) throw new MatrixRequestError(413, "M_TOO_LARGE", "Media too large.");
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength > maxBytes) {
        throw new MatrixRequestError(413, "M_TOO_LARGE", "Media too large.");
      }
      return {
        bytes,
        contentType: response.headers.get("content-type") ?? "application/octet-stream",
      };
    },

    async sendText(userId, roomId, text, txnId) {
      await call(
        `${home}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/send/m.room.message/${encodeURIComponent(txnId)}?${asUser(userId)}`,
        { method: "PUT", token: config.asToken, body: { msgtype: "m.text", body: text } },
      );
    },

    async uploadMedia(userId, bytes, contentType, filename = "voice.ogg") {
      const qs = new URLSearchParams({ user_id: userMxid(userId), filename });
      const payload = new Uint8Array(bytes.byteLength);
      payload.set(bytes);
      const response = await fetcher(`${home}/_matrix/media/v3/upload?${qs}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${config.asToken}`,
          "content-type": contentType || "audio/ogg",
        },
        body: payload,
        signal: AbortSignal.timeout(MEDIA_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new MatrixRequestError(response.status, undefined, "Media upload failed.");
      }
      const parsed = (await response.json().catch(() => null)) as { content_uri?: unknown } | null;
      if (typeof parsed?.content_uri !== "string" || !parsed.content_uri.startsWith("mxc://")) {
        throw new MatrixRequestError(502, "M_UNKNOWN", "Homeserver did not return an mxc URI.");
      }
      return parsed.content_uri;
    },

    async sendAudio(userId, roomId, audio, txnId) {
      const info: Record<string, unknown> = {
        mimetype: audio.mimeType || "audio/ogg",
        size: audio.sizeBytes,
      };
      if (typeof audio.durationMs === "number" && audio.durationMs > 0) {
        info.duration = Math.round(audio.durationMs);
      }
      await call(
        `${home}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/send/m.room.message/${encodeURIComponent(txnId)}?${asUser(userId)}`,
        {
          method: "PUT",
          token: config.asToken,
          body: {
            msgtype: "m.audio",
            body: audio.body || "voice.ogg",
            url: audio.mxcUrl,
            info,
            "org.matrix.msc1767.audio": {
              ...(typeof audio.durationMs === "number" && audio.durationMs > 0
                ? { duration: Math.round(audio.durationMs) }
                : {}),
            },
            "org.matrix.msc3245.voice": {},
          },
        },
      );
    },

    async sendReaction(userId, roomId, eventId, key, txnId) {
      await call(
        `${home}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/send/m.reaction/${encodeURIComponent(txnId)}?${asUser(userId)}`,
        {
          method: "PUT",
          token: config.asToken,
          body: {
            "m.relates_to": { rel_type: "m.annotation", event_id: eventId, key },
          },
        },
      );
    },

    async sendConnectionRequest(userId, loginId, identifier, note) {
      const trimmedNote = note?.trim();
      const encodedNote = trimmedNote
        ? `:${Buffer.from(trimmedNote, "utf8").toString("base64url")}`
        : "";
      const body = await provision(
        userId,
        "linkedin",
        `/resolve_identifier/${encodeURIComponent(`connect:${identifier}${encodedNote}`)}`,
        { query: { login_id: loginId } },
      );
      return typeof body.mxid === "string" && body.mxid ? { personMxid: body.mxid } : {};
    },
  };
}
