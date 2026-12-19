import { renderEmail } from '../../integrations/email-layout.js';
import type { Mail } from '../../integrations/mailer.js';

/** Plain, specific email copy. Every message has a text part; the HTML comes from the shared layout. */

export function verifyEmailMail(to: string, name: string, link: string): Mail {
  const lines = [`Hi ${name},`, 'Confirm this is your email address and you can start scanning. The link works once and expires in 24 hours.'];
  const ignore = "If you didn't create a ShipCheck account, you can ignore this email.";
  return {
    kind: 'verify-email',
    to,
    subject: 'Confirm your email for ShipCheck',
    text: `${lines.join('\n\n')}\n\n${link}\n\n${ignore}`,
    html: renderEmail({ title: 'Confirm your email', paragraphs: lines, action: { href: link, label: 'Confirm my email' }, note: ignore }),
  };
}

export function welcomeMail(to: string, name: string, link: string): Mail {
  const lines = [`Hi ${name},`, "You're all set. Paste your site's link, and in about two minutes you'll see what's broken, why it matters, and a prompt you can paste into your AI tool to fix it."];
  return {
    kind: 'welcome',
    to,
    subject: 'Welcome to ShipCheck',
    text: `${lines.join('\n\n')}\n\n${link}`,
    html: renderEmail({ title: 'Ready when you are', paragraphs: lines, action: { href: link, label: 'Scan my site' } }),
  };
}

export function resetOtpMail(to: string, code: string, minutes: number): Mail {
  const lines = [`Here is your code to reset your ShipCheck password. It works for ${minutes} minutes.`, "If you didn't ask for this, you can ignore this email. Your password hasn't changed."];
  return {
    kind: 'reset-otp',
    to,
    subject: `${code} is your ShipCheck reset code`,
    text: `${lines[0]}\n\n${code}\n\n${lines[1]}`,
    html: renderEmail({ title: 'Your reset code', paragraphs: [lines[0]!], code, note: lines[1], preview: `${code} is your code. It works for ${minutes} minutes.` }),
  };
}

export function passwordChangedMail(to: string, name: string): Mail {
  const lines = [`Hi ${name},`, 'Your ShipCheck password was just changed, and your other devices were signed out.', "If this wasn't you, reset your password straight away from the sign-in page."];
  return { kind: 'password-changed', to, subject: 'Your ShipCheck password was changed', text: lines.join('\n\n'), html: renderEmail({ title: 'Password changed', paragraphs: lines }) };
}

export function scanDoneMail(to: string, name: string, host: string, score: number, badge: string, link: string): Mail {
  const lines = [`Hi ${name},`, `Your scan of ${host} is ready: ${score} out of 100 (${badge}).`];
  return { kind: 'scan-done', to, subject: `${host} scored ${score}: your ShipCheck report is ready`, text: `${lines.join('\n\n')}\n\n${link}`, html: renderEmail({ title: `${host} scored ${score}`, paragraphs: lines, action: { href: link, label: 'See the report' } }) };
}
