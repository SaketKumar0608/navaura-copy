import type { Metadata } from 'next';
import './globals.css';
import { ChildProvider } from '@/components/child-context';

export const metadata: Metadata = {
  title: 'Mom’s Magic | One Plate. Two Journeys.',
  description: 'An intelligent, calming nutrition companion for mothers and infants.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800&family=Plus+Jakarta+Sans:wght@300;400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-full flex flex-col">
        <ChildProvider>{children}</ChildProvider>
      </body>
    </html>
  );
}

