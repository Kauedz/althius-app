import { useEffect, useState } from "react";

export type CnaeCatalog = typeof import("@althius/contracts/cnae-catalog");

/** The CNAE list, read only when it is needed: it is the whole of the Federal Revenue's list. */
export function useCnaeCatalog(): CnaeCatalog | null {
  const [catalog, setCatalog] = useState<CnaeCatalog | null>(null);
  useEffect(() => {
    let current = true;
    void import("@althius/contracts/cnae-catalog").then((loaded) => {
      if (current) setCatalog(loaded);
    });
    return () => {
      current = false;
    };
  }, []);
  return catalog;
}
