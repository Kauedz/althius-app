import { useEffect, useState } from "react";

type Cities = Record<string, string[]>;
let loaded: Promise<Cities> | undefined;

/** The cities of every state, read once when first asked for: the list is large, so it is its own file. */
const load = () => {
  loaded ??= import("./br-cities.json").then((module) => module.default as Cities);
  return loaded;
};

/** The cities of a state, in alphabetical order; empty until they are read, and for no state. */
export function useCities(state: string): string[] {
  const [cities, setCities] = useState<string[]>([]);
  useEffect(() => {
    let current = true;
    if (!state) {
      setCities([]);
      return;
    }
    void load().then((all) => {
      if (current) setCities(all[state] ?? []);
    });
    return () => {
      current = false;
    };
  }, [state]);
  return cities;
}
