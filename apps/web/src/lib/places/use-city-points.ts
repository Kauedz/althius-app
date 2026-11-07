import { useEffect, useState } from "react";

type Points = Record<string, Record<string, number[]>>;
let loaded: Promise<Points> | undefined;

/** The coordinates of every Brazilian city, read once when first asked for: the file is large, so it is its own. */
const load = () => {
  loaded ??= import("./br-city-coords.json").then((module) => module.default as unknown as Points);
  return loaded;
};

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export type CityPoint = { latitude: number; longitude: number };

/**
 * Where a city is, from the city and the state. It answers nothing until the coordinates are read, and for a city it
 * does not know; a company with no point stays counted on its state.
 */
export function useCityPoints(): (
  city: string | undefined,
  state: string | undefined,
) => CityPoint | undefined {
  const [points, setPoints] = useState<Points | undefined>(undefined);
  useEffect(() => {
    let current = true;
    void load().then((all) => {
      if (current) setPoints(all);
    });
    return () => {
      current = false;
    };
  }, []);
  return (city, state) => {
    if (!points || !city || !state) return undefined;
    const found = points[state.toUpperCase()]?.[fold(city)];
    return found?.[0] !== undefined && found[1] !== undefined
      ? { latitude: found[0], longitude: found[1] }
      : undefined;
  };
}
