import { isIdentityConfirmationRequired } from "@althius/contracts";
import { Button, Input, Spinner } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useRef, useState, useSyncExternalStore } from "react";
import {
  getAccountBackupEncryptionEnabled,
  subscribeAccountBackupEncryptionEnabled,
} from "../lib/bootstrap";
import { recheckSessionOnUnauthorized, rpc } from "../lib/rpc";
import { errorText } from "../lib/user-error";
import { SuccessPop } from "./ai/primitives";
import { useIdentityConfirmation } from "./ConfirmIdentityDialog";

const ENCRYPTED_BACKUP_MAGIC = "ALTHIUS-BACKUP-1\n";
const MIN_BACKUP_PASSWORD_CHARS = 12;

async function isEncryptedBackupFile(file: File): Promise<boolean> {
  if (file.size < ENCRYPTED_BACKUP_MAGIC.length) return false;
  const slice = file.slice(0, ENCRYPTED_BACKUP_MAGIC.length);
  const bytes =
    typeof slice.arrayBuffer === "function"
      ? await slice.arrayBuffer()
      : await new Response(slice).arrayBuffer();
  return new TextDecoder().decode(bytes) === ENCRYPTED_BACKUP_MAGIC;
}

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function AccountDataSettings({
  onImported,
  onImportAgent,
}: {
  onImported?: () => Promise<void>;
  onImportAgent?: () => void;
}) {
  const { t } = useLingui();
  const { withIdentityConfirmation, identityDialog } = useIdentityConfirmation();
  const encryptionEnabled = useSyncExternalStore(
    subscribeAccountBackupEncryptionEnabled,
    getAccountBackupEncryptionEnabled,
    getAccountBackupEncryptionEnabled,
  );
  const fileInput = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<"export" | "import" | null>(null);
  const [imported, setImported] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [encryptExport, setEncryptExport] = useState(false);
  const [exportPassword, setExportPassword] = useState("");
  const [pendingEncryptedFile, setPendingEncryptedFile] = useState<File | null>(null);
  const [importPassword, setImportPassword] = useState("");

  async function exportData() {
    if (pending) return;
    setImported(false);
    setError(null);
    if (encryptionEnabled && encryptExport && exportPassword.length < MIN_BACKUP_PASSWORD_CHARS) {
      setError(t`Use at least 12 characters for the backup password`);
      return;
    }
    setPending("export");
    const passwordForRequest = encryptionEnabled && encryptExport ? exportPassword : undefined;
    try {
      const { token, encrypted } = await withIdentityConfirmation(() =>
        rpc.export.accountToken(
          passwordForRequest !== undefined ? { password: passwordForRequest } : undefined,
        ),
      );
      setExportPassword("");
      setEncryptExport(false);
      // A download link, not a fetch, so the browser or Electron saves the stream natively.
      const link = document.createElement("a");
      link.href = `/api/account/export?token=${encodeURIComponent(token)}${encrypted ? "&encrypted=1" : ""}`;
      link.download = "";
      link.click();
    } catch (cause) {
      if (!isIdentityConfirmationRequired(cause)) setError(errorText(cause, t`Could not continue`));
    } finally {
      setPending(null);
    }
  }

  async function importData(file: File, password?: string) {
    if (pending) return;
    setPending("import");
    setImported(false);
    setError(null);
    const headers: Record<string, string> = {
      "content-type": password !== undefined ? "application/vnd.althius.backup" : "application/zip",
    };
    if (password !== undefined) {
      headers["x-backup-password-b64"] = encodeUtf8Base64(password);
    }
    try {
      const response = await fetch("/api/account/import", {
        method: "POST",
        headers,
        credentials: "include",
        body: file,
      });
      recheckSessionOnUnauthorized(response.status);
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
        setError(typeof body?.error === "string" ? body.error : t`Could not continue`);
        return;
      }
      setPendingEncryptedFile(null);
      setImportPassword("");
      await onImported?.().catch(() => undefined);
      setImported(true);
    } catch {
      setError(t`Could not reach the server`);
    } finally {
      setPending(null);
    }
  }

  async function handleFileSelected(file: File) {
    if (encryptionEnabled && (await isEncryptedBackupFile(file))) {
      setError(null);
      setImported(false);
      setImportPassword("");
      setPendingEncryptedFile(file);
      return;
    }
    await importData(file);
  }

  return (
    <div className="space-y-3" data-testid="account-data">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="outline"
          disabled={pending !== null}
          aria-busy={pending === "export"}
          onClick={() => void exportData()}
        >
          {pending === "export" ? <Spinner aria-hidden /> : null}
          <Trans>Export data</Trans>
        </Button>
        <Button
          variant="outline"
          disabled={pending !== null}
          aria-busy={pending === "import"}
          onClick={() => fileInput.current?.click()}
        >
          {pending === "import" ? <Spinner aria-hidden /> : null}
          <Trans>Import data</Trans>
        </Button>
        {onImportAgent ? (
          <Button variant="outline" disabled={pending !== null} onClick={onImportAgent}>
            <Trans>Import an agent</Trans>
          </Button>
        ) : null}
        <input
          ref={fileInput}
          type="file"
          accept={
            encryptionEnabled
              ? ".zip,.althius-backup,application/zip,application/octet-stream"
              : ".zip,application/zip"
          }
          hidden
          data-testid="account-import-file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void handleFileSelected(file);
          }}
        />
        {imported ? <SuccessPop label={t`Done`} /> : null}
      </div>
      {encryptionEnabled ? (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-[13px] text-foreground">
            <input
              type="checkbox"
              checked={encryptExport}
              disabled={pending !== null}
              onChange={(event) => {
                setEncryptExport(event.target.checked);
                if (!event.target.checked) setExportPassword("");
              }}
            />
            <Trans>Encrypt export</Trans>
          </label>
          {encryptExport ? (
            <Input
              type="password"
              value={exportPassword}
              disabled={pending !== null}
              minLength={MIN_BACKUP_PASSWORD_CHARS}
              autoComplete="new-password"
              aria-label={t`Backup password`}
              placeholder={t`Backup password (12+ characters)`}
              onChange={(event) => setExportPassword(event.target.value)}
            />
          ) : null}
        </div>
      ) : null}
      {encryptionEnabled && pendingEncryptedFile ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!importPassword) return;
            void importData(pendingEncryptedFile, importPassword);
          }}
        >
          <Input
            type="password"
            value={importPassword}
            disabled={pending !== null}
            autoComplete="current-password"
            aria-label={t`Encrypted backup password`}
            placeholder={t`Password for encrypted backup`}
            onChange={(event) => setImportPassword(event.target.value)}
          />
          <Button type="submit" disabled={pending !== null || importPassword.length === 0}>
            <Trans>Restore</Trans>
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={pending !== null}
            onClick={() => {
              setPendingEncryptedFile(null);
              setImportPassword("");
            }}
          >
            <Trans>Cancel</Trans>
          </Button>
        </form>
      ) : null}
      {error ? (
        <p role="alert" className="text-[12.5px] text-destructive">
          {error}
        </p>
      ) : null}
      {identityDialog}
    </div>
  );
}
