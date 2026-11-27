import './globals.css';
import { EB_Garamond, IBM_Plex_Sans } from 'next/font/google';

// Fonts used in the mock-up deck: IBM Plex Sans (UI) and EB Garamond (portal title).
// next/font serves them from this site at build time, so pages no longer wait on Google Fonts.
const plex = IBM_Plex_Sans({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-plex', display: 'swap' });
const garamond = EB_Garamond({ subsets: ['latin'], weight: ['500', '600'], variable: '--font-garamond', display: 'swap' });

export const metadata = { title: 'EODC Portal' };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${plex.variable} ${garamond.variable}`}>
      <body>{children}</body>
    </html>
  );
}
