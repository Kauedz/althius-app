import { Input, NativeSelect, NativeSelectOption } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { WeekdayToggle } from "../../components/WeekdayToggle";
import type { SignalFrequency, SignalSchedule } from "../../lib/signals/signal-schedule";
import { SIGNAL_FREQUENCIES } from "../../lib/signals/signal-schedule";

const MONTH_DAYS = Array.from({ length: 28 }, (_, index) => index + 1);

/** When a signal runs: how often, on which days and at what hour, with no cron to write. */
export function SignalScheduleField({
  value,
  onChange,
}: {
  value: SignalSchedule;
  onChange: (next: SignalSchedule) => void;
}) {
  const { t } = useLingui();
  const labels: Record<SignalFrequency, string> = {
    "business-days": t`Every business day`,
    daily: t`Every day`,
    weekly: t`Every week`,
    monthly: t`Every month`,
  };
  const patch = (next: Partial<SignalSchedule>) => onChange({ ...value, ...next });
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect
          aria-label={t`Frequency`}
          value={value.frequency}
          onChange={(event) => patch({ frequency: event.target.value as SignalFrequency })}
        >
          {SIGNAL_FREQUENCIES.map((frequency) => (
            <NativeSelectOption key={frequency} value={frequency}>
              {labels[frequency]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {value.frequency === "monthly" ? (
          <NativeSelect
            aria-label={t`Day of the month`}
            value={String(value.monthDay)}
            onChange={(event) => patch({ monthDay: Number(event.target.value) })}
          >
            {MONTH_DAYS.map((day) => (
              <NativeSelectOption key={day} value={String(day)}>
                {t`Day ${day}`}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        ) : null}
        <Input
          type="time"
          aria-label={t`Time of day`}
          value={value.time}
          onChange={(event) => patch({ time: event.target.value })}
          className="w-28"
        />
      </div>
      {value.frequency === "weekly" ? (
        <WeekdayToggle value={value.weekdays} onChange={(weekdays) => patch({ weekdays })} />
      ) : null}
    </div>
  );
}
