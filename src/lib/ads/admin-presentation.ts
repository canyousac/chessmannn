export function adHost(raw: string): string {
  try {
    return new URL(raw).hostname.replace(/^www\./, "");
  } catch {
    return raw;
  }
}

export function adLocalTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function adSchedule(start: string | null, end: string | null): string {
  const format = (date: string) =>
    new Date(date).toLocaleString(undefined, {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    });
  return [start ? `Starts ${format(start)}` : "", end ? `Ends ${format(end)}` : ""]
    .filter(Boolean)
    .join(" · ");
}
