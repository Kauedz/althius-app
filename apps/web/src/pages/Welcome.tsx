import { AlthiusLogo } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { Link, useNavigate } from "react-router-dom";
import { WindowChrome } from "./WindowChrome";

export function WelcomePage() {
  const navigate = useNavigate();
  return (
    <div className="flex min-h-full flex-col bg-background" data-althius-surface="welcome">
      <div className="app-drag flex gap-2 px-5 py-[18px]">
        <WindowChrome />
      </div>
      <main className="flex flex-1 flex-col items-center justify-center gap-11 px-5 pb-[90px]">
        <h1 className="ui-blur-in">
          <AlthiusLogo className="h-14 sm:h-20" />
        </h1>
        <p
          className="ui-blur-in max-w-[600px] text-center text-[27px] leading-[1.4] text-foreground/75"
          style={{ animationDelay: "70ms" }}
        >
          <Trans>
            Your team of always-on agents
            <br />
            that you can give real work to.
          </Trans>
        </p>
        <div
          className="ui-blur-in flex flex-wrap items-center justify-center gap-2"
          style={{ animationDelay: "140ms" }}
        >
          <button
            type="button"
            onClick={() => navigate("/sign-up")}
            className="app-no-drag rounded-full bg-accent px-[34px] py-[15px] text-[19px] text-foreground transition duration-150 ease-out-soft hover:scale-[1.03] hover:bg-accent active:scale-[0.99] motion-reduce:transition-none"
          >
            <Trans>Sign up</Trans>
            <span aria-hidden="true">&nbsp;&nbsp;→</span>
          </button>
          <Link
            to="/sign-in"
            className="app-no-drag rounded-full px-[34px] py-[15px] text-[19px] text-foreground/75 transition duration-150 ease-out-soft hover:text-foreground motion-reduce:transition-none"
          >
            <Trans>Sign in</Trans>
          </Link>
        </div>
      </main>
    </div>
  );
}
