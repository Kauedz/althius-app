import { ChatMarkdown } from "@althius/chat-ui/web";
import {
  AlthiusLogo,
  Button,
  buttonVariants,
  cn,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
  Kbd,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowLeft, ArrowRight, List, MagnifyingGlass } from "@phosphor-icons/react";
import {
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { authClient } from "../lib/auth";
import { getActiveUiLocale } from "../lib/i18n";
import { type LoadedDoc, loadAllDocs, loadDoc } from "./content";
import { DocsBaseContext, docsLinks, useDocsLinks } from "./docs-links";
import { type ParsedDoc, parseDoc } from "./markdown";
import {
  allDocEntries,
  DOC_SECTIONS,
  DOCS_HOME,
  type DocEntry,
  type DocsLanguage,
  docPath,
  docsLanguageFor,
  findDocEntry,
} from "./nav";
import { buildSearchIndex, type SearchBlock, type SearchHit, searchDocs } from "./search";

/** The help center: a page of the guide, or its home. Open to anyone, signed in or not. */
export function DocsPortalPage() {
  const { section = "", page = "" } = useParams();
  const language = docsLanguageFor(getActiveUiLocale());
  const scroller = useRef<HTMLDivElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const entry = section && page ? findDocEntry(section, page) : undefined;
  const sectionOnly =
    section && !page ? DOC_SECTIONS.find((item) => item.slug === section) : undefined;
  if (sectionOnly?.pages[0]) {
    return <Navigate to={docPath(sectionOnly.slug, sectionOnly.pages[0].slug)} replace />;
  }
  if ((section || page) && !entry) return <Navigate to={DOCS_HOME} replace />;

  return (
    <div ref={scroller} className="h-full overflow-y-auto bg-background text-foreground">
      <DocsHeader
        language={language}
        activeSection={entry?.section.slug}
        onSearch={() => setSearchOpen(true)}
        onMenu={() => setMenuOpen(true)}
      />
      {entry ? (
        <DocsArticle entry={entry} language={language} scroller={scroller} />
      ) : (
        <DocsHome language={language} />
      )}
      <DocsSearch open={searchOpen} onOpenChange={setSearchOpen} language={language} />
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="overflow-y-auto p-4">
          <SheetHeader className="p-0">
            <SheetTitle>
              <Trans>Help center</Trans>
            </SheetTitle>
          </SheetHeader>
          <DocsTree
            language={language}
            activePage={entry?.page.slug}
            activeSection={entry?.section.slug}
            all
            onNavigate={() => setMenuOpen(false)}
          />
        </SheetContent>
      </Sheet>
    </div>
  );
}

function DocsHeader({
  language,
  activeSection,
  onSearch,
  onMenu,
}: {
  language: DocsLanguage;
  activeSection: string | undefined;
  onSearch: () => void;
  onMenu: () => void;
}) {
  const { t } = useLingui();
  const session = authClient.useSession();
  const signedIn = Boolean(session.data?.user);
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-[1400px] items-center gap-3 px-4 lg:px-8">
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden"
          onClick={onMenu}
          aria-label={t`Open the menu`}
        >
          <List className="size-5" aria-hidden="true" />
        </Button>
        <Link to={DOCS_HOME} className="flex items-center gap-3 text-foreground no-underline">
          <AlthiusLogo className="h-6" />
          <span className="hidden text-[15px] font-medium text-muted-foreground sm:inline">
            <Trans>Help center</Trans>
          </span>
        </Link>
        <div className="flex-1" />
        <button
          type="button"
          onClick={onSearch}
          className="flex h-9 w-full max-w-[320px] items-center gap-2 rounded-full border border-border bg-card px-3 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <MagnifyingGlass className="size-4" aria-hidden="true" />
          <span className="flex-1 truncate text-left">
            <Trans>Search the help center</Trans>
          </span>
          <Kbd className="hidden sm:inline-flex">Ctrl K</Kbd>
        </button>
        <Link
          to={signedIn ? "/app" : "/sign-in"}
          className={cn(
            buttonVariants({ variant: "default" }),
            "hidden no-underline sm:inline-flex",
          )}
        >
          {signedIn ? <Trans>Back to the app</Trans> : <Trans>Sign in</Trans>}
        </Link>
      </div>
      <nav
        aria-label={t`Sections`}
        className="mx-auto flex w-full max-w-[1400px] gap-1 overflow-x-auto px-4 lg:px-8"
      >
        {DOC_SECTIONS.map((section) => {
          const first = section.pages[0];
          const active = section.slug === activeSection;
          return (
            <Link
              key={section.slug}
              to={first ? docPath(section.slug, first.slug) : DOCS_HOME}
              aria-current={active ? "page" : undefined}
              className={cn(
                "shrink-0 border-b-2 px-3 py-2.5 text-[15px] no-underline transition-colors",
                active
                  ? "border-foreground font-medium text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {section.title[language]}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}

/** The pages of a section (or of every section, in the phone menu), with the open one marked. */
function DocsTree({
  language,
  activeSection,
  activePage,
  all = false,
  onNavigate,
}: {
  language: DocsLanguage;
  activeSection: string | undefined;
  activePage: string | undefined;
  all?: boolean;
  onNavigate?: () => void;
}) {
  const links = useDocsLinks();
  const sections = all ? DOC_SECTIONS : DOC_SECTIONS.filter((item) => item.slug === activeSection);
  return (
    <div className="flex flex-col gap-5 py-4">
      {sections.map((section) => (
        <div key={section.slug} className="flex flex-col gap-0.5">
          <p className="px-3 pb-1 text-sm font-medium text-foreground">{section.title[language]}</p>
          {section.pages.map((page) => {
            const active = section.slug === activeSection && page.slug === activePage;
            return (
              <Link
                key={page.slug}
                to={links.page(section.slug, page.slug)}
                aria-current={active ? "page" : undefined}
                onClick={onNavigate}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-[15px] no-underline transition-colors",
                  active
                    ? "bg-muted font-medium text-foreground"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )}
              >
                {page.title[language]}
              </Link>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function DocsHome({ language, inApp = false }: { language: DocsLanguage; inApp?: boolean }) {
  const links = useDocsLinks();
  return (
    <main
      className={cn("mx-auto w-full max-w-[1100px] px-4 pb-24 lg:px-8", inApp ? "pt-4" : "pt-14")}
    >
      {inApp ? null : (
        <p className="label-brand">
          <Trans>Help center</Trans>
        </p>
      )}
      <h1 className="mt-2 text-4xl font-medium tracking-tight">
        <Trans>How can we help?</Trans>
      </h1>
      <p className="mt-3 max-w-[640px] text-lg leading-8 text-muted-foreground">
        <Trans>
          Everything about using Althius, step by step: from your first bot to sequences that run
          with your approval.
        </Trans>
      </p>
      <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {DOC_SECTIONS.map((section) => {
          const first = section.pages[0];
          return (
            <Link
              key={section.slug}
              to={first ? links.page(section.slug, first.slug) : links.home}
              className="group flex flex-col rounded-2xl border border-border bg-card p-5 text-foreground no-underline transition-colors hover:border-foreground/30"
            >
              <span className="text-lg font-medium">{section.title[language]}</span>
              <span className="mt-1.5 text-[15px] leading-6 text-muted-foreground">
                {section.summary[language]}
              </span>
              <span className="mt-4 text-sm text-muted-foreground">
                {section.pages
                  .map((page) => page.title[language])
                  .slice(0, 3)
                  .join(" · ")}
                {section.pages.length > 3 ? " …" : ""}
              </span>
            </Link>
          );
        })}
      </div>
    </main>
  );
}

type ArticleState =
  | { status: "loading" }
  | { status: "missing" }
  | { status: "ready"; doc: LoadedDoc; parsed: ParsedDoc };

function DocsArticle({
  entry,
  language,
  scroller,
  inApp = false,
}: {
  entry: DocEntry;
  language: DocsLanguage;
  scroller: React.RefObject<HTMLDivElement | null>;
  /** Inside the app there is no portal header above, so the side columns stick to the top. */
  inApp?: boolean;
}) {
  const sticky = inApp
    ? "sticky top-4 max-h-[calc(100vh-8rem)] overflow-y-auto"
    : "sticky top-[6.5rem] max-h-[calc(100vh-7rem)] overflow-y-auto";
  const { t } = useLingui();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const links = useDocsLinks();
  const [state, setState] = useState<ArticleState>({ status: "loading" });
  const sectionSlug = entry.section.slug;
  const pageSlug = entry.page.slug;

  useEffect(() => {
    let current = true;
    setState({ status: "loading" });
    void loadDoc(language, sectionSlug, pageSlug).then((doc) => {
      if (!current) return;
      setState(
        doc ? { status: "ready", doc, parsed: parseDoc(doc.markdown) } : { status: "missing" },
      );
    });
    return () => {
      current = false;
    };
  }, [language, sectionSlug, pageSlug]);

  const ready = state.status === "ready";
  useEffect(() => {
    if (!ready) return;
    const target = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
    if (target) target.scrollIntoView();
    else scroller.current?.scrollTo({ top: 0 });
  }, [ready, hash, scroller]);

  const entries = useMemo(allDocEntries, []);
  const index = entries.findIndex(
    (item) => item.section.slug === sectionSlug && item.page.slug === pageSlug,
  );
  const previous = index > 0 ? entries[index - 1] : undefined;
  const next = index >= 0 ? entries[index + 1] : undefined;

  // Links to other pages of the guide move inside the app, in the same tab.
  const onClickCapture = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      const anchor = event.target instanceof Element ? event.target.closest("a") : null;
      const href = anchor?.getAttribute("href");
      const target = href ? links.local(href) : undefined;
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      void navigate(target);
    },
    [navigate, links],
  );

  return (
    <div className="mx-auto grid w-full max-w-[1400px] gap-x-10 px-4 lg:grid-cols-[240px_minmax(0,1fr)] lg:px-8 xl:grid-cols-[240px_minmax(0,1fr)_220px]">
      <aside className="hidden lg:block">
        <div className={sticky}>
          <DocsTree
            language={language}
            activeSection={sectionSlug}
            activePage={pageSlug}
            all={inApp}
          />
        </div>
      </aside>
      <main
        className="min-w-0 pb-24 pt-8 lg:pt-10"
        onClickCapture={onClickCapture}
        data-testid="docs-article"
      >
        <article className="mx-auto max-w-[760px]">
          <p className="label-brand">{entry.section.title[language]}</p>
          <h1 className="mt-2 text-[2.5rem] leading-tight font-medium tracking-tight">
            {entry.page.title[language]}
          </h1>
          {state.status === "ready" && state.doc.language !== language ? (
            <p className="mt-4 rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
              <Trans>
                This page is not available in your language yet. Showing it in Portuguese.
              </Trans>
            </p>
          ) : null}
          {state.status === "loading" ? (
            <p className="mt-8 text-muted-foreground">
              <Trans>Loading…</Trans>
            </p>
          ) : null}
          {state.status === "missing" ? (
            <p className="mt-8 text-muted-foreground">
              <Trans>This page could not be loaded.</Trans>
            </p>
          ) : null}
          {state.status === "ready" ? <ArticleBody parsed={state.parsed} /> : null}
          {state.status === "ready" ? (
            <nav
              aria-label={t`More pages`}
              className="mt-16 grid gap-3 border-t border-border pt-6 sm:grid-cols-2"
            >
              {previous ? (
                <PagerLink
                  to={links.page(previous.section.slug, previous.page.slug)}
                  label={t`Previous`}
                  title={previous.page.title[language]}
                  direction="previous"
                />
              ) : (
                <span />
              )}
              {next ? (
                <PagerLink
                  to={links.page(next.section.slug, next.page.slug)}
                  label={t`Next`}
                  title={next.page.title[language]}
                  direction="next"
                />
              ) : null}
            </nav>
          ) : null}
        </article>
      </main>
      <aside className="hidden xl:block">
        {state.status === "ready" && state.parsed.sections.length > 1 ? (
          <div className={cn(sticky, "py-10")}>
            <p className="flex items-center gap-2 pb-3 text-sm text-foreground">
              <List className="size-4" aria-hidden="true" />
              <Trans>On this page</Trans>
            </p>
            <ul className="flex flex-col gap-1 border-l border-border">
              {state.parsed.sections.map((section) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="-ml-px block border-l border-transparent py-1 pl-3 text-sm leading-5 text-muted-foreground no-underline hover:border-foreground hover:text-foreground"
                  >
                    {section.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </aside>
    </div>
  );
}

function ArticleBody({ parsed }: { parsed: ParsedDoc }) {
  return (
    <div className="mt-6 flex flex-col gap-2 text-[16px] leading-7">
      {parsed.lead ? (
        <div className="text-lg text-muted-foreground">
          <ChatMarkdown>{parsed.lead}</ChatMarkdown>
        </div>
      ) : null}
      {parsed.sections.map((section) => (
        <section key={section.id} id={section.id} className="scroll-mt-28 pt-6">
          <h2 className="text-[1.65rem] leading-tight font-medium tracking-tight">
            <a href={`#${section.id}`} className="text-foreground no-underline">
              {section.title}
            </a>
          </h2>
          <div className="mt-3">
            <ChatMarkdown>{section.body}</ChatMarkdown>
          </div>
        </section>
      ))}
    </div>
  );
}

function PagerLink({
  to,
  label,
  title,
  direction,
}: {
  to: string;
  label: string;
  title: string;
  direction: "previous" | "next";
}) {
  const next = direction === "next";
  return (
    <Link
      to={to}
      className={cn(
        "flex flex-col gap-1 rounded-xl border border-border p-4 text-foreground no-underline transition-colors hover:border-foreground/30",
        next ? "items-end text-right sm:col-start-2" : "items-start",
      )}
    >
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {next ? null : <ArrowLeft className="size-3.5" aria-hidden="true" />}
        {label}
        {next ? <ArrowRight className="size-3.5" aria-hidden="true" /> : null}
      </span>
      <span className="text-[15px] font-medium">{title}</span>
    </Link>
  );
}

function DocsSearch({
  open,
  onOpenChange,
  language,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  language: DocsLanguage;
}) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const links = useDocsLinks();
  const [index, setIndex] = useState<SearchBlock[] | null>(null);
  const [selected, setSelected] = useState(0);

  useEffect(() => {
    if (!open || index) return;
    let current = true;
    const entries = allDocEntries();
    void loadAllDocs(
      language,
      entries.map(({ section, page }) => ({ section: section.slug, page: page.slug })),
    ).then((docs) => {
      if (!current) return;
      setIndex(
        buildSearchIndex(
          entries,
          (section, page) => docs.get(`${section}/${page}`)?.markdown,
          language,
        ),
      );
    });
    return () => {
      current = false;
    };
  }, [open, index, language]);

  const hits = useMemo(() => (index ? searchDocs(index, query) : []), [index, query]);
  useEffect(() => setSelected(0), [query]);

  const go = (hit: SearchHit) => {
    onOpenChange(false);
    setQuery("");
    const { section, page, headingId } = hit.block;
    void navigate(`${links.page(section, page)}${headingId ? `#${headingId}` : ""}`);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setQuery("");
      }}
    >
      <DialogContent className="top-[12vh] translate-y-0 gap-0 p-0 sm:max-w-xl">
        <DialogHeader className="sr-only">
          <DialogTitle>
            <Trans>Search the help center</Trans>
          </DialogTitle>
        </DialogHeader>
        <div className="flex items-center gap-2 border-b border-border px-4">
          <MagnifyingGlass className="size-4 text-muted-foreground" aria-hidden="true" />
          <Input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t`Search the help center`}
            aria-label={t`Search the help center`}
            className="h-12 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setSelected((value) => Math.min(value + 1, Math.max(hits.length - 1, 0)));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setSelected((value) => Math.max(value - 1, 0));
              } else if (event.key === "Enter" && hits[selected]) {
                event.preventDefault();
                go(hits[selected]);
              }
            }}
          />
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-2">
          {query.trim().length < 2 ? (
            <SearchNote>
              <Trans>Type a word, such as “sequence” or “credits”.</Trans>
            </SearchNote>
          ) : index === null ? (
            <SearchNote>
              <Trans>Loading…</Trans>
            </SearchNote>
          ) : hits.length === 0 ? (
            <SearchNote>
              <Trans>No results</Trans>
            </SearchNote>
          ) : (
            <ul>
              {hits.map((hit, position) => (
                <li key={`${hit.block.section}/${hit.block.page}#${hit.block.headingId}`}>
                  <button
                    type="button"
                    onClick={() => go(hit)}
                    onMouseEnter={() => setSelected(position)}
                    className={cn(
                      "flex w-full flex-col gap-0.5 rounded-lg px-3 py-2 text-left",
                      position === selected ? "bg-muted" : "hover:bg-muted/60",
                    )}
                  >
                    <span className="text-sm font-medium">
                      {hit.block.pageTitle}
                      {hit.block.heading ? (
                        <span className="font-normal text-muted-foreground">
                          {" "}
                          › {hit.block.heading}
                        </span>
                      ) : null}
                    </span>
                    <span className="line-clamp-2 text-[13px] leading-5 text-muted-foreground">
                      {hit.snippet}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SearchNote({ children }: { children: ReactNode }) {
  return <p className="px-3 py-6 text-center text-sm text-muted-foreground">{children}</p>;
}

/** The help center inside the app: the same guide in the main pane, under the app's own page heading. */
export function HelpCenter({ basePath }: { basePath: string }) {
  const { t } = useLingui();
  const { pathname } = useLocation();
  const [section = "", page = ""] = pathname.slice(basePath.length).split("/").filter(Boolean);
  const language = docsLanguageFor(getActiveUiLocale());
  const scroller = useRef<HTMLDivElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const links = docsLinks(basePath);

  const entry = section && page ? findDocEntry(section, page) : undefined;
  const sectionOnly =
    section && !page ? DOC_SECTIONS.find((item) => item.slug === section) : undefined;
  if (sectionOnly?.pages[0]) {
    return <Navigate to={links.page(sectionOnly.slug, sectionOnly.pages[0].slug)} replace />;
  }
  if ((section || page) && !entry) return <Navigate to={basePath} replace />;

  return (
    <DocsBaseContext.Provider value={basePath}>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto" data-testid="help-center">
        <div className="mx-auto flex w-full max-w-[1400px] items-center gap-2 px-4 lg:px-8">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setMenuOpen(true)}
            aria-label={t`Sections`}
          >
            <List className="size-5" aria-hidden="true" />
          </Button>
          <div className="flex-1" />
          <Button variant="outline" className="rounded-full" onClick={() => setSearchOpen(true)}>
            <MagnifyingGlass className="size-4" aria-hidden="true" />
            <Trans>Search the help center</Trans>
          </Button>
        </div>
        {entry ? (
          <DocsArticle entry={entry} language={language} scroller={scroller} inApp />
        ) : (
          <DocsHome language={language} inApp />
        )}
        <DocsSearch open={searchOpen} onOpenChange={setSearchOpen} language={language} />
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetContent side="left" className="overflow-y-auto p-4">
            <SheetHeader className="p-0">
              <SheetTitle>
                <Trans>Help center</Trans>
              </SheetTitle>
            </SheetHeader>
            <DocsTree
              language={language}
              activePage={entry?.page.slug}
              activeSection={entry?.section.slug}
              all
              onNavigate={() => setMenuOpen(false)}
            />
          </SheetContent>
        </Sheet>
      </div>
    </DocsBaseContext.Provider>
  );
}
