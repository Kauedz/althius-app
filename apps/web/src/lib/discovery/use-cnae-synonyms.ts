import { useEffect, useState } from "react";

export type CnaeSynonymsModule = typeof import("@althius/contracts/cnae-synonyms");

let cachedModule: CnaeSynonymsModule | null = null;
const loadPromise = import("@althius/contracts/cnae-synonyms").then((module) => {
  cachedModule = module;
  return module;
});

export type UseCnaeSynonymsResult = {
  data: CnaeSynonymsModule | null;
  loading: boolean;
  error: Error | null;
};

/**
 * Loads the guided CNAE activities and pt-BR synonym index on demand, keeping initial bundle lean.
 */
export function useCnaeSynonyms(): UseCnaeSynonymsResult {
  const [data, setData] = useState<CnaeSynonymsModule | null>(() => cachedModule);
  const [loading, setLoading] = useState(() => !cachedModule);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let current = true;
    if (cachedModule) {
      setData(cachedModule);
      setLoading(false);
      return;
    }
    loadPromise
      .then((module) => {
        if (current) {
          setData(module);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (current) {
          setError(err instanceof Error ? err : new Error(String(err)));
          setLoading(false);
        }
      });

    return () => {
      current = false;
    };
  }, []);

  return { data, loading, error };
}
