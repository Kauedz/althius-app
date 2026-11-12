import { cityPlaceLabel } from "@althius/contracts";
import { useEffect, useState } from "react";

type Cities = Record<string, string[]>;
let loaded: Promise<Cities> | undefined;

/** The cities of every state, read once when first asked for: the list is large, so it is its own file. */
const load = () => {
  loaded ??= import("./br-cities.json").then((module) => module.default as Cities);
  return loaded;
};

/** Every city of Brazil with its state, "São Paulo - SP", in alphabetical order: many names repeat between states. */
export function allCities(all: Cities): string[] {
  return Object.entries(all)
    .flatMap(([state, names]) => names.map((name) => cityPlaceLabel(name, state)))
    .sort((a, b) => a.localeCompare(b, "pt-BR"));
}

/**
 * The cities of a state, in alphabetical order, or every city of Brazil with its state when no state is chosen. Empty
 * until they are read.
 */
export function useCities(state: string): string[] {
  const [cities, setCities] = useState<string[]>([]);
  useEffect(() => {
    let current = true;
    void load().then((all) => {
      if (current) setCities(state ? (all[state] ?? []) : allCities(all));
    });
    return () => {
      current = false;
    };
  }, [state]);
  return cities;
}
