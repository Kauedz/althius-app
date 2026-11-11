import { createContext, useContext } from "react";

/**
 * How a link to one of the app's own screens is opened: the app passes its router's navigation, so the link moves
 * inside the app in the same tab. Kept apart from the markdown renderer so the app shell can provide it without
 * loading the renderer.
 */
const AppLinkContext = createContext<((path: string) => void) | undefined>(undefined);

export const MarkdownAppLinkProvider = AppLinkContext.Provider;

export function useAppLinkNavigation(): ((path: string) => void) | undefined {
  return useContext(AppLinkContext);
}
