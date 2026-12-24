import type { Metadata } from 'next';
import { ReactNode } from 'react';
import { fontVariables } from '../utils/font';
import './globals.css';

const title = 'Silicon Studio: RTL to GDSII on Mac and Windows';
const description =
  'A chip-design IDE on open EDA tools, with an assistant that runs locally and reads your reports.';

export const metadata: Metadata = {
  metadataBase: new URL('https://silicon-studio-hazel.vercel.app'),
  title,
  description,
  icons: { icon: '/images/silicon/icon.png' },
  openGraph: {
    type: 'website',
    title,
    description,
    images: [{ url: '/images/silicon/editor.png', width: 1600, height: 1000 }],
  },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${fontVariables} overflow-x-clip antialiased`}>{children}</body>
    </html>
  );
}
