import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@althius/db";
import { runAsSystem, submitPublishedForm } from "@althius/db";
import type { Context, Hono } from "hono";
import { readBoundedBody } from "./http-body.js";

const SLUG = /^[A-Za-z0-9_-]{16,64}$/;
const MAX = 32 * 1024;

function ipKey(headers: Headers): string {
  return (
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip")?.trim() ||
    "local"
  );
}

export function mountPublicFormRoutes(
  app: Hono,
  deps: {
    prisma: PrismaClient;
    enabled: boolean;
    now?: () => number;
    accountEvents?: { notify(spaceId: string): Promise<void> | void };
  },
) {
  const now = deps.now ?? Date.now;
  const buckets = new Map<string, { at: number; n: number }>();
  const allow = (key: string) => {
    const t = now();
    const cur = buckets.get(key);
    if (!cur || t - cur.at >= 60_000) {
      if (buckets.size > 4000) buckets.clear();
      buckets.set(key, { at: t, n: 1 });
      return true;
    }
    if (cur.n >= 8) return false;
    cur.n += 1;
    return true;
  };

  const handle = async (c: Context) => {
    if (!deps.enabled) return c.notFound();
    const slug = c.req.param("slug") ?? "";
    if (!SLUG.test(slug)) return c.notFound();
    if (!allow(`${ipKey(c.req.raw.headers)}:${slug}`))
      return c.json({ ok: false, message: "Muitas tentativas. Aguarde um minuto." }, 429);
    const raw = await readBoundedBody(c.req.raw, MAX);
    if (raw === null) return c.json({ ok: false, message: "Payload muito grande." }, 413);
    let body: any = {};
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      return c.json({ ok: false, message: "JSON inválido." }, 400);
    }
    const values =
      body && typeof body.values === "object" && body.values && !Array.isArray(body.values)
        ? (body.values as Record<string, string>)
        : {};
    const result = await runAsSystem("published-form-public-submit", () =>
      submitPublishedForm(deps.prisma, {
        slug,
        values,
        consent: body?.consent === true,
        honeypot: typeof body?.honeypot === "string" ? body.honeypot : undefined,
        submittedAt: typeof body?.submittedAt === "number" ? body.submittedAt : undefined,
        ip: ipKey(c.req.raw.headers),
        userAgent: c.req.header("user-agent") ?? null,
      }),
    );
    if (result.ok && "spaceId" in result && result.spaceId) {
      await deps.accountEvents?.notify(result.spaceId)?.catch?.(() => undefined);
    }
    return c.json(
      {
        ok: result.ok,
        submissionId: "submissionId" in result ? result.submissionId : undefined,
        message: result.message,
      },
      result.ok ? 200 : (("status" in result ? result.status : 400) as any),
    );
  };

  const page = async (c: Context) => {
    if (!deps.enabled) return c.notFound();
    const slug = c.req.param("slug") ?? "";
    if (!SLUG.test(slug)) return c.notFound();
    const form = await runAsSystem("published-form-public-read", () =>
      deps.prisma.publishedForm.findFirst({
        where: { slug, status: "live" },
        select: {
          title: true,
          description: true,
          submitLabel: true,
          successMessage: true,
          consentLabel: true,
          privacyText: true,
          fields: true,
        },
      }),
    );
    if (!form) return c.notFound();
    const fields = Array.isArray(form.fields) ? form.fields : [];
    const esc = (v: unknown) =>
      String(v ?? "").replace(
        /[&<>"']/g,
        (m) =>
          ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m] as string,
      );
    const fieldHtml = fields
      .map((f: any) => {
        const req = f.required ? " required" : "";
        const label = `<label for="${esc(f.key)}">${esc(f.label)}${f.required ? " *" : ""}</label>`;
        if (f.type === "textarea")
          return `${label}<textarea id="${esc(f.key)}" name="${esc(f.key)}"${req} placeholder="${esc(f.placeholder || "")}"></textarea>`;
        const type = ["text", "email", "tel"].includes(f.type) ? f.type : "text";
        return `${label}<input id="${esc(f.key)}" name="${esc(f.key)}" type="${type}"${req} placeholder="${esc(f.placeholder || "")}"/>`;
      })
      .join("");
    // The page is served on the app's own origin, so only the nonce'd script may run, and
    // text that lands inside it cannot close the tag.
    const nonce = randomBytes(16).toString("base64");
    const scriptString = (v: unknown) => JSON.stringify(String(v ?? "")).replace(/</g, "\\u003c");
    const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><meta name="robots" content="noindex,nofollow"/><title>${esc(form.title)}</title><style>body{font-family:system-ui,Arial,sans-serif;background:#f6f7f9;margin:0;padding:24px;color:#111}main{max-width:720px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:24px}label{display:block;font-size:14px;margin:12px 0 6px}input,textarea{width:100%;box-sizing:border-box;padding:10px;border:1px solid #d1d5db;border-radius:8px;font:inherit}textarea{min-height:110px}button{margin-top:16px;background:#111;color:#fff;border:0;border-radius:8px;padding:10px 14px;font:inherit;cursor:pointer}.muted{color:#555;font-size:14px}.msg{margin-top:16px;padding:10px;border-radius:8px;display:none}.ok{display:block;background:#ecfdf5;color:#065f46}.err{display:block;background:#fef2f2;color:#991b1b}.hp{position:absolute;left:-9999px}</style></head><body><main><h1>${esc(form.title)}</h1>${form.description ? `<p class="muted">${esc(form.description)}</p>` : ""}<form id="f"><div class="hp"><label>Website<input name="website" autocomplete="off" tabindex="-1"/></label></div>${fieldHtml}<label style="display:flex;gap:8px;align-items:flex-start;margin-top:16px"><input type="checkbox" id="consent" required style="width:auto;margin-top:3px"/><span>${esc(form.consentLabel)}${form.privacyText ? `<br/><span class="muted">${esc(form.privacyText)}</span>` : ""}</span></label><button type="submit">${esc(form.submitLabel)}</button><div id="msg" class="msg"></div></form></main><script nonce="${nonce}">const f=document.getElementById('f');const msg=document.getElementById('msg');const started=Date.now();f.addEventListener('submit',async(e)=>{e.preventDefault();msg.className='msg';msg.textContent='';const fd=new FormData(f);const values={};for(const [k,v] of fd.entries()){if(k==='website'||k==='consent') continue; values[k]=String(v);}const body={values,consent:document.getElementById('consent').checked,honeypot:String(fd.get('website')||''),submittedAt:started};try{const r=await fetch(location.pathname,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const d=await r.json().catch(()=>({}));if(r.ok&&d.ok){msg.className='msg ok';msg.textContent=d.message||${scriptString(form.successMessage)};f.reset();}else{msg.className='msg err';msg.textContent=d.message||'Não foi possível enviar. Tente novamente.';}}catch{msg.className='msg err';msg.textContent='Erro de rede. Tente novamente.';}});</script></body></html>`;
    return c.html(html, 200, {
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'`,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    });
  };

  app.get("/api/f/:slug", page);
  app.post("/api/f/:slug", handle);
  app.post("/api/p/:slug/form", handle);
}
