# ChessManager password recovery deployment

## Implementation

- `/auth`: existing sign-in now links to `/forgot-password` beside Password.
- `/forgot-password`: existing browser client calls `resetPasswordForEmail` with the exact production redirect `https://chessmanager.in/reset-password`. Confirmation does not disclose account existence; duplicate submissions are blocked, a 60-second UI cooldown allows resending, and provider rate limits are respected. This cooldown is not a server abuse limit: Supabase Auth must enforce those limits.
- `/reset-password`: public SSR page. The SDK processes implicit callbacks or exchanges a matching PKCE code; an early `PASSWORD_RECOVERY` listener records token-free tab-local correlation evidence. `getUser()` validates the user with Auth, and `getClaims()` verifies session claims against that evidence, including an OTP/recovery method. An ordinary password/OAuth session or URL flag alone is insufficient. Evidence expires after 30 minutes, survives same-tab refresh, clears on new sign-in/sign-out and successful reset, and is rechecked before updates. Blocked sessionStorage fails closed: request a new link in a browser allowing session storage.
- Existing eight-character minimum and matching-password validation are reused. Supabase remains authoritative for any stronger hosted password policy. `updateUser({ password })` does not send current_password. Success clears fields/evidence and signs out the local recovery session.
- No new client, schema, tokens, password tables, server email route, dependencies, or changes to existing transactional Resend sends. No change to the shared client's implicit flow or existing social sign-in configuration.

## External dashboard checklist (not automatically applied or verified)

### Resend

1. In Resend → Domains, add/verify `chessmanager.in`. Install the DNS records Resend supplies with your DNS provider; use the exact current records from that dashboard, not guessed values. Verify DKIM and SPF (and configure DMARC as appropriate).
2. Confirm the domain can send as `noreply@chessmanager.in`.
3. Use a Resend API key with sending access as the SMTP password. Existing `RESEND_API_KEY` may be reused only if it is a direct Resend key with sending permissions for this domain. A connector gateway key cannot serve as an SMTP password. Do not put credentials into app source or any `VITE_*` variable.

### Existing external Supabase project

Under Authentication → Email / SMTP Settings (dashboard labels may vary):

| Setting | Value |
| --- | --- |
| Enable custom SMTP | On |
| Sender email | `noreply@chessmanager.in` |
| Sender name | `ChessManager` |
| SMTP host | `smtp.resend.com` |
| SMTP port | `465` (TLS) |
| SMTP username | `resend` |
| SMTP password | Direct Resend API key (server-side dashboard only) |

Under Authentication → URL Configuration:

- Site URL: `https://chessmanager.in`
- Redirect URLs: add **exactly** `https://chessmanager.in/reset-password`.
- Preserve existing Google/Apple/OAuth redirect allowlist entries.
- The application intentionally sends production recovery links even from preview. Publish these pages to the production domain before testing delivery. A preview-only build cannot complete those production links.

Under Authentication → Email Templates → Reset Password:

- Subject: `Reset your ChessManager password`
- Use `docs/email/chessmanager-reset-password-email.html` for the supplied branded template with light/dark email-client support. Paste the full HTML into the existing Reset Password template; saving it in this repository does not update the hosted email template. Email appearance follows the inbox/device theme, not the website preference; clients that ignore dark-mode styles may apply their own recoloring.
- Deploy the included `public/email/` PNGs to the Vercel production site **before** installing this HTML. The template now uses `https://chessmanager.in/email/chessmanager-email-logo-light.png` and `https://chessmanager.in/email/chessmanager-email-logo-dark.png`, not Lovable preview hosting. Open both URLs in a signed-out browser and confirm they show images (HTTP 200, `image/png`). Then paste the updated HTML and request a fresh email. Previously sent emails retain their old image addresses. If images remain blocked, allow external images in the inbox; direct browser loading alone does not establish email-proxy compatibility.
- Review and replace the template with the branded HTML below. Keep `{{ .ConfirmationURL }}` unchanged: Auth verifies and consumes the token before redirecting to the allowlisted route. Do not link directly to the app without verification.
- Preserve existing OTP expiry, password requirements, CAPTCHA and rate-limit policies. Configure Auth-level recovery/email limits for expected traffic; the UI cooldown is only duplicate-request handling, not abuse protection.

```html
<!doctype html>
<html><body style="margin:0;background:#ffffff;color:#171717;font-family:Arial,sans-serif">
  <main style="max-width:480px;margin:40px auto;padding:24px">
    <h1 style="font-size:24px">ChessManager</h1>
    <h2 style="font-size:20px">Reset your password</h2>
    <p>We received a request to reset the password for your ChessManager account.</p>
    <p style="margin:28px 0"><a href="{{ .ConfirmationURL }}" style="background:#171717;color:#ffffff;padding:12px 20px;border-radius:6px;text-decoration:none;display:inline-block">Reset Password</a></p>
    <p>This link can only be used once and expires according to our account security settings.</p>
    <p>If you did not request this reset, you can ignore this email. Your password will not change.</p>
    <p style="font-size:12px;color:#666666">ChessManager · chessmanager.in</p>
  </main>
</body></html>
```

No DNS or hosted Auth settings were changed. SMTP configuration is separate from `RESEND_FROM_EMAIL`, which is used by existing transactional messages and is intentionally unchanged.

## Production 404 diagnosis (2026-10-22)

Public checks returned HTTP 200 for `https://chessmanager.in/` and `/auth`, but HTTP 404 for both `/forgot-password` and `/reset-password`, served by Vercel. Both recovery pages exist and are registered in the current source. The uploaded template correctly uses `{{ .ConfirmationURL }}`; do not replace it with an unverified app link or change token security to work around a missing deployment.

Redeploy the current source to the Vercel production project serving `chessmanager.in`. Confirm direct loads of both recovery pages no longer return 404 (a reset page without a recovery token should display an invalid-link message). If they still return 404, check the deployed commit, build logs and generated routing output. Preserve the production Site URL and exact recovery redirect allowlist above, then request a fresh recovery email; do not reuse a consumed link. Production deployment and hosted settings were not changed here.

## Real production acceptance test (requires dashboard setup and production deployment)

1. Request recovery for an account you control; confirm identical in-app confirmation for an unregistered address.
2. In Resend, confirm delivery and the `ChessManager <noreply@chessmanager.in>` sender. Check the actual inbox, including spam.
3. Follow the email once. Confirm `/reset-password` on production, verified recovery form, and removal of sensitive address-bar values. Refresh in the same tab before changing the password.
4. Check mismatch, fewer than eight characters, visibility toggles, and stronger hosted password policy. Save once and confirm success/sign-out.
5. Sign in with the new password; verify the old password is rejected. Do not record passwords or tokens in logs/screenshots.
6. Try the consumed email link and an expired link: neither may show the form. Direct load without recovery evidence must be invalid, including while ordinarily signed in.
7. Verify existing email/password and configured Google/Apple flows, desktop/phone, direct refresh and light/dark themes.

Delivery, real recovery session updates, new-password sign-in, configured providers, and hosted SMTP/template/allowlist settings cannot be established from source or mocked tests; record their actual results only after this checklist is run against the configured production service.