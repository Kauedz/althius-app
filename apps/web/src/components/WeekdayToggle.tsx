import { Button } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";

/** Monday first, as the week reads in Brazil; the numbers are cron's (0 = Sunday). */
const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;

/** The days of the week a schedule runs on, as buttons; at least one stays on. */
export function WeekdayToggle({
  value,
  onChange,
}: {
  value: readonly number[];
  onChange: (days: number[]) => void;
}) {
  const { t, i18n } = useLingui();
  const locale = i18n?.locale || "pt-BR";
  // 2024-01-07 was a Sunday, so day 0 of the week maps to it.
  const weekdayName = (day: number) =>
    new Intl.DateTimeFormat(locale, { weekday: "short" }).format(new Date(2024, 0, 7 + day));
  return (
    <fieldset aria-label={t`Days of the week`} className="flex flex-wrap gap-1.5">
      {WEEK.map((day) => {
        const on = value.includes(day);
        return (
          <Button
            key={day}
            type="button"
            size="xs"
            aria-pressed={on}
            variant={on ? "default" : "outline"}
            className="rounded-full capitalize"
            onClick={() =>
              onChange(
                on
                  ? value.length > 1
                    ? value.filter((item) => item !== day)
                    : [...value]
                  : [...value, day],
              )
            }
          >
            {weekdayName(day)}
          </Button>
        );
      })}
    </fieldset>
  );
}
