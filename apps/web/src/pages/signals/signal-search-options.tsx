import { Input, NativeSelect, NativeSelectOption } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import type { SearchWindow, SignalSearchOptions } from "../../lib/signals/use-monitor-prompt";
import { SEARCH_WINDOWS } from "../../lib/signals/use-monitor-prompt";

/** For job openings: how recent they must be, and one job to look for. */
export function SignalSearchOptionsField({
  value,
  onChange,
}: {
  value: SignalSearchOptions;
  onChange: (next: SignalSearchOptions) => void;
}) {
  const { t } = useLingui();
  const labels: Record<SearchWindow, string> = {
    "last-run": t`Since the last run`,
    "24h": t`Last 24 hours`,
    "48h": t`Last 48 hours`,
    "72h": t`Last 72 hours`,
    "7d": t`Last 7 days`,
    "30d": t`Last 30 days`,
  };
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <NativeSelect
        aria-label={t`Posted`}
        value={value.window}
        className="w-full"
        onChange={(event) => onChange({ ...value, window: event.target.value as SearchWindow })}
      >
        {SEARCH_WINDOWS.map((window) => (
          <NativeSelectOption key={window} value={window}>
            {labels[window]}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <Input
        aria-label={t`Job title`}
        placeholder={t`Job title (optional)`}
        value={value.role}
        maxLength={120}
        onChange={(event) => onChange({ ...value, role: event.target.value })}
      />
    </div>
  );
}
