import type { LinkFavicons } from "@althius/chat-ui/web";
import { LinkFaviconsContext, RemoteImagesContext } from "@althius/chat-ui/web";
import { ASSISTANT_CONNECT_PATH } from "@althius/contracts";
import { analyticsScreen } from "@althius/core";
import { AlthiusLogo, Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import {
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { LoadingState } from "./components/ai/primitives";
import { DefaultErrorFallback, ErrorBoundary } from "./components/ErrorBoundary";
import { MarkdownLinkPrompt } from "./components/markdown-link-prompt";
import { PageLoading } from "./components/PageLoading";
import { SubscriptionGate } from "./components/SubscriptionGate";
import { authClient } from "./lib/auth";
import {
  getAnnouncementsEnabled,
  getAutomationsPageEnabled,
  getPublishedAppsEnabled,
  getScreensGridEnabled,
  getTeamMapEnabled,
  getTicketBoardEnabled,
  isAnyMarketingEnabled,
  subscribeAnnouncementsEnabled,
  subscribeAutomationsPageEnabled,
  subscribeMarketingFlags,
  subscribePublishedAppsEnabled,
  subscribeScreensGridEnabled,
  subscribeTeamMapEnabled,
  subscribeTicketBoardEnabled,
} from "./lib/bootstrap";
import { syncCallIdentity } from "./lib/call-session";
import { desktopBridge } from "./lib/desktop";
import { AGENDA_ENABLED } from "./lib/features";
import { syncWebLogoAvatarIdentity } from "./lib/logo-avatar-activity";
import { identifyMonitoringUser } from "./lib/monitoring";
import { markAfterPaint, markOnce } from "./lib/performance";
import { lazyComponent } from "./lib/preload-recovery";
import { QueryUserProvider, setQueryUser } from "./lib/query";
import { getRemoteImagesEnabled, subscribeRemoteImages } from "./lib/remote-images-preference";
import { rpc } from "./lib/rpc";
import {
  holdAnonymousGate,
  holdUnreachableGate,
  sessionGate,
  sessionRetryDelayMs,
  showSessionUnavailable,
} from "./lib/session-gate";
import { HELP_PAGE_PATH, SHELL_MODULES } from "./lib/shell-modules";
import { syncLogOutFailure } from "./lib/sign-out";
import { completeSsoCallback, SSO_CALLBACK_PATH } from "./lib/sso-flow";
import { AssistantConnectPage } from "./pages/AssistantConnectPage";
import { IntegrationCallbackPage } from "./pages/IntegrationCallback";
import { IntegrationSetupPage } from "./pages/IntegrationSetup";
import { McpOAuthCallbackPage } from "./pages/McpOAuthCallback";
import { ShellPage } from "./pages/Shell";
import { SlackInstallCallbackPage } from "./pages/SlackInstallCallback";

const AgentDockPage = lazyComponent(() =>
  import("./pages/agent-dock/AgentDock").then((module) => module.AgentDockPage),
);
const AgentIslandPage = lazyComponent(() =>
  import("./pages/agent-island/AgentIsland").then((module) => module.AgentIslandPage),
);
const AuthPage = lazyComponent(() => import("./pages/Auth").then((module) => module.AuthPage));
const PasswordResetPage = lazyComponent(() =>
  import("./pages/Auth").then((module) => module.PasswordResetPage),
);
const OnboardingPage = lazyComponent(() =>
  import("./pages/Onboarding").then((module) => module.OnboardingPage),
);
const WelcomePage = lazyComponent(() =>
  import("./pages/Welcome").then((module) => module.WelcomePage),
);
const NotFoundPage = lazyComponent(() =>
  import("./pages/NotFound").then((module) => module.NotFoundPage),
);
const ArtifactsPage = lazyComponent(() =>
  import("./pages/Artifacts").then((module) => module.ArtifactsPage),
);
const PublishedAppsPage = lazyComponent(() =>
  import("./pages/PublishedApps").then((module) => module.PublishedAppsPage),
);
const AnnouncementsPage = lazyComponent(() =>
  import("./pages/AnnouncementsPage").then((module) => module.AnnouncementsPage),
);
const AdminAnnouncementsPage = lazyComponent(() =>
  import("./pages/AdminAnnouncements").then((module) => module.AdminAnnouncementsPage),
);
const BoardPage = lazyComponent(() => import("./pages/Board").then((module) => module.BoardPage));
const TeamMapPage = lazyComponent(() =>
  import("./pages/team-map/TeamMapPage").then((module) => module.TeamMapPage),
);
const AutomationsPage = lazyComponent(() =>
  import("./pages/automations/AutomationsPage").then((module) => module.AutomationsPage),
);
const ScreensPage = lazyComponent(() =>
  import("./pages/screens/ScreensPage").then((module) => module.ScreensPage),
);
const AdminPluginsPage = lazyComponent(() =>
  import("./pages/AdminPluginsPage").then((module) => module.AdminPluginsPage),
);
const AdminIntelligencePage = lazyComponent(() =>
  import("./pages/AdminIntelligencePage").then((module) => module.AdminIntelligencePage),
);
const NavLinkPage = lazyComponent(() =>
  import("./pages/NavLinkPage").then((module) => module.NavLinkPage),
);
const DocsPortalPage = lazyComponent(() =>
  import("./docs/DocsPortal").then((module) => module.DocsPortalPage),
);
const AcceptInvitePage = lazyComponent(() =>
  import("./pages/AcceptInvitePage").then((module) => module.AcceptInvitePage),
);
const PublicBookingPage = AGENDA_ENABLED
  ? lazyComponent(() =>
      import("./pages/PublicBookingPage").then((module) => module.PublicBookingPage),
    )
  : null;

function AcceptInviteRoute() {
  const { invitationId = "" } = useParams();
  return (
    <Suspense fallback={<PageLoading />}>
      <AcceptInvitePage invitationId={invitationId} />
    </Suspense>
  );
}

function SsoCallbackPage() {
  useEffect(() => {
    completeSsoCallback();
  }, []);
  return null;
}

// Link icons come from our API, which fetches and caches them; the browser never asks the site.
const linkFavicons: LinkFavicons = {
  load: (origin) => rpc.links.favicon({ origin }),
};

export function App() {
  const loadRemoteImages = useSyncExternalStore(
    subscribeRemoteImages,
    getRemoteImagesEnabled,
    () => false,
  );
  return (
    <RemoteImagesContext.Provider value={loadRemoteImages}>
      <LinkFaviconsContext.Provider value={linkFavicons}>
        <ErrorBoundary fallback={<AppFailed />}>
          {window.location.pathname === SSO_CALLBACK_PATH ? (
            <SsoCallbackPage />
          ) : window.location.pathname === "/integrations/callback" ? (
            <IntegrationCallbackPage />
          ) : AGENDA_ENABLED &&
            PublicBookingPage &&
            window.location.pathname.startsWith("/agendar/") ? (
            <Suspense fallback={<PageLoading />}>
              <PublicBookingPage />
            </Suspense>
          ) : (
            <SessionApp />
          )}
        </ErrorBoundary>
      </LinkFaviconsContext.Provider>
    </RemoteImagesContext.Provider>
  );
}

const MCP_OAUTH_CALLBACK_PATH = "/mcp/oauth/callback";
const SLACK_INSTALL_CALLBACK_PATH = "/messaging/slack/callback";

/** The desktop agent dock and island open a bot here; only `/app` paths ever arrive (the main process checks). */
function useAgentDockNavigation() {
  const navigate = useNavigate();
  useEffect(() => desktopBridge()?.agentDock?.onNavigate((path) => navigate(path)), [navigate]);
}

function SessionApp() {
  useAgentDockNavigation();
  const [searchParams] = useSearchParams();
  const next = searchParams.get("next") ?? "";
  // A connector sign-in started on another device lands here signed out; finish it after sign-in.
  const signInDestination =
    next === "/integrations/setup" ||
    next === "/admin/plugins" ||
    next === "/admin/intelligence" ||
    next.startsWith(`${MCP_OAUTH_CALLBACK_PATH}?`) ||
    next.startsWith(`${SLACK_INSTALL_CALLBACK_PATH}?`) ||
    next.startsWith(`${ASSISTANT_CONNECT_PATH}/`) ||
    next.startsWith("/invite/")
      ? next
      : "/app";
  const ticketBoardEnabled = useSyncExternalStore(
    subscribeTicketBoardEnabled,
    getTicketBoardEnabled,
    () => false,
  );
  const publishedAppsEnabled = useSyncExternalStore(
    subscribePublishedAppsEnabled,
    getPublishedAppsEnabled,
    () => false,
  );
  const announcementsEnabled = useSyncExternalStore(
    subscribeAnnouncementsEnabled,
    getAnnouncementsEnabled,
    () => false,
  );
  const teamMapEnabled = useSyncExternalStore(
    subscribeTeamMapEnabled,
    getTeamMapEnabled,
    () => false,
  );
  const automationsPageEnabled = useSyncExternalStore(
    subscribeAutomationsPageEnabled,
    getAutomationsPageEnabled,
    () => false,
  );
  const screensGridEnabled = useSyncExternalStore(
    subscribeScreensGridEnabled,
    getScreensGridEnabled,
    () => false,
  );
  const marketingEnabled = useSyncExternalStore(
    subscribeMarketingFlags,
    isAnyMarketingEnabled,
    () => false,
  );
  const session = authClient.useSession();
  const { pathname, search } = useLocation();
  const screen = analyticsScreen(pathname);
  const analyticsUserId = session.data?.user.id;
  const lastScreen = useRef<string | undefined>(undefined);
  useEffect(() => {
    // A pending session is not a sign-out; startup already tagged the signed-in user.
    if (session.isPending) return;
    void identifyMonitoringUser(Boolean(analyticsUserId));
  }, [analyticsUserId, session.isPending]);
  useEffect(() => {
    if (!analyticsUserId) {
      lastScreen.current = undefined;
      return;
    }
    if (!screen) return;
    const key = `${analyticsUserId}:${screen}`;
    if (lastScreen.current === key) return;
    lastScreen.current = key;
    void Promise.resolve()
      .then(() => rpc.analytics.screen({ screen, surface: desktopBridge() ? "desktop" : "web" }))
      .catch(() => undefined);
  }, [analyticsUserId, screen]);
  const gate = sessionGate(session);
  useLayoutEffect(() => {
    if (gate !== "authenticated" && gate !== "anonymous") return;
    syncWebLogoAvatarIdentity(analyticsUserId ?? null);
    syncCallIdentity(analyticsUserId ?? null);
    syncLogOutFailure(gate === "authenticated");
  }, [gate, analyticsUserId]);
  useEffect(() => {
    if (gate === "authenticated" || gate === "anonymous") setQueryUser(analyticsUserId ?? null);
  }, [gate, analyticsUserId]);
  const [holdingUnreachable, setHoldingUnreachable] = useState(false);
  const nextHolding = holdUnreachableGate(gate, holdingUnreachable);
  if (nextHolding !== holdingUnreachable) setHoldingUnreachable(nextHolding);
  const [holdingAnonymous, setHoldingAnonymous] = useState(false);
  const nextHoldingAnonymous = holdAnonymousGate(gate, holdingAnonymous);
  if (nextHoldingAnonymous !== holdingAnonymous) setHoldingAnonymous(nextHoldingAnonymous);

  useLayoutEffect(() => {
    if (session.isPending) return;
    markOnce("rk:renderer:session-committed");
    markAfterPaint("rk:renderer:session-painted");
  }, [session.isPending]);

  if (showSessionUnavailable(gate, nextHolding)) {
    return <SessionUnavailable refetch={session.refetch} />;
  }
  if (gate === "loading" && !nextHoldingAnonymous) {
    return <PageLoading data-althius-app-state="session-pending" />;
  }

  const user = session.data?.user;
  return (
    <QueryUserProvider value={user?.id ?? null}>
      <MarkdownLinkPrompt>
        <div className="h-full" data-althius-app-state="ready">
          <Suspense fallback={<PageLoading />}>
            <Routes>
              <Route path="/" element={user ? <Navigate to="/app" replace /> : <WelcomePage />} />
              <Route
                path="/sign-in"
                element={
                  user ? (
                    <Navigate to={signInDestination} replace />
                  ) : (
                    <AuthPage key="in" mode="in" />
                  )
                }
              />
              <Route
                path="/sign-up"
                element={
                  user ? (
                    <Navigate to={next.startsWith("/invite/") ? next : "/onboarding"} replace />
                  ) : (
                    <AuthPage key="up" mode="up" />
                  )
                }
              />
              <Route
                path="/forgot-password"
                element={
                  user ? <Navigate to="/app" replace /> : <AuthPage key="forgot" mode="forgot" />
                }
              />
              <Route path="/reset-password" element={<PasswordResetPage />} />
              {desktopBridge()?.agentDock ? (
                <Route path="/dock" element={<AgentDockPage signedIn={Boolean(user)} />} />
              ) : null}
              {desktopBridge()?.agentIsland ? (
                <Route path="/island" element={<AgentIslandPage signedIn={Boolean(user)} />} />
              ) : null}
              <Route path="/docs" element={<DocsPortalPage />} />
              <Route path="/docs/:section" element={<DocsPortalPage />} />
              <Route path="/docs/:section/:page" element={<DocsPortalPage />} />
              <Route
                path={MCP_OAUTH_CALLBACK_PATH}
                element={
                  user ? (
                    <McpOAuthCallbackPage />
                  ) : (
                    <Navigate
                      to={`/sign-in?next=${encodeURIComponent(pathname + search)}`}
                      replace
                    />
                  )
                }
              />
              <Route
                path={SLACK_INSTALL_CALLBACK_PATH}
                element={
                  user ? (
                    <SlackInstallCallbackPage />
                  ) : (
                    <Navigate
                      to={`/sign-in?next=${encodeURIComponent(pathname + search)}`}
                      replace
                    />
                  )
                }
              />
              <Route
                path={`${ASSISTANT_CONNECT_PATH}/:step`}
                element={
                  user ? (
                    <AssistantConnectPage />
                  ) : (
                    <Navigate
                      to={`/sign-in?next=${encodeURIComponent(pathname + search)}`}
                      replace
                    />
                  )
                }
              />
              <Route
                path="/integrations/setup"
                element={
                  user ? (
                    <IntegrationSetupPage />
                  ) : (
                    <Navigate to="/sign-in?next=/integrations/setup" replace />
                  )
                }
              />
              <Route
                path="/admin/intelligence"
                element={
                  user ? (
                    <AdminIntelligencePage />
                  ) : (
                    <Navigate to="/sign-in?next=/admin/intelligence" replace />
                  )
                }
              />
              <Route
                path="/admin/plugins"
                element={
                  user ? (
                    <AdminPluginsPage />
                  ) : (
                    <Navigate to="/sign-in?next=/admin/plugins" replace />
                  )
                }
              />
              {announcementsEnabled ? (
                <Route
                  path="/admin/announcements"
                  element={
                    user ? (
                      <AdminAnnouncementsPage />
                    ) : (
                      <Navigate to="/sign-in?next=/admin/announcements" replace />
                    )
                  }
                />
              ) : null}
              <Route
                path="/invite/:invitationId"
                element={
                  user ? (
                    <AcceptInviteRoute />
                  ) : (
                    <Navigate
                      to={`/sign-in?next=${encodeURIComponent(pathname + search)}`}
                      replace
                    />
                  )
                }
              />
              <Route
                element={
                  user ? (
                    <SubscriptionGate fallback={<PageLoading />}>
                      <ErrorBoundary fallback={<DefaultErrorFallback />}>
                        <Outlet />
                      </ErrorBoundary>
                    </SubscriptionGate>
                  ) : (
                    <Navigate to="/sign-in" replace />
                  )
                }
              >
                <Route path="/onboarding/:step?" element={<OnboardingPage />} />
                <Route path="/app" element={<ShellPage />} />
                {AGENDA_ENABLED ? (
                  <Route
                    path="/app/agenda"
                    element={<Navigate to="/app/hub?tab=agenda" replace />}
                  />
                ) : null}
                <Route path="/app/g/:groupId" element={<ShellPage />} />
                {SHELL_MODULES.flatMap((module) =>
                  module.kind === "page"
                    ? [<Route key={module.id} path={`${module.path}/*`} element={<ShellPage />} />]
                    : [],
                )}
                <Route path="/app/hub/*" element={<ShellPage />} />
                {/* W2d: Sequences is out of the navigation but its pages still open by direct link. */}
                <Route path="/app/sequencias/*" element={<ShellPage />} />
                {marketingEnabled ? (
                  <Route path="/app/marketing/*" element={<ShellPage />} />
                ) : null}
                <Route path={`${HELP_PAGE_PATH}/*`} element={<ShellPage />} />
                <Route path="/app/artifacts" element={<ArtifactsPage />} />
                <Route path="/app/artifacts/:artifactId" element={<ArtifactsPage />} />
                {publishedAppsEnabled ? (
                  <Route path="/app/published-apps" element={<PublishedAppsPage />} />
                ) : null}
                {announcementsEnabled ? (
                  <Route path="/app/announcements" element={<AnnouncementsPage />} />
                ) : null}
                {ticketBoardEnabled ? <Route path="/app/board" element={<BoardPage />} /> : null}
                {teamMapEnabled ? <Route path="/app/equipe" element={<TeamMapPage />} /> : null}
                {automationsPageEnabled ? (
                  <Route path="/app/automations" element={<AutomationsPage />} />
                ) : null}
                {screensGridEnabled ? (
                  <Route path="/app/screens" element={<ScreensPage />} />
                ) : null}
                <Route path="/app/x/:linkId" element={<NavLinkPage />} />
                <Route path="/app/:botId" element={<ShellPage />} />
              </Route>
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </div>
      </MarkdownLinkPrompt>
    </QueryUserProvider>
  );
}

/** The frame of the sign-in screens for a state the app is stuck in: the logo, then what is happening. */
function StatusFrame({
  children,
  ...props
}: { children: React.ReactNode } & React.ComponentPropsWithoutRef<"div">) {
  return (
    <div
      className="flex min-h-full items-center justify-center bg-background px-6 py-16 text-center text-foreground"
      {...props}
    >
      <div className="flex w-[460px] max-w-full flex-col items-center">
        <AlthiusLogo className="mb-9 h-10" />
        {children}
      </div>
    </div>
  );
}

/**
 * A session lookup that never reached the server is not a sign-out, so the app
 * waits and retries here instead of routing to sign-in and stranding a signed-in
 * user. Better Auth only polls once a session exists, so the retry lives here.
 */
function SessionUnavailable({ refetch }: { refetch: () => Promise<void> }) {
  const { t } = useLingui();
  const [attempt, setAttempt] = useState(0);
  const [retryKey, setRetryKey] = useState(0);
  const retryImmediately = useRef(false);
  const refetchRef = useRef(refetch);
  refetchRef.current = refetch;

  useEffect(() => {
    let cancelled = false;
    const delay = retryImmediately.current ? 0 : sessionRetryDelayMs(attempt);
    retryImmediately.current = false;
    const timer = setTimeout(() => {
      void refetchRef.current().finally(() => {
        if (!cancelled) setAttempt((value) => value + 1);
      });
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [attempt, retryKey]);

  return (
    <StatusFrame>
      <LoadingState label={t`Reconnecting`} />
      <p className="mt-3 text-sm text-muted-foreground">
        <Trans>Can&apos;t reach the server.</Trans>
      </p>
      <Button
        size="lg"
        className="mt-9 h-12 w-full rounded-xl text-base"
        onClick={() => {
          retryImmediately.current = true;
          setAttempt(0);
          setRetryKey((key) => key + 1);
        }}
      >
        <Trans>Retry now</Trans>
      </Button>
    </StatusFrame>
  );
}

/** Last resort for a render failure no inner boundary caught: offer a reload instead of a blank page. */
function AppFailed() {
  return (
    <StatusFrame data-althius-app-state="failed">
      <p className="text-sm text-muted-foreground">
        <Trans>Something went wrong.</Trans>
      </p>
      <Button
        size="lg"
        className="mt-9 h-12 w-full rounded-xl text-base"
        onClick={() => window.location.reload()}
      >
        <Trans>Reload</Trans>
      </Button>
    </StatusFrame>
  );
}
