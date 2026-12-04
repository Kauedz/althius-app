// Pós-processa só os .d.ts GERADOS (pasta types/): acrescenta ".js" aos imports relativos sem extensão, porque quem
// consome o pacote com moduleResolution NodeNext exige extensão. O código-fonte clonado do OpenBot não é alterado.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const roots = process.argv.slice(2);
const pattern = /(\bfrom\s*|\bimport\s*\(\s*)(["'])(\.\.?\/[^"']+)\2/g;

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (full.endsWith(".d.ts")) fix(full);
  }
}

function fix(file) {
  const before = readFileSync(file, "utf8");
  const after = before.replace(pattern, (match, lead, quote, spec) => {
    if (/\.(js|mjs|cjs|json)$/.test(spec)) return match;
    const base = path.resolve(path.dirname(file), spec);
    const target = spec.endsWith(".ts") ? `${spec.slice(0, -3)}.js` : `${spec}.js`;
    const resolved = spec.endsWith(".ts") ? `${base.slice(0, -3)}.d.ts` : `${base}.d.ts`;
    try {
      if (!statSync(resolved).isFile()) return match;
    } catch {
      return match;
    }
    return `${lead}${quote}${target}${quote}`;
  });
  if (after !== before) writeFileSync(file, after);
}

for (const root of roots) walk(path.resolve(root));
