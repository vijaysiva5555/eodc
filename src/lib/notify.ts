import nodemailer, { type Transporter } from 'nodemailer';
import { Importer } from '@/models/Importer';
import { connectDB } from './db';

// E-mail goes out over SMTP. Two ways to set it up:
//   Gmail:      EMAIL_USER (the Gmail address) and EMAIL_PASS (a Google app password); the server defaults to smtp.gmail.com:465
//   Any server: SMTP_HOST / SMTP_PORT / SMTP_SECURE / SMTP_USER / SMTP_PASS
// MAIL_FROM sets the sender shown to the importer. With neither set nothing is sent: the message is only written
// to the server log, and sendMail returns false.
export function mailSettings() {
  const user = process.env.SMTP_USER || process.env.EMAIL_USER || '';
  // Google shows app passwords in groups of four; the spaces are not part of the password
  const pass = process.env.SMTP_PASS || (process.env.EMAIL_PASS || '').replace(/\s+/g, '');
  const host = process.env.SMTP_HOST || (process.env.EMAIL_USER ? 'smtp.gmail.com' : '');
  if (!host) return null;
  const port = Number(process.env.SMTP_PORT || (process.env.SMTP_HOST ? 587 : 465));
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465;
  return { host, port, secure, auth: user ? { user, pass } : undefined, from: process.env.MAIL_FROM || (user ? `EODC Cell <${user}>` : undefined) };
}
let transport: Transporter | null = null;
const smtp = () => {
  const m = mailSettings();
  if (!m) return null;
  return (transport ||= nodemailer.createTransport({ host: m.host, port: m.port, secure: m.secure, auth: m.auth }));
};
export const mailConfigured = () => !!mailSettings();

// to: explicit address(es), or null with iec to write to the importer (main e-mail plus the alternative e-mail, when set).
// Returns true when the mail server accepted the message. Never throws: a mail problem must not undo the action that sent it.
export async function sendMail(to: string | null, subject: string, body: string, iec?: string): Promise<boolean> {
  try {
    await connectDB();
    if (!to && iec) {
      const imp = await Importer.findOne({ iec }).select('email altEmail').lean() as any;
      to = [imp?.email, imp?.altEmail].filter(Boolean).join(', ') || null;
    }
    const t = smtp();
    if (!to || !t) { console.log(`[MAIL not sent: ${!to ? 'no address' : 'SMTP not configured'}] to=${to} | ${subject} | ${body}`); return false; }
    const portal = process.env.PORTAL_URL ? `\n\nEODC Portal: ${process.env.PORTAL_URL}` : '';
    await t.sendMail({ from: mailSettings()?.from, to, subject, text: `${body}${portal}\n\n-- EODC cell (automated message, please do not reply)` });
    console.log(`[MAIL sent] to=${to} | ${subject}`);
    return true;
  } catch (e) {
    console.error(`[MAIL failed] to=${to} | ${subject} | ${(e as Error).message}`);
    return false;
  }
}
