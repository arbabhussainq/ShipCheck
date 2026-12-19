/**
 * One HTML layout for every email, in the Sunny pop colours. Table layout and inline styles keep it steady in
 * Gmail, Outlook and phone apps. No images, no trackers; every email also has a plain-text part.
 */

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const C = { bg: '#F5F7FC', card: '#FFFFFF', ink: '#141A2E', soft: '#4A5272', line: '#E2E6F3', cobalt: '#2F5BFF', sunny: '#FFD23F', well: '#EEF1FA' };
const SANS = "'Figtree','Segoe UI',Helvetica,Arial,sans-serif";
const DISPLAY = "'Gabarito','Figtree','Segoe UI',Helvetica,Arial,sans-serif";

export type EmailContent = {
  title: string;
  preview?: string;
  paragraphs: string[];
  code?: string;
  action?: { href: string; label: string };
  note?: string;
};

export function renderEmail(c: EmailContent): string {
  const e = escapeHtml;
  const p = (t: string) => `<p style="margin:0 0 16px;font:16px/1.6 ${SANS};color:${C.ink}">${e(t)}</p>`;
  const preview = c.preview ?? c.paragraphs[0] ?? c.title;
  const code = c.code
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 22px"><tr><td style="background:${C.sunny};border-radius:14px;padding:16px 22px;font:800 32px/1 ${DISPLAY};letter-spacing:8px;color:${C.ink}">${e(c.code)}</td></tr></table>`
    : '';
  const action = c.action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 6px"><tr><td style="background:${C.cobalt};border-radius:14px"><a href="${e(c.action.href)}" style="display:inline-block;padding:15px 26px;font:700 16px/1 ${SANS};color:#ffffff;text-decoration:none;border-radius:14px">${e(c.action.label)}</a></td></tr></table>
<p style="margin:14px 0 0;font:13px/1.5 ${SANS};color:${C.soft}">Button not working? Paste this into your browser:<br><a href="${e(c.action.href)}" style="color:${C.soft};word-break:break-all">${e(c.action.href)}</a></p>`
    : '';
  const logo = `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:${C.cobalt};border-radius:9px;width:30px;height:30px;text-align:center;font:800 18px/30px ${DISPLAY};color:#fff">&#10003;</td><td style="padding-left:10px;font:800 22px/1 ${DISPLAY};letter-spacing:-0.4px;color:${C.ink}">ShipCheck</td></tr></table>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${e(c.title)}</title></head>
<body style="margin:0;padding:0;background:${C.bg}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.bg}">${e(preview)}</div>
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:${C.bg}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:540px">
<tr><td style="padding:0 6px 18px">${logo}</td></tr>
<tr><td style="background:${C.card};border:1px solid ${C.line};border-radius:24px;padding:34px 30px">
<h1 style="margin:0 0 18px;font:800 28px/1.15 ${DISPLAY};letter-spacing:-0.5px;color:${C.ink}">${e(c.title)}</h1>
${c.paragraphs.map(p).join('')}${code}${action}
</td></tr>
${c.note ? `<tr><td style="padding:20px 6px 0;font:13px/1.55 ${SANS};color:${C.soft}">${e(c.note)}</td></tr>` : ''}
</table></td></tr></table>
</body></html>`;
}
