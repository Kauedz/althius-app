/**
 * A city as the Discovery filters name it. Across all of Brazil a city goes with its state, "São Paulo - SP", since many
 * names repeat between states; inside one state the name alone is enough. Both forms are read here.
 */
export function splitCityPlace(value: string): { name: string; state?: string } {
  const match = /^(.*\S)\s*[-–/]\s*([A-Za-z]{2})$/.exec(value.trim());
  return match?.[1] && match[2]
    ? { name: match[1].trim(), state: match[2].toUpperCase() }
    : { name: value.trim() };
}

export function cityPlaceLabel(name: string, state: string): string {
  return `${name} - ${state}`;
}
