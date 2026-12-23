import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { Providers } from '@/components/Providers';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });

export const metadata: Metadata = {
  title: 'Krikbuzz Live — Real-time cricket match centre',
  description:
    'Follow live cricket ball by ball, predict the next over, compete on the leaderboard, chat with fans and ask the Match AI.',
  applicationName: 'Krikbuzz Live',
};

export const viewport: Viewport = {
  themeColor: '#050912',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="font-sans antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
