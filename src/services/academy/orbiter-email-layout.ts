/**
 * Shared HTML shell for Arbiter emails, mirroring the ChessManager password-reset
 * template (docs/email): light card, fixed-light logo badge, blue CTA, security
 * note, fallback link and footer, with dark-mode progressive enhancement.
 * All dynamic strings passed in must already be HTML-escaped.
 */
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const LOGO = "https://chessmanager.in/email/chessmanager-email-logo-light.png";

export interface EmailShellInput {
  title: string;
  preheader: string;
  eyebrow: string;
  heading: string;
  bodyHtml: string;
  ctaLabel: string;
  ctaUrl: string;
  noteTitle: string;
  noteHtml: string;
  footerReason: string;
}

export const emailParagraph = (html: string, muted = false, margin = "0 0 10px 0") =>
  `<p class="${muted ? "email-muted" : "email-text"}" style="margin:${margin}; font-family:${FONT}; font-size:15px; line-height:24px; color:${muted ? "#6E6E73" : "#1D1D1F"};">${html}</p>`;

export const emailList = (title: string, items: string[]) =>
  items.length === 0
    ? ""
    : `<p class="email-text" style="margin:16px 0 4px 0; font-family:${FONT}; font-size:13px; line-height:20px; font-weight:600; color:#1D1D1F;">${title}</p><ul class="email-muted" style="margin:0 0 10px 0; padding-left:20px; font-family:${FONT}; font-size:15px; line-height:24px; color:#6E6E73;">${items
        .map((n) => `<li style="margin:2px 0;">${n}</li>`)
        .join("")}</ul>`;

export function renderEmailShell(i: EmailShellInput): string {
  return `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="en"><head><meta charset="utf-8" /><meta http-equiv="X-UA-Compatible" content="IE=edge" /><meta name="viewport" content="width=device-width, initial-scale=1" /><meta name="color-scheme" content="light dark" /><meta name="supported-color-schemes" content="light dark" /><title>${i.title}</title>
<style>
html, body { margin: 0 !important; padding: 0 !important; width: 100% !important; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; border-collapse: collapse !important; }
img { border: 0; outline: none; text-decoration: none; -ms-interpolation-mode: bicubic; }
a { color: #0071E3; }
a[x-apple-data-detectors], .unstyle-auto-detected-links a, .aBn { border-bottom: 0 !important; cursor: default !important; color: inherit !important; text-decoration: none !important; font-size: inherit !important; font-family: inherit !important; font-weight: inherit !important; line-height: inherit !important; }
.button-table { width: auto !important; }
@media only screen and (max-width: 600px) {
  .shell { width: 100% !important; }
  .pad { padding-left: 20px !important; padding-right: 20px !important; }
  .h1 { font-size: 21px !important; line-height: 28px !important; }
  .button-table { width: 100% !important; }
  .button-link { display: block !important; width: 100% !important; box-sizing: border-box !important; }
  .meta { display: block !important; padding-top: 6px !important; text-align: left !important; }
}
:root { color-scheme: light dark; supported-color-schemes: light dark; }
@media (prefers-color-scheme: dark) {
  .email-canvas, .email-surface { background-color:#171717 !important; }
  .email-text { color:#f5f5f5 !important; }
  .email-muted { color:#b8b8be !important; }
  .email-border { border-color:#424247 !important; }
  .email-note { background-color:#242426 !important; }
  .email-link { color:#79baff !important; }
}
[data-ogsc] .email-text { color:#f5f5f5 !important; }
[data-ogsc] .email-muted { color:#b8b8be !important; }
[data-ogsc] .email-link { color:#79baff !important; }
[data-ogsb] .email-canvas, [data-ogsb] .email-surface { background-color:#171717 !important; }
[data-ogsb] .email-note { background-color:#242426 !important; }
[data-ogsc] .email-border { border-color:#424247 !important; }
</style></head>
<body class="email-canvas" style="margin:0; padding:0; background-color:#ffffff;">
<div style="display:none; max-height:0; overflow:hidden; mso-hide:all; font-size:1px; line-height:1px; color:#ffffff; opacity:0;">${i.preheader}</div>
<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="email-canvas" bgcolor="#ffffff" style="background-color:#ffffff;"><tr><td align="center" style="padding:32px 12px;">
<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="shell email-surface email-border" bgcolor="#ffffff" style="width:100%; max-width:560px; background-color:#ffffff; border:1px solid #E5E5EA; border-radius:12px;">
<tr><td class="pad email-border" style="padding:24px 32px 20px 32px; border-bottom:1px solid #E5E5EA;">
<table role="presentation" border="0" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="background-color:#ffffff; border-radius:8px;"><tr><td bgcolor="#ffffff" style="background-color:#ffffff; padding:8px 10px; border-radius:8px; line-height:0;"><img src="${LOGO}" width="240" alt="chessmanager.in" style="display:block; width:240px; max-width:100%; height:auto; border:0;" /></td></tr></table>
</td></tr>
<tr><td class="pad" style="padding:32px 32px 8px 32px;">
<div class="email-muted" style="font-family:${FONT}; font-size:11px; letter-spacing:1.4px; text-transform:uppercase; color:#AEAEB2; padding-bottom:10px;">${i.eyebrow}</div>
<h1 class="h1 email-text" style="margin:0 0 12px 0; font-family:${FONT}; font-size:24px; line-height:31px; font-weight:700; color:#1D1D1F; letter-spacing:0;">${i.heading}</h1>
${i.bodyHtml}
<table role="presentation" border="0" cellpadding="0" cellspacing="0" class="button-table" style="border-collapse:separate; line-height:100%; margin:16px 0 26px 0;"><tr><td align="center" bgcolor="#0071E3" style="border-radius:8px; background-color:#0071E3; mso-padding-alt:0;"><a class="button-link" href="${i.ctaUrl}" target="_blank" rel="noopener" style="display:inline-block; padding:14px 30px; font-family:${FONT}; font-size:15px; font-weight:600; line-height:1; color:#ffffff; text-decoration:none; border-radius:8px; background-color:#0071E3;">${i.ctaLabel}</a></td></tr></table>
<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="email-note email-border" bgcolor="#FAFAFA" style="border-collapse:collapse; background-color:#FAFAFA; border:1px solid #E5E5EA; border-radius:8px;"><tr><td class="email-muted" style="padding:16px 18px; font-family:${FONT}; font-size:13px; line-height:21px; color:#6E6E73;"><strong class="email-text" style="color:#1D1D1F; font-weight:600;">${i.noteTitle}</strong><br />${i.noteHtml}</td></tr></table>
<p class="email-muted" style="margin:22px 0 6px 0; font-family:${FONT}; font-size:13px; line-height:20px; color:#6E6E73;">If the button doesn&rsquo;t work, copy and paste this link into your browser:</p>
<p class="email-link" style="margin:0 0 4px 0; font-family:'SF Mono', Menlo, Consolas, 'Courier New', monospace; font-size:12px; line-height:19px; color:#0071E3; word-break:break-all; word-wrap:break-word;"><a class="email-link" href="${i.ctaUrl}" target="_blank" rel="noopener" style="color:#0071E3; text-decoration:underline; word-break:break-all;">${i.ctaUrl}</a></p>
</td></tr>
<tr><td class="pad email-border" style="padding:26px 32px 28px 32px; border-top:1px solid #E5E5EA;">
<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%"><tr><td align="left" style="font-family:${FONT};"><div class="email-text" style="font-size:13px; font-weight:700; color:#1D1D1F; line-height:19px;"><a class="email-text" href="https://chessmanager.in" target="_blank" rel="noopener" style="color:#1D1D1F; text-decoration:none;">chessmanager.in</a></div><div class="email-muted" style="font-size:12px; line-height:18px; color:#AEAEB2; padding-top:2px;">Chess tournament management</div></td><td align="right" valign="top" class="meta email-muted" style="font-family:${FONT}; font-size:12px; line-height:18px; color:#AEAEB2;">&copy;&nbsp;2026</td></tr>
<tr><td class="email-muted" colspan="2" style="padding-top:14px; font-family:${FONT}; font-size:12px; line-height:18px; color:#AEAEB2;">${i.footerReason} This mailbox is not monitored, so please don&rsquo;t reply.</td></tr></table>
</td></tr>
</table></td></tr></table>
</body></html>`;
}
