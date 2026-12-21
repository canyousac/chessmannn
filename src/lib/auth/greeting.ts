/**
 * Time-based greeting for the authentication pages. Always derived from the
 * visitor's local clock (never server time).
 *
 * Boundaries: 05:00–11:59 morning, 12:00–16:59 afternoon,
 *             17:00–20:59 evening, 21:00–04:59 "Welcome" (never "Good
 *             night", which reads as a farewell).
 */
export function greetingForHour(hour: number): string {
  if (hour >= 5 && hour < 12) return "Good morning 👋";
  if (hour >= 12 && hour < 17) return "Good afternoon 👋";
  if (hour >= 17 && hour < 21) return "Good evening 👋";
  return "Welcome 👋";
}

export function localGreeting(now: Date = new Date()): string {
  return greetingForHour(now.getHours());
}
