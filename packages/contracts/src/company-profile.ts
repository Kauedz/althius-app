// Contrato puro para interpretação, gravação e cálculo de completude do perfil da empresa (vault/company.md).

export const COMPANY_PROFILE_PATH = "vault/company.md";
export const COMPANY_LIST_NODES = [
  "icp",
  "persona",
  "product",
  "pains",
  "out_of_target",
  "ideal_companies",
  "buying_process",
  "complexity_matrix",
] as const;
export type CompanyListNode = (typeof COMPANY_LIST_NODES)[number];

export interface CompanyProfileItem {
  label?: string;
  text: string;
}

export interface CompanyProfile {
  name?: string;
  website?: string;
  sector?: string;
  nodes: Record<CompanyListNode, CompanyProfileItem[]>;
}

/** What the onboarding still lacks, deterministic: the model never grades its own completeness. */
export interface OnboardingProgress {
  percent: number; // 0-100, inteiro
  missing: Array<{ node: CompanyListNode | "website" | "sector"; have: number; need: number }>;
}

const NODE_HEADINGS: Record<CompanyListNode, string> = {
  icp: "ICP",
  persona: "Persona",
  product: "Produto",
  pains: "Dores",
  out_of_target: "Fora do alvo",
  ideal_companies: "Empresas ideais",
  buying_process: "Processo de compra",
  complexity_matrix: "Matriz de complexidade",
};

const HEADING_TO_NODE: Record<string, CompanyListNode> = {
  icp: "icp",
  persona: "persona",
  produto: "product",
  dores: "pains",
  "fora do alvo": "out_of_target",
  "empresas ideais": "ideal_companies",
  "processo de compra": "buying_process",
  "matriz de complexidade": "complexity_matrix",
};

const MAX_LABEL_LENGTH = 30;

const ONBOARDING_WEIGHTS: ReadonlyArray<{
  node: CompanyListNode | "website" | "sector";
  weight: number;
  need: number;
}> = [
  { node: "website", weight: 10, need: 1 },
  { node: "sector", weight: 10, need: 1 },
  { node: "product", weight: 15, need: 2 },
  { node: "icp", weight: 25, need: 4 },
  { node: "persona", weight: 15, need: 2 },
  { node: "pains", weight: 15, need: 2 },
  { node: "out_of_target", weight: 10, need: 2 },
];

export function emptyCompanyProfile(name?: string): CompanyProfile {
  const trimmedName = name?.trim();
  return {
    ...(trimmedName ? { name: trimmedName } : {}),
    nodes: {
      icp: [],
      persona: [],
      product: [],
      pains: [],
      out_of_target: [],
      ideal_companies: [],
      buying_process: [],
      complexity_matrix: [],
    },
  };
}

/** Interpreta uma linha de item (sem o prefixo `- `), separando rótulo de até 30 caracteres. */
export function parseCompanyProfileItem(rawItem: string): CompanyProfileItem | null {
  const raw = rawItem.trim();
  if (!raw) return null;
  const colonIdx = raw.indexOf(": ");
  if (colonIdx > 0) {
    const candidateLabel = raw.slice(0, colonIdx).trim();
    const restText = raw.slice(colonIdx + 2).trim();
    if (
      candidateLabel.length > 0 &&
      candidateLabel.length <= MAX_LABEL_LENGTH &&
      restText.length > 0
    ) {
      return { label: candidateLabel, text: restText };
    }
  }
  return { text: raw };
}

function formatItem(item: CompanyProfileItem): string | null {
  const text = item.text.trim();
  const label = item.label?.trim();
  if (!text && !label) return null;
  if (label && text) {
    return `- ${label}: ${text}`;
  }
  return `- ${text || label}`;
}

function normalizeItem(item: CompanyProfileItem): CompanyProfileItem | null {
  const formatted = formatItem(item);
  if (!formatted) return null;
  return parseCompanyProfileItem(formatted.slice(2));
}

function itemsEqual(a: readonly CompanyProfileItem[], b: readonly CompanyProfileItem[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const left = a[i]!;
    const right = b[i]!;
    if ((left.label ?? undefined) !== (right.label ?? undefined) || left.text !== right.text) {
      return false;
    }
  }
  return true;
}

function normalizeProfile(profile: CompanyProfile): CompanyProfile {
  const result = emptyCompanyProfile(profile.name);
  const website = profile.website?.trim();
  const sector = profile.sector?.trim();
  if (website) result.website = website;
  if (sector) result.sector = sector;
  for (const node of COMPANY_LIST_NODES) {
    const rawList = profile.nodes[node] ?? [];
    result.nodes[node] = rawList
      .map(normalizeItem)
      .filter((item): item is CompanyProfileItem => item !== null);
  }
  return result;
}

function profilesEqual(a: CompanyProfile, b: CompanyProfile): boolean {
  if ((a.name ?? undefined) !== (b.name ?? undefined)) return false;
  if ((a.website ?? undefined) !== (b.website ?? undefined)) return false;
  if ((a.sector ?? undefined) !== (b.sector ?? undefined)) return false;
  for (const node of COMPANY_LIST_NODES) {
    if (!itemsEqual(a.nodes[node], b.nodes[node])) return false;
  }
  return true;
}

function parseSectionItems(lines: readonly string[]): CompanyProfileItem[] {
  const items: CompanyProfileItem[] = [];
  for (const line of lines) {
    const bulletMatch = /^\s*-\s*(.*)$/.exec(line);
    if (!bulletMatch) continue;
    const parsed = parseCompanyProfileItem(bulletMatch[1] ?? "");
    if (parsed) items.push(parsed);
  }
  return items;
}

export function parseCompanyProfile(markdown: string): CompanyProfile {
  const normalized = markdown.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const profile = emptyCompanyProfile();

  let currentSection: CompanyListNode | "unknown" | null = null;

  for (const line of lines) {
    const sectionMatch = /^##(?!#)\s*(.*)$/.exec(line);
    if (sectionMatch) {
      const headingKey = (sectionMatch[1] ?? "").trim().toLowerCase();
      currentSection = HEADING_TO_NODE[headingKey] ?? "unknown";
      continue;
    }

    if (currentSection === null) {
      const titleMatch = /^#(?!#)\s*(.*)$/.exec(line);
      if (titleMatch) {
        if (profile.name === undefined) {
          const title = (titleMatch[1] ?? "").trim();
          if (title) profile.name = title;
        }
        continue;
      }

      const websiteMatch = /^\s*Website:\s*(.*)$/i.exec(line);
      if (websiteMatch) {
        const value = (websiteMatch[1] ?? "").trim();
        if (value) profile.website = value;
        continue;
      }

      const sectorMatch = /^\s*Setor:\s*(.*)$/i.exec(line);
      if (sectorMatch) {
        const value = (sectorMatch[1] ?? "").trim();
        if (value) profile.sector = value;
        continue;
      }
      continue;
    }

    if (currentSection !== "unknown") {
      const bulletMatch = /^\s*-\s*(.*)$/.exec(line);
      if (bulletMatch) {
        const item = parseCompanyProfileItem(bulletMatch[1] ?? "");
        if (item) {
          profile.nodes[currentSection].push(item);
        }
      }
    }
  }

  return profile;
}

/** Writes the profile back into `markdown`, keeping every part the profile does not describe. */
export function writeCompanyProfile(markdown: string, profile: CompanyProfile): string {
  const want = normalizeProfile(profile);
  const current = parseCompanyProfile(markdown);

  if (profilesEqual(current, want)) {
    return markdown;
  }

  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  const normalized = markdown.replace(/\r\n/g, "\n");

  // Caso o documento original esteja em branco, gera o markdown canônico.
  if (normalized.trim() === "") {
    const blocks: string[] = [];
    if (want.name) {
      blocks.push(`# ${want.name}`);
    }
    const metaLines: string[] = [];
    if (want.website) metaLines.push(`Website: ${want.website}`);
    if (want.sector) metaLines.push(`Setor: ${want.sector}`);
    if (metaLines.length > 0) {
      blocks.push(metaLines.join("\n"));
    }
    for (const node of COMPANY_LIST_NODES) {
      const items = want.nodes[node];
      if (items.length > 0) {
        const lines = [`## ${NODE_HEADINGS[node]}`, ...items.map((item) => formatItem(item)!)];
        blocks.push(lines.join("\n"));
      }
    }
    return blocks.join("\n\n").replace(/\n/g, eol);
  }

  const rawLines = normalized.split("\n");
  const preambleLines: string[] = [];
  const sections: Array<{
    headingLine: string;
    node: CompanyListNode | null;
    bodyLines: string[];
  }> = [];

  let activeSection: {
    headingLine: string;
    node: CompanyListNode | null;
    bodyLines: string[];
  } | null = null;

  for (const line of rawLines) {
    const sectionMatch = /^##(?!#)\s*(.*)$/.exec(line);
    if (sectionMatch) {
      if (activeSection) sections.push(activeSection);
      const headingKey = (sectionMatch[1] ?? "").trim().toLowerCase();
      activeSection = {
        headingLine: line,
        node: HEADING_TO_NODE[headingKey] ?? null,
        bodyLines: [],
      };
    } else if (activeSection) {
      activeSection.bodyLines.push(line);
    } else {
      preambleLines.push(line);
    }
  }
  if (activeSection) sections.push(activeSection);

  // Atualiza # Título no preâmbulo
  const titleIdx = preambleLines.findIndex((line) => /^#(?!#)\s*/.test(line));
  if (want.name) {
    if (titleIdx >= 0) {
      if (current.name !== want.name) {
        preambleLines[titleIdx] = `# ${want.name}`;
      }
    } else {
      if (preambleLines.length > 0 && preambleLines[0]?.trim() !== "") {
        preambleLines.unshift(`# ${want.name}`, "");
      } else {
        preambleLines.unshift(`# ${want.name}`);
      }
    }
  } else if (titleIdx >= 0) {
    preambleLines.splice(titleIdx, 1);
  }

  // Atualiza Website: no preâmbulo
  const webIdx = preambleLines.findIndex((line) => /^\s*Website:\s*/i.test(line));
  if (want.website) {
    if (webIdx >= 0) {
      if (current.website !== want.website) {
        preambleLines[webIdx] = `Website: ${want.website}`;
      }
    } else {
      const secIdx = preambleLines.findIndex((line) => /^\s*Setor:\s*/i.test(line));
      if (secIdx >= 0) {
        preambleLines.splice(secIdx, 0, `Website: ${want.website}`);
      } else {
        const currentTitleIdx = preambleLines.findIndex((line) => /^#(?!#)\s*/.test(line));
        if (currentTitleIdx >= 0) {
          const afterTitle = currentTitleIdx + 1;
          if (preambleLines[afterTitle] === "") {
            preambleLines.splice(afterTitle + 1, 0, `Website: ${want.website}`);
          } else {
            preambleLines.splice(afterTitle, 0, "", `Website: ${want.website}`);
          }
        } else {
          preambleLines.unshift(`Website: ${want.website}`);
        }
      }
    }
  } else if (webIdx >= 0) {
    preambleLines.splice(webIdx, 1);
  }

  // Atualiza Setor: no preâmbulo
  const secIdx = preambleLines.findIndex((line) => /^\s*Setor:\s*/i.test(line));
  if (want.sector) {
    if (secIdx >= 0) {
      if (current.sector !== want.sector) {
        preambleLines[secIdx] = `Setor: ${want.sector}`;
      }
    } else {
      const currentWebIdx = preambleLines.findIndex((line) => /^\s*Website:\s*/i.test(line));
      if (currentWebIdx >= 0) {
        preambleLines.splice(currentWebIdx + 1, 0, `Setor: ${want.sector}`);
      } else {
        const currentTitleIdx = preambleLines.findIndex((line) => /^#(?!#)\s*/.test(line));
        if (currentTitleIdx >= 0) {
          const afterTitle = currentTitleIdx + 1;
          if (preambleLines[afterTitle] === "") {
            preambleLines.splice(afterTitle + 1, 0, `Setor: ${want.sector}`);
          } else {
            preambleLines.splice(afterTitle, 0, "", `Setor: ${want.sector}`);
          }
        } else {
          preambleLines.unshift(`Setor: ${want.sector}`);
        }
      }
    }
  } else if (secIdx >= 0) {
    preambleLines.splice(secIdx, 1);
  }

  const seenNodes = new Set<CompanyListNode>();
  const updatedSectionLines: string[][] = [];

  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i]!;
    if (sec.node === null) {
      updatedSectionLines.push([sec.headingLine, ...sec.bodyLines]);
      continue;
    }

    seenNodes.add(sec.node);
    const existingItems = parseSectionItems(sec.bodyLines);
    const targetItems = want.nodes[sec.node];

    if (itemsEqual(existingItems, targetItems)) {
      updatedSectionLines.push([sec.headingLine, ...sec.bodyLines]);
      continue;
    }

    // Preserva linhas em branco ao final da seção para manter o espaçamento entre seções
    let trailingBlankCount = 0;
    for (let j = sec.bodyLines.length - 1; j >= 0; j--) {
      if (sec.bodyLines[j]?.trim() === "") {
        trailingBlankCount++;
      } else {
        break;
      }
    }
    if (trailingBlankCount === 0 && i < sections.length - 1) {
      trailingBlankCount = 1;
    }

    const formattedItems = targetItems
      .map(formatItem)
      .filter((line): line is string => line !== null);
    const trailingBlanks = Array.from({ length: trailingBlankCount }, () => "");
    updatedSectionLines.push([sec.headingLine, ...formattedItems, ...trailingBlanks]);
  }

  // Adiciona seções novas que não existiam no documento mas possuem itens
  for (const node of COMPANY_LIST_NODES) {
    if (seenNodes.has(node)) continue;
    const targetItems = want.nodes[node];
    if (targetItems.length === 0) continue;

    if (updatedSectionLines.length > 0) {
      const prevSection = updatedSectionLines[updatedSectionLines.length - 1]!;
      if (prevSection.length > 0 && prevSection[prevSection.length - 1]?.trim() !== "") {
        prevSection.push("");
      }
    } else if (preambleLines.length > 0 && preambleLines[preambleLines.length - 1]?.trim() !== "") {
      preambleLines.push("");
    }

    const formattedItems = targetItems
      .map(formatItem)
      .filter((line): line is string => line !== null);
    updatedSectionLines.push([`## ${NODE_HEADINGS[node]}`, ...formattedItems]);
  }

  // Se havia preâmbulo com conteúdo e seções logo em seguida, garante separação se preâmbulo mudou
  if (
    preambleLines.some((l) => l.trim() !== "") &&
    updatedSectionLines.length > 0 &&
    preambleLines[preambleLines.length - 1]?.trim() !== ""
  ) {
    preambleLines.push("");
  }

  const outputLines = [
    ...(preambleLines.length === 1 && preambleLines[0] === "" && updatedSectionLines.length > 0
      ? []
      : preambleLines),
    ...updatedSectionLines.flat(),
  ];

  return outputLines.join(eol);
}

export function onboardingProgress(profile: CompanyProfile): OnboardingProgress {
  let score = 0;
  const missing: OnboardingProgress["missing"] = [];

  for (const entry of ONBOARDING_WEIGHTS) {
    let have = 0;
    if (entry.node === "website") {
      have = profile.website?.trim() ? 1 : 0;
    } else if (entry.node === "sector") {
      have = profile.sector?.trim() ? 1 : 0;
    } else {
      const list = profile.nodes[entry.node] ?? [];
      have = list.filter((item) => Boolean(item.text.trim() || item.label?.trim())).length;
    }

    score += entry.weight * Math.min(have / entry.need, 1);
    if (have < entry.need) {
      missing.push({ node: entry.node, have, need: entry.need });
    }
  }

  return {
    percent: Math.round(score),
    missing,
  };
}
