import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { SettingsRow } from "../components/SettingsRows";
import { authClient } from "../lib/auth";

const PHOTO_SIZE = 256;

/** The picked file as a small square JPEG data URL, so the picture needs no file storage of its own. */
async function squarePhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = PHOTO_SIZE;
  canvas.height = PHOTO_SIZE;
  canvas
    .getContext("2d")
    ?.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      PHOTO_SIZE,
      PHOTO_SIZE,
    );
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}

export function ProfilePhotoRow({
  image,
  onSaved,
}: {
  image?: string | null;
  onSaved?: () => Promise<void>;
}) {
  const { t } = useLingui();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(next: string | null) {
    setPending(true);
    setError(null);
    try {
      const result = await authClient.updateUser({ image: next });
      if (result.error) throw new Error(result.error.message);
      await onSaved?.();
    } catch {
      setError(t`Could not update photo`);
    } finally {
      setPending(false);
    }
  }

  /** The picker is made on demand, so the settings form keeps no file field of its own. */
  function choosePhoto() {
    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept = "image/png,image/jpeg,image/webp";
    picker.onchange = () => {
      const file = picker.files?.[0];
      if (file) void squarePhoto(file).then(save, () => setError(t`Could not update photo`));
    };
    picker.click();
  }

  return (
    <SettingsRow
      label={
        <>
          <p>
            <Trans>Photo</Trans>
          </p>
          {error ? (
            <p role="alert" className="mt-0.5 text-[12.5px] text-destructive">
              {error}
            </p>
          ) : null}
        </>
      }
      control={
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" disabled={pending} onClick={choosePhoto}>
            <Trans>Change</Trans>
          </Button>
          {image ? (
            <Button variant="ghost" size="sm" disabled={pending} onClick={() => void save(null)}>
              <Trans>Remove</Trans>
            </Button>
          ) : null}
        </div>
      }
    />
  );
}
