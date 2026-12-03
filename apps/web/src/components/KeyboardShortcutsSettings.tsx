import { Button, Kbd, KbdGroup } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import {
  chordOfEvent,
  FIXED_SHORTCUTS,
  type FixedShortcut,
  fixedShortcutChord,
  isModifierOnly,
  resolveShortcut,
  SHORTCUT_COMMANDS,
  type ShortcutChord,
  type ShortcutCommand,
  type ShortcutPlatform,
  type ShortcutRefusal,
  shortcutCaps,
  shortcutRefusal,
  withShortcut,
} from "../lib/keyboard-shortcuts";
import {
  setShortcutRecording,
  useShortcutEnvironment,
  useShortcutOverrides,
} from "../lib/use-keyboard-shortcuts";
import { SettingsGroup, SettingsRow } from "./SettingsRows";

/** Keyboard section of Settings, ported from OpenBot's KeyboardShortcutsSettings. */
function useShortcutTitles(): Record<ShortcutCommand | FixedShortcut, string> {
  const { t } = useLingui();
  return {
    globalSearch: t`Search everything`,
    newAgent: t`New bot`,
    previousChat: t`Previous chat`,
    nextChat: t`Next chat`,
    focusComposer: t`Write a message`,
    showShortcuts: t`Show keyboard shortcuts`,
    openSettings: t`Open settings`,
  };
}

export function ShortcutCaps({
  chord,
  platform,
}: {
  chord: ShortcutChord;
  platform: ShortcutPlatform;
}) {
  return (
    <KbdGroup data-testid="shortcut-caps">
      {shortcutCaps(chord, platform).map((cap) => (
        <Kbd key={cap}>{cap}</Kbd>
      ))}
    </KbdGroup>
  );
}

/** Lingui's `t` must come from useLingui() in the same scope, so the messages live in a hook. */
function useRefusalText(titles: Record<ShortcutCommand | FixedShortcut, string>) {
  const { t } = useLingui();
  return (refusal: ShortcutRefusal): string => {
    if (refusal.kind === "invalid") return t`Hold Ctrl, Alt or ⌘ and press a key.`;
    if (refusal.kind === "reserved") return t`The browser or the system already uses this one.`;
    const owner = titles[refusal.command];
    return t`Already used by “${owner}”.`;
  };
}

function ShortcutRow({
  command,
  title,
  titles,
}: {
  command: ShortcutCommand;
  title: string;
  titles: Record<ShortcutCommand | FixedShortcut, string>;
}) {
  const { t } = useLingui();
  const environment = useShortcutEnvironment();
  const [overrides, saveOverrides] = useShortcutOverrides();
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refusalText = useRefusalText(titles);
  const chord = resolveShortcut(command, overrides, environment);

  useEffect(() => {
    if (!recording) return;
    setShortcutRecording(true);
    function onKey(event: KeyboardEvent) {
      event.preventDefault();
      event.stopPropagation();
      if (isModifierOnly(event)) return;
      const plain = !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey;
      if (plain && event.key === "Escape") {
        setRecording(false);
        setError(null);
        return;
      }
      const next = chordOfEvent(event);
      const refusal = shortcutRefusal(command, next, overrides, environment);
      if (refusal) {
        setError(refusalText(refusal));
        return;
      }
      saveOverrides(withShortcut(overrides, command, next));
      setRecording(false);
      setError(null);
    }
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      setShortcutRecording(false);
    };
  }, [recording, command, overrides, environment, saveOverrides, refusalText]);

  return (
    <SettingsRow
      label={title}
      control={
        <>
          {recording ? (
            <span className="text-[13px] text-muted-foreground" aria-live="polite">
              <Trans>Press the new keys…</Trans>
            </span>
          ) : (
            <ShortcutCaps chord={chord} platform={environment.platform} />
          )}
          <Button
            variant="ghost"
            size="sm"
            aria-label={recording ? t`Cancel` : t`Change ${title}`}
            onClick={() => {
              setRecording((value) => !value);
              setError(null);
            }}
          >
            {recording ? <Trans>Cancel</Trans> : <Trans>Change</Trans>}
          </Button>
          {overrides[command] && !recording ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => saveOverrides(withShortcut(overrides, command, null))}
            >
              <Trans>Restore</Trans>
            </Button>
          ) : null}
        </>
      }
    >
      {error ? (
        <p role="alert" className="mt-1 text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
    </SettingsRow>
  );
}

export function KeyboardShortcutsSettings() {
  const titles = useShortcutTitles();
  const environment = useShortcutEnvironment();
  const [overrides, saveOverrides] = useShortcutOverrides();
  const changed = SHORTCUT_COMMANDS.some((command) => overrides[command] !== undefined);
  return (
    <div className="space-y-6" data-testid="keyboard-settings">
      <p className="px-4 text-[14px] leading-5 text-muted-foreground">
        <Trans>Use the keyboard to move around faster. Click Change and press the new keys.</Trans>
      </p>
      <SettingsGroup title={<Trans>Shortcuts</Trans>}>
        {SHORTCUT_COMMANDS.map((command) => (
          <ShortcutRow key={command} command={command} title={titles[command]} titles={titles} />
        ))}
      </SettingsGroup>
      <SettingsGroup title={<Trans>Fixed</Trans>}>
        {FIXED_SHORTCUTS.map((fixed) => (
          <SettingsRow
            key={fixed}
            label={titles[fixed]}
            control={
              <ShortcutCaps
                chord={fixedShortcutChord(fixed, environment)}
                platform={environment.platform}
              />
            }
          />
        ))}
      </SettingsGroup>
      {changed ? (
        <div className="px-4">
          <Button variant="outline" size="sm" onClick={() => saveOverrides({})}>
            <Trans>Restore all shortcuts</Trans>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
