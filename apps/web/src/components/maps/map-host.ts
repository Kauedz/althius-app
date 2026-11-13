/** Where the map's styles and tiles come from: OpenFreeMap, free, with no key, built on OpenStreetMap. */
export const MAP_HOST = "https://tiles.openfreemap.org";

/**
 * Opens the connection to the map's host before the map asks for anything, so the style and tiles do not wait for the
 * handshake once the map's code has loaded. Does nothing when the page already holds one.
 */
export function preconnectMapHost(): void {
  if (typeof document === "undefined") return;
  if (document.head.querySelector(`link[rel="preconnect"][href="${MAP_HOST}"]`)) return;
  const link = document.createElement("link");
  link.rel = "preconnect";
  link.href = MAP_HOST;
  link.crossOrigin = "anonymous";
  document.head.append(link);
}
