const wibDate = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Asia/Jakarta",
});

export function firstWeddingDate(
  events: readonly { startsAt: string | null }[],
) {
  const dates = events.flatMap(({ startsAt }) =>
    startsAt && Number.isFinite(Date.parse(startsAt))
      ? [Date.parse(startsAt)]
      : [],
  );
  if (!dates.length) return null;
  const date = new Date(Math.min(...dates));
  return { iso: date.toISOString(), label: wibDate.format(date) };
}
