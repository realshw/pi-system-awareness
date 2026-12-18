export function prepareAwarenessDate(now = new Date()): string[] {
  const date = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(now);

  const timeZone = new Intl.DateTimeFormat("en-US", { timeZoneName: "short" })
    .formatToParts(now)
    .find((part) => part.type === "timeZoneName")?.value;

  return [`The current date is ${date}${timeZone ? ` (${timeZone})` : ""}.`];
}
