import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { getActiveUiLocale } from "../lib/i18n";
import { docsFor } from "./docs-content";

/** The guide to how the app works, in the person's language, inside the app. */
export function DocsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const sections = docsFor(getActiveUiLocale());
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            <Trans>Help</Trans>
          </DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-5 text-sm leading-relaxed">
          {sections.map((section) => (
            <section
              key={section.id}
              data-testid={`docs-${section.id}`}
              className="flex flex-col gap-2"
            >
              <h3 className="font-medium text-foreground">{section.title}</h3>
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph} className="text-muted-foreground">
                  {paragraph}
                </p>
              ))}
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
