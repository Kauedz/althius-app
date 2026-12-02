import { describe, expect, it, vi } from "vitest";
import { createMatrixClient, MatrixRequestError } from "./client.js";

const config = {
  homeserverUrl: "http://hs.example:8008/",
  serverName: "althius.local",
  asToken: "as-secret",
  bridges: { whatsapp: { url: "http://wa.example:29318", secret: "bridge-secret" } },
};

function reply(body: unknown, status = 200) {
  return vi.fn(async (..._args: unknown[]) => new Response(JSON.stringify(body), { status }));
}
const urlOf = (fetcher: ReturnType<typeof reply>, call = 0) =>
  String(fetcher.mock.calls[call]?.[0]);
const initOf = (fetcher: ReturnType<typeof reply>, call = 0) =>
  fetcher.mock.calls[call]?.[1] as RequestInit & { headers: Record<string, string> };

describe("createMatrixClient", () => {
  it("names a user after their id, with only what Matrix accepts", () => {
    const client = createMatrixClient(config, { fetcher: reply({}) });
    expect(client.userMxid("Cl_9x-Ab")).toBe("@althius_cl9xab:althius.local");
  });

  it("registers a user as an appservice and accepts one that already exists", async () => {
    const fetcher = reply({ errcode: "M_USER_IN_USE", error: "taken" }, 400);
    await createMatrixClient(config, { fetcher }).ensureUser("u1");
    expect(urlOf(fetcher)).toBe("http://hs.example:8008/_matrix/client/v3/register");
    expect(initOf(fetcher).headers.authorization).toBe("Bearer as-secret");
    expect(JSON.parse(String(initOf(fetcher).body))).toEqual({
      type: "m.login.application_service",
      username: "althius_u1",
    });
  });

  it("starts a QR login and returns the code to show", async () => {
    const fetcher = reply({
      login_id: "L1",
      type: "display_and_wait",
      step_id: "fi.mau.whatsapp.login.qr",
      display_and_wait: { type: "qr", data: "https://wa.me/qr#abc" },
    });
    const step = await createMatrixClient(config, { fetcher }).startLogin("u1", "whatsapp", "qr");
    expect(step).toEqual({
      kind: "qr",
      loginId: "L1",
      stepId: "fi.mau.whatsapp.login.qr",
      data: "https://wa.me/qr#abc",
    });
    expect(urlOf(fetcher)).toBe(
      "http://wa.example:29318/_matrix/provision/v3/login/start/qr?user_id=%40althius_u1%3Aalthius.local",
    );
    expect(initOf(fetcher).headers.authorization).toBe("Bearer bridge-secret");
  });

  it("reports the end of a login, and a step it does not handle", async () => {
    const complete = reply({ login_id: "L1", type: "complete" });
    expect(
      await createMatrixClient(config, { fetcher: complete }).waitLogin(
        "u1",
        "whatsapp",
        "L1",
        "s",
        1000,
      ),
    ).toEqual({ kind: "complete", loginId: "L1" });
    const input = reply({ login_id: "L1", type: "user_input" });
    expect(
      await createMatrixClient(config, { fetcher: input }).waitLogin(
        "u1",
        "whatsapp",
        "L1",
        "s",
        1000,
      ),
    ).toEqual({ kind: "unsupported", loginId: "L1", type: "user_input" });
  });

  it("returns nothing when a wait runs out", async () => {
    const fetcher = vi.fn(async () => {
      throw new DOMException("timed out", "TimeoutError");
    });
    const step = await createMatrixClient(config, { fetcher }).waitLogin(
      "u1",
      "whatsapp",
      "L1",
      "s",
      10,
    );
    expect(step).toBeNull();
  });

  it("names the account that logged in, not the login in progress", async () => {
    const fetcher = reply({
      login_id: "process-1",
      type: "complete",
      complete: { user_login_id: "5511900000001" },
    });
    expect(
      await createMatrixClient(config, { fetcher }).waitLogin(
        "u1",
        "whatsapp",
        "process-1",
        "s",
        1000,
      ),
    ).toEqual({ kind: "complete", loginId: "5511900000001" });
  });

  it("reads the fields of an input step, marking the secret ones", async () => {
    const fetcher = reply({
      login_id: "L2",
      type: "user_input",
      step_id: "fi.mau.linkedin.login.credentials",
      user_input: {
        fields: [
          { type: "username", id: "identifier", name: "Email or phone number" },
          { type: "password", id: "password", name: "Password" },
          { type: "2fa_code", id: "code", name: "Code" },
        ],
      },
    });
    const step = await createMatrixClient(
      { ...config, bridges: { linkedin: { url: "http://li.example:29341", secret: "s" } } },
      { fetcher },
    ).startLogin("u1", "linkedin", "password");
    expect(step).toEqual({
      kind: "input",
      loginId: "L2",
      stepId: "fi.mau.linkedin.login.credentials",
      fields: [
        { id: "identifier", label: "Email or phone number", secret: false },
        { id: "password", label: "Password", secret: true },
        { id: "code", label: "Code", secret: true },
      ],
    });
  });

  it("sends the answers of an input step and returns the next step", async () => {
    const fetcher = reply({ login_id: "L2", type: "complete" });
    const next = await createMatrixClient(config, { fetcher }).submitLogin(
      "u1",
      "whatsapp",
      "L2",
      "S1",
      { identifier: "ana@acme.example", password: "pw" },
    );
    expect(next).toEqual({ kind: "complete", loginId: "L2" });
    expect(urlOf(fetcher)).toBe(
      "http://wa.example:29318/_matrix/provision/v3/login/step/L2/S1/user_input?user_id=%40althius_u1%3Aalthius.local",
    );
    expect(JSON.parse(String(initOf(fetcher).body))).toEqual({
      identifier: "ana@acme.example",
      password: "pw",
    });
  });

  it("treats a repeated input step or browser fallback as a refusal and switches app challenges to a code", async () => {
    const repeated = reply({
      login_id: "L2",
      type: "user_input",
      step_id: "fi.mau.linkedin.login.credentials",
      user_input: { fields: [{ id: "identifier", name: "Email" }] },
    });
    await expect(
      createMatrixClient(config, { fetcher: repeated }).submitLogin(
        "u1",
        "whatsapp",
        "L2",
        "fi.mau.linkedin.login.credentials",
        { identifier: "a", password: "b" },
      ),
    ).rejects.toBeInstanceOf(MatrixRequestError);

    let calls = 0;
    const fallback = (async () => {
      calls += 1;
      return new Response(
        JSON.stringify(
          calls === 1
            ? {
                login_id: "L2",
                type: "user_input",
                step_id: "fi.mau.linkedin.login.browser_fallback",
                user_input: {
                  fields: [{ id: "action", options: ["Try email and password again"] }],
                },
              }
            : { login_id: "L2", type: "user_input", step_id: "fi.mau.linkedin.login.credentials" },
        ),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    await expect(
      createMatrixClient(config, { fetcher: fallback }).submitLogin(
        "u1",
        "whatsapp",
        "L2",
        "fi.mau.linkedin.login.credentials",
        { identifier: "a", password: "b" },
      ),
    ).rejects.toBeInstanceOf(MatrixRequestError);
    expect(calls).toBe(2);

    let appCalls = 0;
    const appChallenge = (async () => {
      appCalls += 1;
      return new Response(
        JSON.stringify(
          appCalls === 1
            ? {
                login_id: "L2",
                type: "user_input",
                step_id: "fi.mau.linkedin.login.app_method",
                user_input: {
                  fields: [
                    { id: "action", options: ["Approve in LinkedIn app", "Try another way"] },
                  ],
                },
              }
            : {
                login_id: "L2",
                type: "user_input",
                step_id: "fi.mau.linkedin.login.email_code",
                user_input: { fields: [{ type: "2fa_code", id: "code", name: "Code" }] },
              },
        ),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const step = await createMatrixClient(config, { fetcher: appChallenge }).submitLogin(
      "u1",
      "whatsapp",
      "L2",
      "fi.mau.linkedin.login.credentials",
      { identifier: "a", password: "b" },
    );
    expect(step).toEqual({
      kind: "input",
      loginId: "L2",
      stepId: "fi.mau.linkedin.login.email_code",
      fields: [{ id: "code", label: "Code", secret: true }],
    });
  });

  it("lists the logins of a person", async () => {
    const fetcher = reply({ login_ids: ["a", "b"] });
    expect(await createMatrixClient(config, { fetcher }).logins("u1", "whatsapp")).toEqual([
      "a",
      "b",
    ]);
  });

  it("opens a chat and answers with its room", async () => {
    const fetcher = reply({ dm_room_mxid: "!r:althius.local" });
    const chat = await createMatrixClient(config, { fetcher }).startChat(
      "u1",
      "whatsapp",
      "L1",
      "+5511999998888",
    );
    expect(chat).toEqual({ roomId: "!r:althius.local" });
    expect(urlOf(fetcher)).toContain("/create_dm/%2B5511999998888?");
    expect(urlOf(fetcher)).toContain("login_id=L1");
  });

  it("answers with the other person's Matrix user when the bridge names it", async () => {
    const fetcher = reply({
      dm_room_mxid: "!r:althius.local",
      mxid: "@whatsapp_5511999998888:althius.local",
    });
    const chat = await createMatrixClient(config, { fetcher }).startChat(
      "u1",
      "whatsapp",
      "L1",
      "+5511999998888",
    );
    expect(chat).toEqual({
      roomId: "!r:althius.local",
      personMxid: "@whatsapp_5511999998888:althius.local",
    });
  });

  it("tells whether a number is on the network, and a number that is not", async () => {
    const found = reply({ id: "5511999998888@s.whatsapp.net" });
    expect(
      await createMatrixClient(config, { fetcher: found }).resolveIdentifier(
        "u1",
        "whatsapp",
        "L1",
        "+5511999998888",
      ),
    ).toBe(true);
    expect(urlOf(found)).toContain("/resolve_identifier/%2B5511999998888?");
    expect(urlOf(found)).toContain("login_id=L1");
    const missing = reply({ errcode: "M_NOT_FOUND", error: "not on WhatsApp" }, 404);
    expect(
      await createMatrixClient(config, { fetcher: missing }).resolveIdentifier(
        "u1",
        "whatsapp",
        "L1",
        "+5511999998888",
      ),
    ).toBe(false);
    const broken = reply({}, 502);
    await expect(
      createMatrixClient(config, { fetcher: broken }).resolveIdentifier(
        "u1",
        "whatsapp",
        "L1",
        "+55",
      ),
    ).rejects.toBeInstanceOf(Error);
  });

  it("sends text into a room as that user", async () => {
    const fetcher = reply({ event_id: "$e" });
    await createMatrixClient(config, { fetcher }).sendText("u1", "!r:althius.local", "Hi", "txn-1");
    expect(urlOf(fetcher)).toBe(
      "http://hs.example:8008/_matrix/client/v3/rooms/!r%3Aalthius.local/send/m.room.message/txn-1?user_id=%40althius_u1%3Aalthius.local",
    );
    expect(initOf(fetcher).method).toBe("PUT");
    expect(JSON.parse(String(initOf(fetcher).body))).toEqual({ msgtype: "m.text", body: "Hi" });
  });

  it("uploads audio media and sends a native MSC3245 voice note", async () => {
    const uploadFetcher = reply({ content_uri: "mxc://althius.local/voice123" });
    const client = createMatrixClient(config, { fetcher: uploadFetcher });
    const mxcUrl = await client.uploadMedia!(
      "u1",
      new Uint8Array([1, 2, 3, 4]),
      "audio/ogg",
      "reply.ogg",
    );
    expect(mxcUrl).toBe("mxc://althius.local/voice123");
    expect(urlOf(uploadFetcher)).toContain("/_matrix/media/v3/upload?");
    expect(urlOf(uploadFetcher)).toContain("filename=reply.ogg");
    expect(initOf(uploadFetcher).method).toBe("POST");

    const sendFetcher = reply({ event_id: "$audio1" });
    await createMatrixClient(config, { fetcher: sendFetcher }).sendAudio!(
      "u1",
      "!r:althius.local",
      {
        mxcUrl,
        mimeType: "audio/ogg",
        sizeBytes: 4,
        durationMs: 3200,
        body: "reply.ogg",
      },
      "txn-audio-1",
    );
    expect(urlOf(sendFetcher)).toBe(
      "http://hs.example:8008/_matrix/client/v3/rooms/!r%3Aalthius.local/send/m.room.message/txn-audio-1?user_id=%40althius_u1%3Aalthius.local",
    );
    expect(JSON.parse(String(initOf(sendFetcher).body))).toEqual({
      msgtype: "m.audio",
      body: "reply.ogg",
      url: "mxc://althius.local/voice123",
      info: { mimetype: "audio/ogg", size: 4, duration: 3200 },
      "org.matrix.msc1767.audio": { duration: 3200 },
      "org.matrix.msc3245.voice": {},
    });
  });

  it("sends a LinkedIn connection request with and without a note", async () => {
    const withLinkedin = {
      ...config,
      bridges: {
        ...config.bridges,
        linkedin: { url: "http://li.example:29341", secret: "bridge-secret" },
      },
    };
    const plain = reply({ id: "ACoAAB5s4GUBqPuq32fvhK9NSCOsuwk3xJzEPYk" });
    await createMatrixClient(withLinkedin, { fetcher: plain }).sendConnectionRequest(
      "u1",
      "L1",
      "ghadeer-ismael",
    );
    expect(urlOf(plain)).toContain("/resolve_identifier/connect%3Aghadeer-ismael?");
    expect(urlOf(plain)).toContain("login_id=L1");

    const noted = reply({ id: "ACoAAB5s4GUBqPuq32fvhK9NSCOsuwk3xJzEPYk" });
    await createMatrixClient(withLinkedin, { fetcher: noted }).sendConnectionRequest(
      "u1",
      "L1",
      "ghadeer-ismael",
      "Olá Ghadeer!",
    );
    const expectedNote = Buffer.from("Olá Ghadeer!", "utf8").toString("base64url");
    expect(urlOf(noted)).toContain(
      `/resolve_identifier/connect%3Aghadeer-ismael%3A${expectedNote}?`,
    );
  });

  it("turns a 4xx into a refusal and leaves a server error as an unknown outcome", async () => {
    const refused = reply({ errcode: "M_FORBIDDEN", error: "no" }, 403);
    await expect(
      createMatrixClient(config, { fetcher: refused }).joinRoom("u1", "!r:x"),
    ).rejects.toMatchObject({ status: 403, code: "M_FORBIDDEN" });
    const broken = reply({}, 502);
    const failure = await createMatrixClient(config, { fetcher: broken })
      .joinRoom("u1", "!r:x")
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(MatrixRequestError);
  });

  it("has nothing to log into on a network without a bridge", async () => {
    await expect(
      createMatrixClient(config, { fetcher: reply({}) }).startLogin("u1", "linkedin", "qr"),
    ).rejects.toMatchObject({ code: "NO_BRIDGE" });
  });

  it("transitions browser_fallback into enter_cookies when Continue in browser is offered and submits parsed cURL/cookies", async () => {
    const requests: Array<{ url: string; body?: string }> = [];
    const withLinkedin = {
      ...config,
      bridges: { ...config.bridges, linkedin: { url: "http://li.example:29341", secret: "s" } },
    };
    const fetcher = (async (url: string, init?: RequestInit) => {
      requests.push({ url, body: typeof init?.body === "string" ? init.body : undefined });
      if (url.includes("fi.mau.linkedin.login.credentials")) {
        return new Response(
          JSON.stringify({
            login_id: "L9",
            type: "user_input",
            step_id: "fi.mau.linkedin.login.browser_fallback",
            user_input: {
              fields: [
                { id: "action", options: ["Continue in browser", "Try email and password again"] },
              ],
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("fi.mau.linkedin.login.browser_fallback")) {
        return new Response(
          JSON.stringify({
            login_id: "L9",
            type: "cookies",
            step_id: "fi.mau.linkedin.login.enter_cookies",
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          login_id: "L9",
          type: "complete",
          complete: { user_login_id: "ACoAAD123" },
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const client = createMatrixClient(withLinkedin, { fetcher });
    const next = await client.submitLogin(
      "u1",
      "linkedin",
      "L9",
      "fi.mau.linkedin.login.credentials",
      { identifier: "a", password: "b" },
    );
    expect(next).toEqual({
      kind: "input",
      loginId: "L9",
      stepId: "fi.mau.linkedin.login.enter_cookies",
      fields: [{ id: "cookies", label: "Browser cookies or cURL", secret: true }],
    });

    const done = await client.submitLogin(
      "u1",
      "linkedin",
      "L9",
      "fi.mau.linkedin.login.enter_cookies",
      {
        cookies:
          "curl 'https://www.linkedin.com/voyager/api/me' -H 'Cookie: li_at=ABC; JSESSIONID=\"ajax:999\"' -H 'X-LI-Track: {\"clientVersion\":\"1.13.3000\"}' -H 'X-LI-Page-Instance: urn:li:page:feed;1'",
      },
    );
    expect(done).toEqual({ kind: "complete", loginId: "ACoAAD123" });
    const lastReq = requests.at(-1);
    expect(lastReq?.url).toContain("/login/step/L9/fi.mau.linkedin.login.enter_cookies/cookies");
    expect(JSON.parse(lastReq?.body ?? "{}")).toMatchObject({
      "fi.mau.linkedin.login.cookie_header": 'li_at=ABC; JSESSIONID="ajax:999"',
      "fi.mau.linkedin.login.x_li_track": '{"clientVersion":"1.13.3000"}',
      "fi.mau.linkedin.login.x_li_page_instance": "urn:li:page:feed;1",
    });
  });
});
