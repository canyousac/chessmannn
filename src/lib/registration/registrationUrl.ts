// Put the new registration's public token into the address bar (`?r=`), so a
// refresh, a closed tab or a revisit reloads that registration from the server
// instead of showing a blank form. The token is the same secure link the
// status page already uses; no other participant data enters the URL.
export function rememberRegistrationInUrl(registrationToken: string): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("r", registrationToken);
    url.searchParams.delete("new");
    url.searchParams.delete("step");
    window.history.replaceState(window.history.state, "", url.toString());
  } catch {
    // Best effort; the local resume snapshot still covers this device.
  }
}
