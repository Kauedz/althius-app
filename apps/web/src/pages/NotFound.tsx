import { AlthiusLogo, buttonVariants, cn } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { Link } from "react-router-dom";
import { WindowChrome } from "./WindowChrome";

export function NotFoundPage() {
  return (
    <div
      className="flex min-h-full flex-col bg-background text-foreground"
      data-althius-surface="not-found"
    >
      <div className="app-drag flex gap-2 px-5 py-[18px]">
        <WindowChrome />
      </div>
      <main className="flex flex-1 flex-col items-center justify-center px-6 pb-[90px] text-center">
        <div className="flex w-[460px] max-w-full flex-col items-center">
          <AlthiusLogo className="h-10" />
          <p className="mt-9 text-sm tracking-[0.2em] text-muted-foreground">404</p>
          <h1 className="mt-3 text-4xl font-medium tracking-tight">
            <Trans>Page not found</Trans>
          </h1>
          <Link
            to="/"
            className={cn(
              buttonVariants({ size: "lg" }),
              "app-no-drag mt-9 h-12 w-full rounded-xl text-base",
            )}
          >
            <Trans>Go home</Trans>
          </Link>
        </div>
      </main>
    </div>
  );
}
