import { MarkdownAppLinkProvider } from "@althius/chat-ui/app-link";
import type { ReactNode } from "react";
import { useCallback } from "react";
import { useNavigate } from "react-router-dom";

/** Links the chat draws to the app's own screens move inside the app, in the same tab, through the router. */
export function AppLinkNavigation({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const open = useCallback(
    (path: string) => {
      void navigate(path);
    },
    [navigate],
  );
  return <MarkdownAppLinkProvider value={open}>{children}</MarkdownAppLinkProvider>;
}
