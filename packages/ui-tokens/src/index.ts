export const APPEARANCE_PREFERENCES = ["system", "light", "dark"] as const;

export type AppearancePreference = (typeof APPEARANCE_PREFERENCES)[number];

export type ResolvedAppearance = "light" | "dark";

export const UI_APPEARANCE_STORAGE_KEY = "althius.uiAppearance";

/**
 * Semantic palette shared by web, Electron, and Expo. Names follow the shadcn
 * convention so the same slot means the same thing on every surface: a `border`
 * is always a border and never a fill.
 */
export type ColorTokens = {
  background: string;
  /** Modals: a step lighter than the page so they read as raised above it. */
  dialog: string;
  foreground: string;
  card: string;
  cardForeground: string;
  popover: string;
  popoverForeground: string;
  /** Fill and hairline where native Liquid Glass is unavailable (Android, iOS before 26). */
  glassFill: string;
  glassStroke: string;
  primary: string;
  primaryForeground: string;
  secondary: string;
  secondaryForeground: string;
  chatUser: string;
  /** White in both themes: the user bubble is a solid fill (light grey in dark, near-black in light). */
  chatUserForeground: string;
  muted: string;
  mutedForeground: string;
  /** Tertiary text: placeholders, list markers, quote bars, timestamps. */
  faintForeground: string;
  accent: string;
  accentForeground: string;
  /** Destructive text and outlines. */
  destructive: string;
  /** Solid destructive fill (Hang up, a filled Delete); its text is `destructiveForeground`. */
  destructiveFill: string;
  destructiveForeground: string;
  border: string;
  input: string;
  ring: string;
  sidebar: string;
  sidebarForeground: string;
  sidebarBorder: string;
  sidebarAccent: string;
  sidebarAccentForeground: string;
  link: string;
  /** Backing behind a link's site icon. White in both themes so dark logos stay visible on any bubble. */
  faviconPlate: string;
  success: string;
  warning: string;
  statusWorking: string;
  /** Unread dot. The one blue in the inbox, in both themes. */
  unread: string;
  /** Working dot on a busy bot's avatar. The one green, in both themes. */
  workingDot: string;
  overlay: string;
  scrollbar: string;
  scrollbarHover: string;
};

export const darkTokens = {
  background: "#141414",
  dialog: "#1E1E1E",
  foreground: "#FFFFFF",
  card: "#202020",
  cardForeground: "#FFFFFF",
  popover: "#202020",
  popoverForeground: "#FFFFFF",
  glassFill: "#2C2C2E",
  glassStroke: "#FCFCFC26",
  primary: "#FFFFFF",
  primaryForeground: "#000000",
  secondary: "#7676803D",
  secondaryForeground: "#FFFFFF",
  chatUser: "#5C5C5C",
  chatUserForeground: "#FFFFFF",
  muted: "#202020",
  mutedForeground: "#EBEBF599",
  faintForeground: "#EBEBF573",
  accent: "#78788052",
  accentForeground: "#FFFFFF",
  destructive: "#FF9592",
  destructiveFill: "#E5484D",
  destructiveForeground: "#FFFFFF",
  border: "#FCFCFC14",
  input: "#54545899",
  ring: "#3B82F6",
  sidebar: "#1E1E1E",
  sidebarForeground: "#FFFFFF",
  sidebarBorder: "#FCFCFC14",
  sidebarAccent: "#2B2B2E",
  sidebarAccentForeground: "#FFFFFF",
  link: "#459FFE",
  faviconPlate: "#FFFFFF",
  success: "#3FA266",
  warning: "#DB941E",
  statusWorking: "#459FFE",
  unread: "#006CEB",
  workingDot: "#3FA266",
  overlay: "rgba(0, 0, 0, 0.28)",
  scrollbar: "#1E2026",
  scrollbarHover: "#2E313A",
} as const satisfies ColorTokens;

export const lightTokens = {
  background: "#FCFCFC",
  dialog: "#FFFFFF",
  foreground: "#000000",
  card: "#EFEFEF",
  cardForeground: "#000000",
  popover: "#FFFFFF",
  popoverForeground: "#000000",
  glassFill: "#FFFFFF",
  glassStroke: "#14141416",
  primary: "#000000",
  primaryForeground: "#FFFFFF",
  secondary: "#7676801F",
  secondaryForeground: "#000000",
  chatUser: "#0B0B0B",
  chatUserForeground: "#FFFFFF",
  muted: "#F2F2F1",
  mutedForeground: "#3C3C43B3",
  faintForeground: "#3C3C4394",
  accent: "#78788029",
  accentForeground: "#000000",
  destructive: "#CE2C31",
  destructiveFill: "#E5484D",
  destructiveForeground: "#FFFFFF",
  border: "#14141414",
  input: "#3C3C434A",
  ring: "#6C6C70",
  sidebar: "#F7F7F7",
  sidebarForeground: "#000000",
  sidebarBorder: "#14141414",
  sidebarAccent: "#FFFFFF",
  sidebarAccentForeground: "#000000",
  link: "#0C64C1",
  faviconPlate: "#FFFFFF",
  success: "#007041",
  warning: "#885A07",
  statusWorking: "#0C64C1",
  unread: "#006CEB",
  workingDot: "#3FA266",
  overlay: "rgba(0, 0, 0, 0.19)",
  scrollbar: "#C8C8C4",
  scrollbarHover: "#A8A8A4",
} as const satisfies ColorTokens;

/** Web and Electron only: the primary fill's hover and disabled states. Mobile has no hover. */
export type WebColorTokens = ColorTokens & {
  primaryHover: string;
  primaryDisabled: string;
  /** The brand's warm end, where the primary gradient on titles ends. */
  brandWarm: string;
  graphIcp: string;
  graphPersona: string;
  graphSector: string;
  graphWebsite: string;
  graphProduct: string;
  graphOut: string;
  graphPains: string;
  graphIdeal: string;
  graphBuyingProcess: string;
  graphComplexity: string;
  stageDiscovery: string;
  stageHot: string;
  stageFit: string;
  stageReachingOut: string;
  stageReplied: string;
  stageMeeting: string;
  stageNoShow: string;
  /** Floating surface for popovers, menus and dialogs. */
  panel: string;
  /** Subtle elevated fill for active nav/sidebar items. */
  raised: string;
  /** Subtle 8% hairline divider where adjacent panels meet. */
  edge: string;
  stageInCrm: string;
  stageDiscarded: string;
  stageWon: string;
};

/**
 * Web and Electron values for the tokens they draw differently from the palettes above, which
 * follow the iOS system design for mobile. Mobile reads `darkTokens` / `lightTokens`; web reads
 * `tokens.css`, rendered from these merged palettes. Surfaces are opaque; text, borders, hover
 * and selection are the ink at an opacity, so they read the same on every surface.
 */
export const webDarkOverrides = {
  background: "#131313",
  dialog: "#212121",
  foreground: "#F4F4F4",
  card: "#212121",
  cardForeground: "#F4F4F4",
  popover: "#212121",
  popoverForeground: "#F4F4F4",
  primary: "#F7054F",
  primaryHover: "#D9044A",
  primaryDisabled: "#F7054F40",
  primaryForeground: "#131313",
  secondary: "#F4F4F40F",
  secondaryForeground: "#F4F4F4",
  chatUser: "#353535",
  chatUserForeground: "#F4F4F4",
  muted: "#212121",
  mutedForeground: "#8E8E8E",
  faintForeground: "#7E7E7E",
  accent: "#F4F4F40F",
  accentForeground: "#F4F4F4",
  destructive: "#EA6A5C",
  destructiveFill: "#C0392B",
  destructiveForeground: "#F4F4F4",
  border: "#353535",
  input: "#353535",
  ring: "#F7054F",
  sidebar: "#131313",
  sidebarForeground: "#F4F4F4",
  sidebarBorder: "#353535",
  sidebarAccent: "#212121",
  sidebarAccentForeground: "#F4F4F4",
  link: "#FF3D7A",
  success: "#3FA878",
  warning: "#C79A1F",
  statusWorking: "#FF3D7A",
  unread: "#F7054F",
  workingDot: "#3FA878",
  brandWarm: "#FD6D1F",
  graphIcp: "#A78BFA",
  graphPersona: "#7DD3FC",
  graphSector: "#2DD4BF",
  graphWebsite: "#9CA3AF",
  graphProduct: "#F4F4F4",
  graphOut: "#D1D5DB",
  graphPains: "#FB7185",
  graphIdeal: "#FBBF24",
  graphBuyingProcess: "#38BDF8",
  graphComplexity: "#F472B6",
  stageDiscovery: "#9CA3AF",
  stageHot: "#FB923C",
  stageFit: "#2DD4BF",
  stageReachingOut: "#FBBF24",
  stageReplied: "#60A5FA",
  stageMeeting: "#A78BFA",
  stageNoShow: "#F472B6",
  stageInCrm: "#34D399",
  stageDiscarded: "#F87171",
  stageWon: "#4ADE80",
  overlay: "#000000B2",
  scrollbar: "#F4F4F438",
  scrollbarHover: "#F4F4F480",
  panel: "#212121",
  raised: "#35353566",
  edge: "#F4F4F414",
} as const satisfies Partial<WebColorTokens>;

export const webLightOverrides = {
  background: "#F4F4F4",
  dialog: "#FFFFFF",
  foreground: "#131313",
  card: "#FFFFFF",
  cardForeground: "#131313",
  popover: "#FFFFFF",
  popoverForeground: "#131313",
  primary: "#F7054F",
  primaryHover: "#D9044A",
  primaryDisabled: "#F7054F40",
  primaryForeground: "#131313",
  secondary: "#1313130F",
  secondaryForeground: "#131313",
  chatUser: "#131313",
  chatUserForeground: "#F4F4F4",
  muted: "#F7F7F7",
  mutedForeground: "#5F5F5F",
  faintForeground: "#767676",
  accent: "#1313130F",
  accentForeground: "#131313",
  destructive: "#C0392B",
  destructiveFill: "#C0392B",
  destructiveForeground: "#FFFFFF",
  border: "#E2E2E2",
  input: "#DCDCDC",
  ring: "#F7054F",
  sidebar: "#ECECEC",
  sidebarForeground: "#131313",
  sidebarBorder: "#DADADA",
  sidebarAccent: "#FFFFFF",
  sidebarAccentForeground: "#131313",
  link: "#C40340",
  success: "#2E7D5B",
  warning: "#8A6200",
  statusWorking: "#C40340",
  unread: "#F7054F",
  workingDot: "#2E7D5B",
  brandWarm: "#FD6D1F",
  graphIcp: "#7C3AED",
  graphPersona: "#38BDF8",
  graphSector: "#14B8A6",
  graphWebsite: "#9CA3AF",
  graphProduct: "#131313",
  graphOut: "#4B5563",
  graphPains: "#9F1239",
  graphIdeal: "#B45309",
  graphBuyingProcess: "#0284C7",
  graphComplexity: "#DB2777",
  stageDiscovery: "#6B7280",
  stageHot: "#EA580C",
  stageFit: "#0D9488",
  stageReachingOut: "#D97706",
  stageReplied: "#2563EB",
  stageMeeting: "#7C3AED",
  stageNoShow: "#DB2777",
  stageInCrm: "#059669",
  stageDiscarded: "#DC2626",
  stageWon: "#16A34A",
  overlay: "#00000080",
  scrollbar: "#1313133D",
  scrollbarHover: "#13131385",
  panel: "#FFFFFF",
  raised: "#1313130F",
  edge: "#13131314",
} as const satisfies Partial<WebColorTokens>;

export const webDarkTokens: WebColorTokens = { ...darkTokens, ...webDarkOverrides };
export const webLightTokens: WebColorTokens = { ...lightTokens, ...webLightOverrides };

/** Dark palette. Prefer `tokensForAppearance` when theme-aware. */
export const tokens = darkTokens;

export const RADIUS = "0.75rem";

/**
 * The Althius symbol on the brand grid (manual v2.0), in units of the stem width x: 6x high and
 * 5.1x wide, with a 1.5x dot 0.3x past it. The logo component and the icon export both draw it.
 */
export const ALTHIUS_MARK = {
  symbol: "M0 6L2.36 0H2.84L5.1 6H3.46L2.592 1.244L1.66 6Z",
  dot: { cx: 6.15, cy: 0.89, r: 0.75 },
  symbolWidth: 5.1,
  width: 6.9,
  height: 6,
} as const;

export const fontWeight = { regular: "400", medium: "500", semibold: "600" } as const;

/**
 * Native text styles on the system font, in points: iOS body text is 17/22. Titles use the
 * font's own line spacing, written out so they don't inherit a smaller body line height.
 */
export const typeScale = {
  title: { fontSize: 22, lineHeight: 26, fontWeight: fontWeight.semibold },
  headline: { fontSize: 19, lineHeight: 23, fontWeight: fontWeight.semibold },
  cardTitle: { fontSize: 17, lineHeight: 22, fontWeight: fontWeight.medium },
  body: { fontSize: 17, lineHeight: 22 },
  secondary: { fontSize: 15, lineHeight: 19 },
  caption: { fontSize: 14, lineHeight: 18 },
  footnote: { fontSize: 12, lineHeight: 16 },
} as const;

/**
 * Text grows with the iOS text size until body text reaches 23pt, the xxxLarge size. Larger
 * accessibility sizes keep that size, so message bubbles, rows and cards keep their layout.
 */
export const MAX_FONT_SCALE = 23 / typeScale.body.fontSize;

/** The ink of a drawn bot's eyes, the same on every body colour and in both themes. */
export const botEyeColor = "#101014";

export const botColors = [
  "#3EC5A8",
  "#F5A03C",
  "#6A6BF5",
  "#9B5CF6",
  "#3B82F6",
  "#F2622A",
  "#D9508A",
] as const;

export function isAppearancePreference(
  value: string | null | undefined,
): value is AppearancePreference {
  return value === "system" || value === "light" || value === "dark";
}

export function normalizeAppearancePreference(
  raw: string | null | undefined,
): AppearancePreference {
  return isAppearancePreference(raw) ? raw : "dark";
}

export type ResolveAppearancePreferenceOptions = {
  stored?: string | null;
  storage?: Pick<Storage, "getItem"> | null;
};

function getLocalStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function resolveAppearancePreference(
  options: ResolveAppearancePreferenceOptions = {},
): AppearancePreference {
  const stored =
    options.stored !== undefined
      ? options.stored
      : readStoredAppearance(options.storage ?? getLocalStorage());
  return normalizeAppearancePreference(stored);
}

export function persistAppearancePreference(
  preference: AppearancePreference,
  storage: Pick<Storage, "setItem"> | null = getLocalStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(UI_APPEARANCE_STORAGE_KEY, preference);
  } catch {
    // Ignore quota / private-mode failures; in-memory preference still applies.
  }
}

export function resolveAppearance(
  preference: AppearancePreference,
  system: ResolvedAppearance = "dark",
): ResolvedAppearance {
  if (preference === "system") return system;
  return preference;
}

export function tokensForAppearance(appearance: ResolvedAppearance): ColorTokens {
  return appearance === "light" ? lightTokens : darkTokens;
}

/** The web and Electron palette; `tokensForAppearance` is the mobile one. */
export function webTokensForAppearance(appearance: ResolvedAppearance): WebColorTokens {
  return appearance === "light" ? webLightTokens : webDarkTokens;
}

function readStoredAppearance(storage: Pick<Storage, "getItem"> | null | undefined): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(UI_APPEARANCE_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** `cardForeground` -> `--card-foreground` */
export function cssVariableName(token: keyof WebColorTokens): string {
  return `--${token.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

function renderBlock(selector: string, colorScheme: ResolvedAppearance, palette: WebColorTokens) {
  const lines = (Object.keys(palette) as (keyof WebColorTokens)[]).map(
    (token) => `  ${cssVariableName(token)}: ${palette[token].toLowerCase()};`,
  );
  return `${selector} {\n  color-scheme: ${colorScheme};\n${lines.join("\n")}\n  --radius: ${RADIUS};\n}`;
}

/** The CSS in `tokens.css` (web and Electron). Generated from the web palettes so both stay in sync. */
export function renderTokensCss(): string {
  return `${[
    "/* Generated by `pnpm --filter @althius/ui-tokens generate`. Edit src/index.ts instead. */",
    renderBlock(':root,\n[data-theme="dark"]', "dark", webDarkTokens),
    renderBlock('[data-theme="light"]', "light", webLightTokens),
  ].join("\n\n")}\n`;
}
