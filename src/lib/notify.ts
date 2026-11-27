import nodemailer, { type Transporter } from 'nodemailer';
import { Importer } from '@/models/Importer';
import { connectDB } from './db';

// E-mail goes out through the SMTP server in SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS (sender: MAIL_FROM).
// Without SMTP_HOST nothing is sent: the message is only written to the server log, and sendMail returns false.
let transport: Transporter | null = null;
const smtp = () => {
  if (!process.env.SMTP_HOST) return null;
  const port = Number(process.env.SMTP_PORT || 587);
  return (transport ||= nodemailer.createTransport({
    host: process.env.SMTP_HOST, port, secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' } : undefined,
  }));
};
export const mailConfigured = () => !!process.env.SMTP_HOST;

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
    await t.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, text: `${body}${portal}\n\n-- EODC cell (automated message, please do not reply)` });
    console.log(`[MAIL sent] to=${to} | ${subject}`);
    return true;
  } catch (e) {
    console.error(`[MAIL failed] to=${to} | ${subject} | ${(e as Error).message}`);
    return false;
  }
}
