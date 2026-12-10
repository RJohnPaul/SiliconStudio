import type { Metadata } from 'next';
import { ReactNode, Suspense } from 'react';
import SmoothScrollProvider from '../components/animation/smooth-scroll';
import SiteFooter from '../components/silicon/site-footer';
import SiteNav from '../components/silicon/site-nav';
import { fontVariables } from '../utils/font';
import './globals.css';

const title = 'Silicon Studio: RTL to GDSII on your Mac';
const description =
  'A chip-design IDE on open EDA tools, with an assistant that runs on your Mac and reads your reports.';

export const metadata: Metadata = {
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
      <body className={`${fontVariables} overflow-x-clip antialiased`}>
        <Suspense>
          <SmoothScrollProvider>
            <SiteNav />
            <main className="bg-background-6 text-white">{children}</main>
            <SiteFooter />
          </SmoothScrollProvider>
        </Suspense>
      </body>
    </html>
  );
}
