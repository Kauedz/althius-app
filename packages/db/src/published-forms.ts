import { createHash, randomBytes } from "node:crypto";
import { normalizeDomain } from "@althius/contracts";
import { addContactToAccount, createAccount } from "./accounts.js";
import type { Prisma, PrismaClient } from "./client.js";
import { emitFunnelEvent } from "./funnel-events.js";
import { createReplyNotices } from "./reply-notices.js";

export type PublicFormField = {
  id: string;
  key: string;
  label: string;
  type: "text" | "email" | "tel" | "textarea";
  required: boolean;
  placeholder?: string;
};

function isFieldType(value: unknown): value is PublicFormField["type"] {
  return value === "text" || value === "email" || value === "tel" || value === "textarea";
}

export const DEFAULT_FORM_FIELDS: PublicFormField[] = [
  { id: "name", key: "name", label: "Nome", type: "text", required: true },
  { id: "email", key: "email", label: "E-mail", type: "email", required: true },
  { id: "company", key: "company", label: "Empresa", type: "text", required: true },
  { id: "phone", key: "phone", label: "Telefone", type: "tel", required: false },
  { id: "role", key: "role", label: "Cargo", type: "text", required: false },
  { id: "message", key: "message", label: "Mensagem", type: "textarea", required: false },
];

function asFields(value: unknown): PublicFormField[] {
  if (!Array.isArray(value)) return [...DEFAULT_FORM_FIELDS];
  const fields = value.flatMap((f) => {
    if (!f || typeof f !== "object") return [];
    const r = f as Record<string, unknown>;
    const key = typeof r.key === "string" ? r.key.trim() : "";
    const label = typeof r.label === "string" ? r.label.trim() : "";
    const type = r.type;
    if (!key || !label) return [];
    if (!isFieldType(type)) return [];
    return [
      {
        id: typeof r.id === "string" ? r.id : key,
        key,
        label,
        type,
        required: Boolean(r.required),
        placeholder: typeof r.placeholder === "string" ? r.placeholder : undefined,
      },
    ];
  });
  return fields.length > 0 ? fields.slice(0, 20) : [...DEFAULT_FORM_FIELDS];
}

function hashIp(ip: string | null | undefined): string | null {
  const v = ip?.trim();
  if (!v) return null;
  return createHash("sha256").update(v).digest("hex").slice(0, 32);
}

function normalizeEmail(value: string | undefined): string | null {
  const v = value?.trim().toLowerCase();
  if (!v) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null;
}

function domainFromEmail(email: string | null): string | null {
  if (!email) return null;
  const host = email.split("@")[1]?.trim().toLowerCase();
  if (!host) return null;
  const generic = new Set([
    "gmail.com",
    "outlook.com",
    "hotmail.com",
    "live.com",
    "yahoo.com",
    "icloud.com",
    "proton.me",
    "protonmail.com",
    "bol.com.br",
    "uol.com.br",
    "terra.com.br",
  ]);
  if (generic.has(host)) return null;
  return normalizeDomain(host);
}

function text(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export type SubmitPublicFormResult =
  | { ok: true; submissionId: string; spaceId: string; message: string }
  | { ok: false; status: number; message: string };

export async function submitPublishedForm(
  prisma: PrismaClient,
  input: {
    slug: string;
    values: Record<string, string>;
    consent: boolean;
    honeypot?: string;
    submittedAt?: number;
    ip?: string | null;
    userAgent?: string | null;
    now?: Date;
  },
): Promise<SubmitPublicFormResult> {
  const now = input.now ?? new Date();
  const form = await prisma.publishedForm.findFirst({
    where: { slug: input.slug, status: "live" },
    select: {
      id: true,
      spaceId: true,
      title: true,
      successMessage: true,
      consentLabel: true,
      fields: true,
    },
  });
  if (!form) return { ok: false, status: 404, message: "Formulário não encontrado." };

  const ipHash = hashIp(input.ip);
  if (ipHash) {
    const recent = await prisma.publishedFormSubmission.count({
      where: { formId: form.id, ipHash, createdAt: { gte: new Date(now.getTime() - 60_000) } },
    });
    if (recent >= 3) {
      await prisma.publishedFormSubmission.create({
        data: {
          spaceId: form.spaceId,
          formId: form.id,
          status: "spam",
          reason: "rate_limit",
          payload: {},
          ipHash,
          userAgent: text(input.userAgent, 300) || null,
        },
      });
      return { ok: false, status: 429, message: "Muitas tentativas. Aguarde um minuto." };
    }
  }

  if (input.honeypot?.trim()) {
    await prisma.publishedFormSubmission.create({
      data: {
        spaceId: form.spaceId,
        formId: form.id,
        status: "spam",
        reason: "honeypot",
        payload: {},
        ipHash,
        userAgent: text(input.userAgent, 300) || null,
      },
    });
    return {
      ok: true,
      submissionId: "",
      spaceId: form.spaceId,
      message: form.successMessage || "Recebemos seu contato.",
    };
  }
  if (input.submittedAt && now.getTime() - input.submittedAt < 1500) {
    await prisma.publishedFormSubmission.create({
      data: {
        spaceId: form.spaceId,
        formId: form.id,
        status: "spam",
        reason: "too_fast",
        payload: {},
        ipHash,
        userAgent: text(input.userAgent, 300) || null,
      },
    });
    return {
      ok: true,
      submissionId: "",
      spaceId: form.spaceId,
      message: form.successMessage || "Recebemos seu contato.",
    };
  }

  const fields = asFields(form.fields);
  const values: Record<string, string> = {};
  for (const field of fields) {
    const raw = text(input.values[field.key], field.type === "textarea" ? 2000 : 300);
    if (field.required && !raw)
      return { ok: false, status: 400, message: `Campo obrigatório: ${field.label}.` };
    if (raw) values[field.key] = raw;
  }

  const name = values.name || values.nome || "";
  const email = normalizeEmail(values.email || values.e_mail);
  const company = values.company || values.empresa || values.companyName || "";
  const phone = values.phone || values.telefone || values.whatsapp || "";
  const role = values.role || values.cargo || "";
  const message = values.message || values.mensagem || "";

  if (!name) return { ok: false, status: 400, message: "Informe seu nome." };
  if (!email) return { ok: false, status: 400, message: "Informe um e-mail válido." };
  const domain = domainFromEmail(email);
  if (!company && !domain)
    return { ok: false, status: 400, message: "Informe a empresa ou use um e-mail corporativo." };
  if (!input.consent)
    return { ok: false, status: 400, message: "O consentimento LGPD é obrigatório." };

  const accountName = company || domain || "Empresa sem nome";
  const account = await createAccount(
    prisma,
    form.spaceId,
    { name: accountName, domain: domain ?? undefined, stage: "discovery" },
    {},
  );
  if (!account.ok) return { ok: false, status: 400, message: account.error };

  const accountRow = await prisma.targetAccount.findFirst({
    where: { id: account.value.id, spaceId: form.spaceId },
    select: { stage: true, archivedAt: true },
  });
  if (accountRow?.stage === "discarded") {
    const submission = await prisma.publishedFormSubmission.create({
      data: {
        spaceId: form.spaceId,
        formId: form.id,
        accountId: account.value.id,
        status: "rejected",
        reason: "account_discarded",
        payload: values as Prisma.InputJsonValue,
        consentAcceptedAt: now,
        consentKind: "form_capture",
        consentTermVersion: "2026-11-06.1",
        ipHash,
        userAgent: text(input.userAgent, 300) || null,
      },
      select: { id: true },
    });
    await prisma.targetInteraction
      .create({
        data: {
          spaceId: form.spaceId,
          accountId: account.value.id,
          kind: "note",
          channel: null,
          occurredAt: now,
          origin: "system",
          note: `Formulário "${form.title}" recebido, mas a conta está descartada. Submissão ${submission.id} não reabriu a conta.`,
        },
      })
      .catch(() => undefined);
    return {
      ok: true,
      submissionId: submission.id,
      spaceId: form.spaceId,
      message: form.successMessage || "Recebemos seu contato.",
    };
  }

  let contactId: string | null = null;
  const existingContact = await prisma.targetContact.findFirst({
    where: { spaceId: form.spaceId, accountId: account.value.id, email },
    select: { id: true },
  });
  if (existingContact) {
    contactId = existingContact.id;
    await prisma.targetContact
      .update({
        where: { id: existingContact.id },
        data: { ...(phone ? { phone } : {}), ...(role ? { role } : {}), ...(name ? { name } : {}) },
      })
      .catch(() => undefined);
  } else {
    const contact = await addContactToAccount(prisma, {
      spaceId: form.spaceId,
      accountId: account.value.id,
      name,
      role: role || undefined,
      email,
      phone: phone || undefined,
    });
    contactId = contact.id;
  }

  const submission = await prisma.publishedFormSubmission.create({
    data: {
      spaceId: form.spaceId,
      formId: form.id,
      accountId: account.value.id,
      contactId,
      status: "accepted",
      reason: null,
      payload: values as Prisma.InputJsonValue,
      consentAcceptedAt: now,
      consentKind: "form_capture",
      consentTermVersion: "2026-11-06.1",
      ipHash,
      userAgent: text(input.userAgent, 300) || null,
    },
    select: { id: true },
  });

  // Consent evidence is persisted on PublishedFormSubmission (consentAcceptedAt/kind/version).

  const note = [
    `Formulário "${form.title}" recebido.`,
    name ? `Nome: ${name}` : null,
    email ? `E-mail: ${email}` : null,
    company ? `Empresa: ${company}` : null,
    phone ? `Telefone: ${phone}` : null,
    role ? `Cargo: ${role}` : null,
    message ? `Mensagem: ${message}` : null,
    `Consentimento LGPD: form_capture 2026-11-06.1`,
    `Submissão: ${submission.id}`,
  ]
    .filter(Boolean)
    .join("\n");
  const interaction = await prisma.targetInteraction
    .create({
      data: {
        spaceId: form.spaceId,
        accountId: account.value.id,
        contactId,
        kind: "note",
        channel: email ? "email" : null,
        occurredAt: now,
        origin: "system",
        note: note.slice(0, 1000),
      },
      select: { id: true },
    })
    .catch(() => null);

  await emitFunnelEvent(prisma, {
    spaceId: form.spaceId,
    accountId: account.value.id,
    eventType: "form_submitted",
    factId: submission.id,
    payload: {
      submissionId: submission.id,
      formId: form.id,
      formName: form.title,
      contactId,
      summary: `Formulário ${form.title} enviado por ${name}`.slice(0, 500),
    },
    occurredAt: now.toISOString(),
  }).catch(() => undefined);

  if (interaction) {
    await createReplyNotices(prisma, {
      id: interaction.id,
      spaceId: form.spaceId,
      accountId: account.value.id,
      contactId,
    }).catch(() => undefined);
  }

  return {
    ok: true,
    submissionId: submission.id,
    spaceId: form.spaceId,
    message: form.successMessage || "Recebemos seu contato.",
  };
}

export function createFormSlug(): string {
  return randomBytes(12).toString("base64url");
}
