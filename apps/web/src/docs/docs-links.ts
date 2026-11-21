import { createContext, useContext, useMemo } from "react";
import { DOCS_HOME } from "./nav";

/** Where the guide is mounted: the public `/docs`, or the help page inside the app. */
export const DocsBaseContext = createContext(DOCS_HOME);

export function docsLinks(base: string) {
  return {
    home: base,
    page: (section: string, page: string) => `${base}/${section}/${page}`,
    /** A guide link written as `/docs/...` in the pages, moved under this base; undefined for any other link. */
    local: (href: string) =>
      href === DOCS_HOME || href.startsWith(`${DOCS_HOME}/`)
        ? `${base}${href.slice(DOCS_HOME.length)}`
        : undefined,
  };
}

export function useDocsLinks() {
  const base = useContext(DocsBaseContext);
  return useMemo(() => docsLinks(base), [base]);
}
