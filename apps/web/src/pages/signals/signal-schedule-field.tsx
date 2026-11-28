import { Button, Input, NativeSelect, NativeSelectOption } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import type { SignalFrequency, SignalSchedule } from "../../lib/signals/signal-schedule";
import { SIGNAL_FREQUENCIES } from "../../lib/signals/signal-schedule";

/** Monday first, as the week reads in Brazil; the numbers are cron's (0 = Sunday). */
const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;
const MONTH_DAYS = Array.from({ length: 28 }, (_, index) => index + 1);

/** When a signal runs: how often, on which days and at what hour, with no cron to write. */
export function SignalScheduleField({
  value,
  onChange,
}: {
  value: SignalSchedule;
  onChange: (next: SignalSchedule) => void;
}) {
  const { t, i18n } = useLingui();
  const locale = i18n?.locale || "pt-BR";
  const labels: Record<SignalFrequency, string> = {
    "business-days": t`Every business day`,
    daily: t`Every day`,
    weekly: t`Every week`,
    monthly: t`Every month`,
  };
  // 2024-01-07 was a Sunday, so day 0 of the week maps to it.
  const weekdayName = (day: number) =>
    new Intl.DateTimeFormat(locale, { weekday: "short" }).format(new Date(2024, 0, 7 + day));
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
        <fieldset aria-label={t`Days of the week`} className="flex flex-wrap gap-1.5">
          {WEEK.map((day) => {
            const on = value.weekdays.includes(day);
            return (
              <Button
                key={day}
                type="button"
                size="xs"
                aria-pressed={on}
                variant={on ? "default" : "outline"}
                className="rounded-full capitalize"
                onClick={() =>
                  patch({
                    // At least one day stays on, so a weekly run never has nowhere to go.
                    weekdays: on
                      ? value.weekdays.length > 1
                        ? value.weekdays.filter((item) => item !== day)
                        : value.weekdays
                      : [...value.weekdays, day],
                  })
                }
              >
                {weekdayName(day)}
              </Button>
            );
          })}
        </fieldset>
      ) : null}
    </div>
  );
}
