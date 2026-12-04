// Copiado do OpenBot: src/backend/agent/delivery-content.ts (routineLocalTime).

export function routineLocalTime(scheduledFor: string, timeZone: string | undefined): string[] {
  const date = new Date(scheduledFor);
  if (!timeZone || Number.isNaN(date.getTime())) return [];
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "long",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZoneName: "longOffset",
    }).formatToParts(date);
  } catch {
    return [];
  }
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((one) => one.type === type)?.value ?? "";
  const local = `${part("weekday")}, ${part("year")}-${part("month")}-${part("day")} ${part("hour")}:${part("minute")}`;
  return [
    `Local time of this run: ${local} in ${timeZone} (${part("timeZoneName")}). Read dates such as today on this clock.`,
  ];
}

