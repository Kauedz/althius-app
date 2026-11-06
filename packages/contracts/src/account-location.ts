import { z } from "zod";
import type { CompanyRegistry } from "./accounts.js";

/** Where the company is. Every part is optional: a company with no address is still a lead and is never dropped. */
export const AccountLocationSchema = z.object({
  street: z.string().trim().max(200).optional(),
  number: z.string().trim().max(30).optional(),
  complement: z.string().trim().max(100).optional(),
  district: z.string().trim().max(100).optional(),
  city: z.string().trim().max(100).optional(),
  /** The two-letter state code (UF) in Brazil. */
  state: z.string().trim().max(40).optional(),
  /** The CEP, digits only. */
  postalCode: z
    .string()
    .regex(/^\d{8}$/)
    .optional(),
  /** ISO 3166-1 alpha-2. */
  country: z.string().trim().length(2).default("BR"),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  /** Where the address came from, so an automatic lookup never overwrites what a person typed. */
  source: z.enum(["registry", "postal_code", "manual"]).default("manual"),
});
export type AccountLocation = z.infer<typeof AccountLocationSchema>;

/** What a person can type; the source and the coordinates are ours. */
export const AccountLocationInput = z.object({
  street: z.string().trim().max(200).optional(),
  number: z.string().trim().max(30).optional(),
  complement: z.string().trim().max(100).optional(),
  district: z.string().trim().max(100).optional(),
  city: z.string().trim().max(100).optional(),
  state: z.string().trim().max(40).optional(),
  postalCode: z.string().trim().max(20).optional(),
  country: z.string().trim().length(2).optional(),
});
export type AccountLocationInput = z.infer<typeof AccountLocationInput>;

/** The CEP as eight digits, or null when what was typed is not one. */
export function normalizePostalCode(value: string | undefined | null): string | null {
  const digits = (value ?? "").replace(/\D/g, "");
  return digits.length === 8 ? digits : null;
}

/** 01310100 as 01310-100. */
export function formatPostalCode(digits: string): string {
  return digits.length === 8 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
}

/** The address as the lines a person reads: street and number, district, city and state, CEP, country. */
export function locationLines(location: AccountLocation): string[] {
  const street = [location.street, location.number].filter(Boolean).join(", ");
  const first = [street, location.complement].filter(Boolean).join(" · ");
  const place = [location.city, location.state].filter(Boolean).join(" - ");
  return [
    first,
    location.district ?? "",
    place,
    location.postalCode ? formatPostalCode(location.postalCode) : "",
    location.country,
  ].filter(Boolean);
}

/** The address on one line, which is what a map app searches for. */
export function locationQuery(location: AccountLocation): string {
  const street = [location.street, location.number].filter(Boolean).join(" ");
  return [
    street,
    location.district,
    location.city,
    location.state,
    location.postalCode ? formatPostalCode(location.postalCode) : undefined,
    location.country,
  ]
    .filter(Boolean)
    .join(", ");
}

export type MapApp = "google" | "apple" | "waze";

/** Whether there is enough to point a map at: a point, or at least a city or a CEP. */
export function hasMappableLocation(location: AccountLocation | null | undefined): boolean {
  if (!location) return false;
  return (
    (location.latitude !== undefined && location.longitude !== undefined) ||
    Boolean(location.postalCode || location.city || location.street)
  );
}

/** A link that opens the place in a map app. Public URL schemes: no key and nothing loaded from a third party. */
export function mapUrl(location: AccountLocation, app: MapApp): string {
  // The address text is more faithful than a coordinate a lookup guessed, so a point is used only without any text.
  const hasText = Boolean(location.street || location.city || location.postalCode);
  const point =
    !hasText && location.latitude !== undefined && location.longitude !== undefined
      ? `${location.latitude},${location.longitude}`
      : null;
  const query = encodeURIComponent(locationQuery(location));
  switch (app) {
    case "google":
      return `https://www.google.com/maps/search/?api=1&query=${point ?? query}`;
    case "apple":
      return `https://maps.apple.com/?q=${point ?? query}`;
    case "waze":
      return point
        ? `https://waze.com/ul?ll=${point}&navigate=yes`
        : `https://waze.com/ul?q=${query}&navigate=yes`;
  }
}

/** Keeps what a person typed over what a lookup found: a lookup only fills the parts that are empty. */
export function mergeLocation(
  current: AccountLocation | null,
  found: Partial<AccountLocation>,
): AccountLocation {
  const filled = Object.fromEntries(
    Object.entries(found).filter(([, value]) => value !== undefined && value !== ""),
  ) as Partial<AccountLocation>;
  if (!current) return AccountLocationSchema.parse(filled);
  const kept = Object.fromEntries(
    Object.entries(current).filter(([, value]) => value !== undefined && value !== ""),
  ) as Partial<AccountLocation>;
  return AccountLocationSchema.parse({ ...filled, ...kept });
}

/** The address the company registry holds for the CNPJ, or null when it holds none. */
export function locationFromRegistry(registry: CompanyRegistry): Partial<AccountLocation> | null {
  const found: Partial<AccountLocation> = {
    ...(registry.street ? { street: registry.street } : {}),
    ...(registry.number ? { number: registry.number } : {}),
    ...(registry.complement ? { complement: registry.complement } : {}),
    ...(registry.district ? { district: registry.district } : {}),
    ...(registry.city ? { city: registry.city } : {}),
    ...(registry.state ? { state: registry.state } : {}),
    ...(normalizePostalCode(registry.postalCode)
      ? { postalCode: normalizePostalCode(registry.postalCode) as string }
      : {}),
  };
  return Object.keys(found).length > 0 ? { ...found, country: "BR", source: "registry" } : null;
}
