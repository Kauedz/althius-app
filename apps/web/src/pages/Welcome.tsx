import { BOT_AVATAR_COLORS } from "@althius/core";
import { AlthiusLogo, buttonVariants, CelestialBody, cn } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { Link } from "react-router-dom";
import { WindowChrome } from "./WindowChrome";

/** The team on the cover: five bots, the middle one in front. Decorative, so the page needs no words for it. */
const TEAM = [
  { body: "ringed", size: 34, color: 3, lift: 14 },
  { body: "crater", size: 46, color: 6, lift: 5 },
  { body: "earth", size: 62, color: 0, lift: 0 },
  { body: "swirl", size: 46, color: 9, lift: 5 },
  { body: "pebble", size: 34, color: 12, lift: 14 },
] as const;

export function WelcomePage() {
  return (
    <div
      className="relative flex min-h-full flex-col overflow-hidden bg-background"
      data-althius-surface="welcome"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[60%] bg-gradient-to-b from-foreground/[0.05] to-transparent"
      />
      <div className="app-drag relative flex gap-2 px-5 py-[18px]">
        <WindowChrome />
      </div>
      <main className="relative flex flex-1 flex-col items-center justify-center px-6 pb-20 text-center">
        <h1 className="ui-blur-in">
          <AlthiusLogo className="h-11 sm:h-14" />
        </h1>
        {/* Brand phrase (Manual v2.0, cap. 03): always identical, never translated. */}
        <p
          className="ui-blur-in mt-7 max-w-[560px] font-heading text-[40px] leading-[1.0] font-extralight text-balance text-foreground sm:text-[56px]"
          style={{ animationDelay: "70ms" }}
        >
          TODA VENDA COMEÇA ANTES.
        </p>
        <p
          className="ui-blur-in mt-4 font-heading text-[13px] uppercase tracking-[0.18em] text-muted-foreground"
          style={{ animationDelay: "110ms" }}
        >
          SINAIS DE COMPRA, NÃO LISTAS.
        </p>
        <div
          className="ui-blur-in mt-8 flex flex-wrap items-center justify-center gap-2"
          style={{ animationDelay: "140ms" }}
        >
          <Link
            to="/sign-up"
            className={cn(
              buttonVariants({ variant: "default", size: "lg" }),
              "app-no-drag px-6 text-[15px]",
            )}
          >
            <Trans>Sign up</Trans>
            <span aria-hidden="true">→</span>
          </Link>
          <Link
            to="/sign-in"
            className={cn(
              buttonVariants({ variant: "ghost", size: "lg" }),
              "app-no-drag px-6 text-[15px] text-foreground/70 hover:text-foreground",
            )}
          >
            <Trans>Sign in</Trans>
          </Link>
        </div>
        <div
          aria-hidden="true"
          className="ui-blur-in mt-14 flex items-end justify-center gap-4"
          style={{ animationDelay: "240ms" }}
        >
          {TEAM.map((member, index) => (
            <div
              key={member.body}
              className="welcome-float"
              style={{ marginBottom: member.lift, animationDelay: `${index * 450}ms` }}
            >
              <CelestialBody
                body={member.body}
                color={BOT_AVATAR_COLORS[member.color % BOT_AVATAR_COLORS.length] ?? ""}
                size={member.size}
                motion={false}
              />
            </div>
          ))}
        </div>
      </main>
      <footer className="relative flex justify-center px-6 pb-6">
        <Link
          to="/docs"
          className="app-no-drag text-sm text-foreground/50 transition-colors hover:text-foreground"
        >
          <Trans>Help</Trans>
        </Link>
      </footer>
    </div>
  );
}
