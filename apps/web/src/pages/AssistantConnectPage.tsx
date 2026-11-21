import { BrandPulse, Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { authClient } from "../lib/auth";
import { rpc } from "../lib/rpc";
import { errorText } from "../lib/user-error";

type Step = "sign-in" | "space" | "consent";

/** What Better Auth's OAuth provider sends the browser back with: the original request, signed. */
function oauthQuery(search: string): string {
  return search.startsWith("?") ? search.slice(1) : search;
}

/** Posts to the authorization server and goes where it says: the next step, or back to the assistant. */
async function followServer(path: string, body: Record<string, unknown>): Promise<void> {
  const { data, error } = await authClient.$fetch<{ url?: string }>(path, {
    method: "POST",
    body,
  });
  if (error || !data?.url) throw new Error(error?.message ?? "No redirect");
  window.location.assign(data.url);
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen place-items-center bg-background p-6 text-center">
      <div className="w-full max-w-sm space-y-5">{children}</div>
    </div>
  );
}

/** The person is already signed in: let the authorization server carry on with the request it signed. */
function ContinueStep({ search }: { search: string }) {
  useEffect(() => {
    window.location.replace(`/api/auth/oauth2/authorize${search}`);
  }, [search]);
  return (
    <Centered>
      <div className="flex justify-center">
        <BrandPulse size="md" />
      </div>
    </Centered>
  );
}

function SpaceStep({ search }: { search: string }) {
  const { t } = useLingui();
  const [spaces, setSpaces] = useState<Array<{ id: string; name: string }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  async function choose(spaceId: string) {
    setError(null);
    try {
      await rpc.assistants.chooseSpace({ spaceId });
      await followServer("/oauth2/continue", { postLogin: true, oauth_query: oauthQuery(search) });
    } catch (failure) {
      setError(errorText(failure, t`Could not continue`));
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void rpc.spaces
      .list()
      .then(({ spaces: all }) => {
        const only = all.length === 1 ? all[0] : undefined;
        // One space leaves nothing to choose: go straight on.
        if (only) return choose(only.id);
        setSpaces(all.map((space) => ({ id: space.id, name: space.name })));
      })
      .catch((failure: unknown) => setError(errorText(failure, t`Could not continue`)));
  }, []);

  return (
    <Centered>
      {spaces ? (
        <>
          <h1 className="text-lg text-foreground">
            <Trans>Choose a space</Trans>
          </h1>
          <div className="space-y-2">
            {spaces.map((space) => (
              <Button
                key={space.id}
                type="button"
                variant="secondary"
                className="w-full"
                onClick={() => void choose(space.id)}
              >
                {space.name}
              </Button>
            ))}
          </div>
        </>
      ) : error ? null : (
        <div className="flex justify-center">
          <BrandPulse size="md" />
        </div>
      )}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </Centered>
  );
}

function ConsentStep({ search }: { search: string }) {
  const { t } = useLingui();
  const clientId = new URLSearchParams(search).get("client_id") ?? "";
  const [client, setClient] = useState<{ name: string; redirectHost: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!clientId) return;
    void rpc.assistants
      .client({ clientId })
      .then(setClient)
      .catch((failure: unknown) => setError(errorText(failure, t`Could not load this request`)));
  }, [clientId, t]);

  async function answer(accept: boolean) {
    setBusy(true);
    setError(null);
    try {
      await followServer("/oauth2/consent", { accept, oauth_query: oauthQuery(search) });
    } catch (failure) {
      setError(errorText(failure, t`Could not continue`));
      setBusy(false);
    }
  }

  if (!client) {
    return (
      <Centered>
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : (
          <div className="flex justify-center">
            <BrandPulse size="md" />
          </div>
        )}
      </Centered>
    );
  }
  return (
    <Centered>
      <h1 className="text-lg text-foreground">
        <Trans>{client.name} wants to connect</Trans>
      </h1>
      <p className="text-sm text-muted-foreground">
        <Trans>It will read your accounts, notes and saved searches.</Trans>
      </p>
      {client.redirectHost ? (
        <p className="break-all text-xs text-muted-foreground/80">{client.redirectHost}</p>
      ) : null}
      <div className="flex justify-center gap-2">
        <Button type="button" variant="ghost" disabled={busy} onClick={() => void answer(false)}>
          <Trans>Cancel</Trans>
        </Button>
        <Button type="button" disabled={busy} onClick={() => void answer(true)}>
          <Trans>Allow</Trans>
        </Button>
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </Centered>
  );
}

/** The three pages the authorization server sends a person to when another assistant asks to connect. */
export function AssistantConnectPage() {
  const { search } = useLocation();
  const { step } = useParams<{ step: Step }>();
  if (!search) return null;
  if (step === "consent") return <ConsentStep search={search} />;
  if (step === "space") return <SpaceStep search={search} />;
  return <ContinueStep search={search} />;
}
