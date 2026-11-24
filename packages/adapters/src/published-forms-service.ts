import { randomBytes } from "node:crypto";
import type { PublishedForm, PublishedFormSubmission } from "@althius/contracts";
import { DEFAULT_PUBLISHED_FORM_FIELDS } from "@althius/contracts";
import type { Prisma, PrismaClient } from "@althius/db";

function formUrl(slug: string, apiUrl: string, origin?: string) {
  const base = (origin?.trim() || apiUrl).replace(/\/+$/, "");
  return `${base}/api/f/${encodeURIComponent(slug)}`;
}

function toDto(row: any, apiUrl: string, origin?: string): PublishedForm {
  const url = formUrl(row.slug, apiUrl, origin);
  return {
    id: row.id,
    spaceId: row.spaceId,
    pageId: row.pageId ?? null,
    slug: row.slug,
    title: row.title,
    description: row.description ?? null,
    submitLabel: row.submitLabel,
    successMessage: row.successMessage,
    consentLabel: row.consentLabel,
    privacyText: row.privacyText ?? null,
    fields: Array.isArray(row.fields) ? row.fields : DEFAULT_PUBLISHED_FORM_FIELDS,
    status: row.status === "unpublished" ? "unpublished" : "live",
    url,
    embedCode: `<iframe src="${url}" title="${String(row.title ?? "Formulário").replace(/"/g, "&quot;")}" style="width:100%;min-height:720px;border:0;" loading="lazy"></iframe>`,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listPublishedForms(
  prisma: PrismaClient,
  spaceId: string,
  apiUrl: string,
  origin?: string,
): Promise<PublishedForm[]> {
  const rows = await prisma.publishedForm.findMany({
    where: { spaceId },
    orderBy: [{ createdAt: "desc" }],
  });
  return rows.map((r) => toDto(r, apiUrl, origin));
}

export async function createPublishedForm(
  prisma: PrismaClient,
  input: {
    spaceId: string;
    createdById?: string;
    pageId?: string;
    title: string;
    description?: string;
    submitLabel?: string;
    successMessage?: string;
    consentLabel?: string;
    privacyText?: string;
    fields?: any[];
  },
  apiUrl: string,
  origin?: string,
): Promise<PublishedForm> {
  const slug = randomBytes(12).toString("base64url");
  const row = await prisma.publishedForm.create({
    data: {
      spaceId: input.spaceId,
      createdById: input.createdById ?? null,
      pageId: input.pageId ?? null,
      slug,
      title: input.title.trim().slice(0, 160),
      description: input.description?.trim() || null,
      submitLabel: input.submitLabel?.trim() || "Enviar",
      successMessage:
        input.successMessage?.trim() || "Recebemos seu contato. Em breve retornaremos.",
      consentLabel:
        input.consentLabel?.trim() || "Concordo em compartilhar meus dados para contato comercial.",
      privacyText: input.privacyText?.trim() || null,
      fields: (input.fields?.length
        ? input.fields
        : DEFAULT_PUBLISHED_FORM_FIELDS) as Prisma.InputJsonValue,
      status: "live",
    },
  });
  return toDto(row, apiUrl, origin);
}

export async function updatePublishedForm(
  prisma: PrismaClient,
  spaceId: string,
  input: any,
  apiUrl: string,
  origin?: string,
): Promise<PublishedForm> {
  const existing = await prisma.publishedForm.findFirst({ where: { id: input.id, spaceId } });
  if (!existing) throw new Error("Formulário não encontrado.");
  const row = await prisma.publishedForm.update({
    where: { id: existing.id },
    data: {
      ...(input.title !== undefined ? { title: input.title.trim().slice(0, 160) } : {}),
      ...(input.description !== undefined
        ? { description: input.description?.trim() || null }
        : {}),
      ...(input.submitLabel !== undefined
        ? { submitLabel: input.submitLabel?.trim() || "Enviar" }
        : {}),
      ...(input.successMessage !== undefined
        ? { successMessage: input.successMessage?.trim() || "Recebemos seu contato." }
        : {}),
      ...(input.consentLabel !== undefined
        ? {
            consentLabel:
              input.consentLabel?.trim() ||
              "Concordo em compartilhar meus dados para contato comercial.",
          }
        : {}),
      ...(input.privacyText !== undefined
        ? { privacyText: input.privacyText?.trim() || null }
        : {}),
      ...(input.fields !== undefined ? { fields: input.fields as Prisma.InputJsonValue } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.pageId !== undefined ? { pageId: input.pageId || null } : {}),
    },
  });
  return toDto(row, apiUrl, origin);
}

export async function listPublishedFormSubmissions(
  prisma: PrismaClient,
  spaceId: string,
  formId: string,
): Promise<PublishedFormSubmission[]> {
  const rows = await prisma.publishedFormSubmission.findMany({
    where: { spaceId, formId },
    orderBy: [{ createdAt: "desc" }],
    take: 100,
    include: { account: { select: { name: true } }, contact: { select: { name: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    formId: r.formId,
    accountId: r.accountId ?? null,
    contactId: r.contactId ?? null,
    status: r.status as "accepted" | "spam" | "rejected",
    reason: r.reason ?? null,
    payload:
      r.payload && typeof r.payload === "object" && !Array.isArray(r.payload)
        ? Object.fromEntries(
            Object.entries(r.payload as Record<string, unknown>).map(([k, v]) => [
              k,
              typeof v === "string" ? v : String(v ?? ""),
            ]),
          )
        : {},
    createdAt: r.createdAt.toISOString(),
    accountName: r.account?.name ?? null,
    contactName: r.contact?.name ?? null,
  }));
}
