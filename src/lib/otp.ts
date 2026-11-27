import crypto from 'crypto';

export const generateOtp = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
// Demo mode: when DEMO_OTP is set, the IECs in DEMO_IECS (default: the seeded demo importer)
// always get that fixed OTP. Every other importer still gets a random one.
export function demoOtpFor(iec: string): string | null {
  const otp = process.env.DEMO_OTP?.trim();
  if (!otp || !/^\d{6}$/.test(otp)) return null;
  const iecs = (process.env.DEMO_IECS || 'ABCDE1234F').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  return iecs.includes(iec.toUpperCase()) ? otp : null;
}

export const hashOtp = (iec: string, otp: string) =>
  crypto.createHmac('sha256', process.env.SESSION_SECRET || '').update(`${iec}:${otp}`).digest('hex');

// TODO: plug in the SMS / email gateway here.
export async function sendOtp(_mobile: string, _email: string, otp: string) {
  if (process.env.NODE_ENV !== 'production') console.log(`[DEV] OTP: ${otp}`);
}

export const mask = {
  mobile: (m: string) => m.replace(/.(?=.{4})/g, '*'),
  email: (e: string) => e.replace(/^(.)[^@]*/, '$1****'),
};
