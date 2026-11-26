import { CNAE_DIVISION_NAMES, CNAE_SUBCLASSES, formatCnae } from "@althius/contracts/cnae-catalog";

export type CnaeLevel = 1 | 2 | 3 | 4 | 5;

export interface CnaeNode {
  /** Node identifier: "S:A" for Section A, or 2/3/4/7-digit numeric prefix for levels 2..5. */
  id: string;
  level: CnaeLevel;
  codeDisplay: string;
  label: string;
  parentId: string | null;
  /** Valid 2..7-digit CNAE prefixes accepted by CompanyBaseFilterSchema. */
  prefixes: readonly string[];
}

export interface CnaeSectionDef {
  code: string;
  label: string;
  minDivision: number;
  maxDivision: number;
}

/** Official 21 IBGE CNAE 2.3 Sections (Nível 1). */
export const CNAE_SECTIONS: readonly CnaeSectionDef[] = [
  {
    code: "A",
    label: "Agricultura, pecuária, produção florestal, pesca e aquicultura",
    minDivision: 1,
    maxDivision: 3,
  },
  { code: "B", label: "Indústrias extrativas", minDivision: 5, maxDivision: 9 },
  { code: "C", label: "Indústrias de transformação", minDivision: 10, maxDivision: 33 },
  { code: "D", label: "Eletricidade e gás", minDivision: 35, maxDivision: 35 },
  {
    code: "E",
    label: "Água, esgoto, atividades de gestão de resíduos e descontaminação",
    minDivision: 36,
    maxDivision: 39,
  },
  { code: "F", label: "Construção", minDivision: 41, maxDivision: 43 },
  {
    code: "G",
    label: "Comércio; reparação de veículos automotores e motocicletas",
    minDivision: 45,
    maxDivision: 47,
  },
  { code: "H", label: "Transporte, armazenagem e correio", minDivision: 49, maxDivision: 53 },
  { code: "I", label: "Alojamento e alimentação", minDivision: 55, maxDivision: 56 },
  { code: "J", label: "Informação e comunicação", minDivision: 58, maxDivision: 63 },
  {
    code: "K",
    label: "Atividades financeiras, de seguros e serviços relacionados",
    minDivision: 64,
    maxDivision: 66,
  },
  { code: "L", label: "Atividades imobiliárias", minDivision: 68, maxDivision: 68 },
  {
    code: "M",
    label: "Atividades profissionais, científicas e técnicas",
    minDivision: 69,
    maxDivision: 75,
  },
  {
    code: "N",
    label: "Atividades administrativas e serviços complementares",
    minDivision: 77,
    maxDivision: 82,
  },
  {
    code: "O",
    label: "Administração pública, defesa e seguridade social",
    minDivision: 84,
    maxDivision: 84,
  },
  { code: "P", label: "Educação", minDivision: 85, maxDivision: 85 },
  { code: "Q", label: "Saúde humana e serviços sociais", minDivision: 86, maxDivision: 88 },
  { code: "R", label: "Artes, cultura, esporte e recreação", minDivision: 90, maxDivision: 93 },
  { code: "S", label: "Outras atividades de serviços", minDivision: 94, maxDivision: 96 },
  { code: "T", label: "Serviços domésticos", minDivision: 97, maxDivision: 97 },
  {
    code: "U",
    label: "Organismos internacionais e outras instituições extraterritoriais",
    minDivision: 99,
    maxDivision: 99,
  },
];

function sectionForDivision(division: string): CnaeSectionDef | undefined {
  const num = Number(division);
  return CNAE_SECTIONS.find((sec) => num >= sec.minDivision && num <= sec.maxDivision);
}

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export interface CnaeHierarchyIndex {
  sections: readonly CnaeNode[];
  childrenOf(parentId: string): readonly CnaeNode[];
  nodeById(id: string): CnaeNode | undefined;
  search(query: string, limit?: number): readonly CnaeNode[];
  expandToPrefixes(ids: readonly string[], maxPrefixes?: number): string[];
}

let cachedIndex: CnaeHierarchyIndex | null = null;

/**
 * Builds (and memoizes) the 5-level CNAE tree:
 * 1. Seção (A–U) -> 2. Divisão (2d) -> 3. Grupo (3d) -> 4. Classe (4d) -> 5. Subclasse (7d).
 */
export function getCnaeHierarchy(): CnaeHierarchyIndex {
  if (cachedIndex) return cachedIndex;

  const byId = new Map<string, CnaeNode>();
  const childrenMap = new Map<string, CnaeNode[]>();
  const searchable: Array<{ node: CnaeNode; folded: string; digits: string }> = [];

  const register = (node: CnaeNode) => {
    if (byId.has(node.id)) return;
    byId.set(node.id, node);
    if (node.parentId) {
      const list = childrenMap.get(node.parentId) ?? [];
      list.push(node);
      childrenMap.set(node.parentId, list);
    }
    searchable.push({
      node,
      folded: fold(`${node.codeDisplay} ${node.label}`),
      digits: node.codeDisplay.replace(/\D/g, ""),
    });
  };

  const divisionsBySection = new Map<string, string[]>();
  for (const division of Object.keys(CNAE_DIVISION_NAMES).sort()) {
    const sec = sectionForDivision(division);
    if (!sec) continue;
    const list = divisionsBySection.get(sec.code) ?? [];
    list.push(division);
    divisionsBySection.set(sec.code, list);
  }

  const sections: CnaeNode[] = [];
  for (const sec of CNAE_SECTIONS) {
    const divs = divisionsBySection.get(sec.code) ?? [];
    if (divs.length === 0) continue;
    const node: CnaeNode = {
      id: `S:${sec.code}`,
      level: 1,
      codeDisplay: `Seção ${sec.code}`,
      label: sec.label,
      parentId: null,
      prefixes: divs,
    };
    sections.push(node);
    register(node);
  }

  for (const [division, name] of Object.entries(CNAE_DIVISION_NAMES).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const sec = sectionForDivision(division);
    if (!sec) continue;
    register({
      id: division,
      level: 2,
      codeDisplay: division,
      label: name,
      parentId: `S:${sec.code}`,
      prefixes: [division],
    });
  }

  // Group (3 digits) and Class (4 digits) representative labels come from their first subclass,
  // while Subclass (7 digits) uses its exact official description.
  const firstByGroup = new Map<string, string>();
  const firstByClass = new Map<string, { code5: string; label: string }>();

  for (const sub of CNAE_SUBCLASSES) {
    const groupCode = sub.code.slice(0, 3);
    const classCode = sub.code.slice(0, 4);
    const classDisplay = `${sub.code.slice(0, 2)}.${sub.code.slice(2, 4)}-${sub.code.slice(4, 5)}`;
    if (!firstByGroup.has(groupCode)) {
      firstByGroup.set(groupCode, sub.description);
    }
    if (!firstByClass.has(classCode)) {
      firstByClass.set(classCode, { code5: classDisplay, label: sub.description });
    }
  }

  for (const [groupCode, sampleLabel] of firstByGroup) {
    const division = groupCode.slice(0, 2);
    register({
      id: groupCode,
      level: 3,
      codeDisplay: `${groupCode.slice(0, 2)}.${groupCode.slice(2, 3)}`,
      label: sampleLabel,
      parentId: division,
      prefixes: [groupCode],
    });
  }

  for (const [classCode, info] of firstByClass) {
    const groupCode = classCode.slice(0, 3);
    register({
      id: classCode,
      level: 4,
      codeDisplay: info.code5,
      label: info.label,
      parentId: groupCode,
      prefixes: [classCode],
    });
  }

  for (const sub of CNAE_SUBCLASSES) {
    const classCode = sub.code.slice(0, 4);
    register({
      id: sub.code,
      level: 5,
      codeDisplay: formatCnae(sub.code),
      label: sub.description,
      parentId: classCode,
      prefixes: [sub.code],
    });
  }

  cachedIndex = {
    sections,
    childrenOf: (parentId) => childrenMap.get(parentId) ?? [],
    nodeById: (id) => {
      if (byId.has(id)) return byId.get(id);
      const digits = id.replace(/\D/g, "");
      return byId.get(digits);
    },
    search(query, limit = 40) {
      const trimmed = query.trim();
      if (!trimmed) return sections;
      const digitsOnly = trimmed.replace(/[\s./-]/g, "");
      if (/^\d+$/.test(digitsOnly)) {
        return searchable
          .filter((entry) => entry.digits.startsWith(digitsOnly))
          .sort((a, b) => a.node.level - b.node.level)
          .slice(0, limit)
          .map((entry) => entry.node);
      }
      const words = fold(trimmed).split(/\s+/).filter(Boolean);
      if (words.length === 0) return sections;
      return searchable
        .filter((entry) => words.every((word) => entry.folded.includes(word)))
        .sort((a, b) => a.node.level - b.node.level)
        .slice(0, limit)
        .map((entry) => entry.node);
    },
    expandToPrefixes(ids, maxPrefixes = 25) {
      const out: string[] = [];
      const seen = new Set<string>();
      for (const rawId of ids) {
        const node = cachedIndex?.nodeById(rawId);
        const prefixes = node ? node.prefixes : [rawId.replace(/\D/g, "")];
        for (const prefix of prefixes) {
          if (prefix.length >= 2 && prefix.length <= 7 && !seen.has(prefix)) {
            seen.add(prefix);
            out.push(prefix);
            if (out.length >= maxPrefixes) return out;
          }
        }
      }
      return out;
    },
  };

  return cachedIndex;
}
