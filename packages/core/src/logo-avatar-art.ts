/**
 * Orbe's silhouette: a closed cubic spline through twelve anchors, a domed head over narrower
 * shoulders. The head starts at y=13 so the antennas fit above it. No raster image is embedded.
 */
export const LOGO_BODY_PATH =
  "M50 13C59.767 13 69.533 14.835 77 20C84.467 25.165 89.633 33.662 91 42C92.367 50.338 89.933 58.519 86 64C82.067 69.481 76.633 72.262 79 77C81.367 81.738 91.533 88.435 88 96C84.467 103.565 67.233 112 50 112C32.767 112 15.533 103.565 12 96C8.467 88.435 18.633 81.738 21 77C23.367 72.262 17.933 69.481 14 64C10.067 58.519 7.633 50.338 9 42C10.367 33.662 15.533 25.165 23 20C30.467 14.835 40.233 13 50 13Z";

/** Two antenna stalks behind the head, mirrored around the centre line. */
export const LOGO_ANTENNA_PATHS = ["M42 15Q38 7 31 4", "M58 15Q62 7 69 4"] as const;

/** The bulbs at the stalk tips. */
export const LOGO_ANTENNA_BULBS = [
  { cx: 30, cy: 3.6, r: 3.4 },
  { cx: 70, cy: 3.6, r: 3.4 },
] as const;

/** Big almond eyes that slant outward and down; `tilt` is the left eye's angle, the right mirrors it. */
export const LOGO_EYE = {
  xs: [36, 64],
  cy: 44,
  rx: 7.5,
  ry: 10.5,
  tilt: 16,
  glint: { dx: -2.4, dy: -4.4, rx: 1.6, ry: 2.4 },
} as const;

export const LOGO_LEFT_HAND_PATH = "M-2 74C7 68 22 75 26 83C31 93 26 102 19 107H-2Z";
export const LOGO_RIGHT_HAND_PATH = "M102 73C92 68 78 75 74 83C69 93 74 102 81 107H102Z";

/** Shared vector paint palette for web SVG and react-native-svg. */
export function logoAvatarPaint(hex: string, originalOrange = false) {
  const full = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join("")}` : hex;
  const raw = originalOrange ? "#ff7b08" : full;
  const rgb = [1, 3, 5].map((i) => Number.parseInt(raw.slice(i, i + 2), 16));
  const shade = (factor: number) =>
    `#${rgb
      .map((v) =>
        Math.max(0, Math.min(255, Math.round(v * factor)))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")}`;
  return {
    base: shade(1),
    light: shade(1.12),
    mid: shade(1),
    shadow: shade(0.8),
    edge: shade(0.96),
    deep: shade(0.55),
    flank: originalOrange ? "#c14d08" : shade(0.58),
    contact: originalOrange ? "#961b00" : shade(0.42),
    rim: originalOrange
      ? "#fff1dc"
      : `#${rgb
          .map((v) =>
            Math.round(v + (255 - v) * 0.9)
              .toString(16)
              .padStart(2, "0"),
          )
          .join("")}`,
  };
}

/** Shared, directional surface lighting for web and native SVG bodies. */
export const LOGO_AVATAR_LIGHTING = {
  body: { cx: "57%", cy: "30%", r: "76%" },
  flank: {
    gradientUnits: "userSpaceOnUse",
    cx: 0,
    cy: 0,
    r: 1,
    gradientTransform: "matrix(45 0 0 44 0 32)",
  },
  crown: {
    gradientUnits: "userSpaceOnUse",
    cx: 0,
    cy: 0,
    r: 1,
    gradientTransform: "matrix(34 0 0 33 57 23.5)",
    peak: 0.28,
    shoulder: 0.12,
  },
  leftHand: { cx: "60%", cy: "35%", r: "76%" },
  rightHand: { cx: "40%", cy: "35%", r: "76%" },
  leftContact: {
    gradientUnits: "userSpaceOnUse",
    cx: 0,
    cy: 0,
    r: 1,
    gradientTransform: "matrix(7.5 0 0 17 24.5 91)",
  },
  rightContact: {
    gradientUnits: "userSpaceOnUse",
    cx: 0,
    cy: 0,
    r: 1,
    gradientTransform: "matrix(7.5 0 0 17 75.5 91)",
  },
  rimUpper: {
    gradientUnits: "userSpaceOnUse",
    cx: 0,
    cy: 0,
    r: 1.1,
    gradientTransform: "matrix(35.3494 0 0 45.3948 50.0193 49.4219)",
  },
  rimLeftTrim: {
    gradientUnits: "userSpaceOnUse",
    cx: 0,
    cy: 0,
    r: 1,
    gradientTransform: "matrix(8.4 0 0 10.5 36 19)",
  },
  rimLeft: {
    gradientUnits: "userSpaceOnUse",
    cx: 0,
    cy: 0,
    r: 1.1,
    gradientTransform: "matrix(66.2501 0 0 63.0879 -50 30.676)",
  },
  rimRight: {
    gradientUnits: "userSpaceOnUse",
    cx: 0,
    cy: 0,
    r: 1.1,
    gradientTransform: "matrix(66.2472 0 0 63.3467 150 30.5562)",
  },
  handLight: { leftPeak: 0.15, rightPeak: 0.24, radius: "62%" },
} as const;
