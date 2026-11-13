import type { Candidate } from "@althius/contracts";
import { useMemo } from "react";
import type { StreetPin } from "../../components/maps/street-map";
import { useCityPoints } from "../../lib/places/use-city-points";

/**
 * Where each company sits: its exact point when its address gave one, otherwise the middle of its city. Companies of
 * one city with no exact point would sit on top of each other, so they are spread a little apart.
 *
 * Kept apart from the map itself so the screen can know the pins without loading the map library, which only comes
 * when the map is shown.
 */
export function usePins(candidates: Candidate[]): {
  pins: StreetPin[];
  pinned: ReadonlySet<string>;
} {
  const cityPoint = useCityPoints();
  return useMemo(() => {
    const seen = new Map<string, number>();
    const pins = candidates.flatMap((candidate): StreetPin[] => {
      const { latitude, longitude, city, state } = candidate.location ?? {};
      if (latitude !== undefined && longitude !== undefined) {
        return [{ id: candidate.id, latitude, longitude, label: candidate.name }];
      }
      const point = cityPoint(city, state);
      if (!point) return [];
      const key = `${point.latitude},${point.longitude}`;
      const index = seen.get(key) ?? 0;
      seen.set(key, index + 1);
      const angle = index * 2.4;
      const spread = index === 0 ? 0 : 0.004 * Math.sqrt(index);
      return [
        {
          id: candidate.id,
          latitude: point.latitude + Math.sin(angle) * spread,
          longitude: point.longitude + Math.cos(angle) * spread,
          label: candidate.name,
        },
      ];
    });
    return { pins, pinned: new Set(pins.map((pin) => pin.id)) };
  }, [candidates, cityPoint]);
}
