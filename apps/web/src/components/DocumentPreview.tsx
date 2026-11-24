import { Spinner } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { SandboxedHtmlViewer } from "./SandboxedHtmlViewer";

export const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PLAIN_TEXT_MIME_TYPES = new Set(["text/plain", "application/json"]);

export function isPlainTextPreviewMimeType(mimeType: string): boolean {
  return PLAIN_TEXT_MIME_TYPES.has(mimeType);
}

// The page a Word document reads on: system colors, so nothing here is a product color.
const DOCUMENT_STYLE = `<style>
body { margin: 0; background: Canvas; color: CanvasText; font: 16px/1.6 system-ui, sans-serif; }
main { box-sizing: border-box; max-width: 760px; margin: 0 auto; padding: 40px 32px; overflow-wrap: anywhere; }
table { border-collapse: collapse; margin: 16px 0; }
td, th { border: 1px solid GrayText; padding: 4px 8px; vertical-align: top; }
img { max-width: 100%; height: auto; }
</style>`;

/**
 * A Word document turned into HTML in the browser. The converter loads only when one is opened, and the result shows
 * in the sandboxed viewer, which runs no network and keeps links from leaving the preview.
 */
export function DocxPreview({ bytes, title }: { bytes: Uint8Array; title: string }) {
  const { t } = useLingui();
  const [state, setState] = useState<{ html: string } | { failed: true } | null>(null);
  useEffect(() => {
    let cancelled = false;
    setState(null);
    void import("mammoth")
      .then(({ default: mammoth }) => mammoth.convertToHtml({ arrayBuffer: bytes.slice().buffer }))
      .then((result) => {
        if (!cancelled) setState({ html: result.value });
      })
      .catch(() => {
        if (!cancelled) setState({ failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [bytes]);
  if (!state) {
    return (
      <div className="grid h-full place-items-center text-muted-foreground">
        <Spinner aria-label={t`Loading preview…`} />
      </div>
    );
  }
  if ("failed" in state) {
    return (
      <p role="alert" className="m-5 text-sm text-destructive">
        {t`Could not load this file.`}
      </p>
    );
  }
  return <SandboxedHtmlViewer html={`${DOCUMENT_STYLE}<main>${state.html}</main>`} title={title} />;
}

/** Plain text as written; JSON laid out with indentation when it parses. */
export function PlainTextPreview({ bytes, mimeType }: { bytes: Uint8Array; mimeType: string }) {
  const text = new TextDecoder("utf-8").decode(bytes);
  return (
    <pre className="h-full overflow-auto px-8 py-8 font-mono text-[13px] leading-6 whitespace-pre-wrap break-words text-foreground">
      {mimeType === "application/json" ? indentedJson(text) : text}
    </pre>
  );
}

function indentedJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}
