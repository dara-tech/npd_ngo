import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "./providers";
import { CaptureProvider } from "@/app/context/CaptureContext";
import CaptureHeader from "@/components/CaptureHeader";

import { Toaster } from "@/components/ui/toaster";

export const metadata: Metadata = {
  title: "NPD NGO Capture",
  description: "Offline-first NGO capture portal for DHIS2",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="km" className="h-full overflow-hidden">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Geist:wght@100..900&family=Hanuman:wght@100;300;400;700;900&display=swap" rel="stylesheet" />
      </head>
      <body className="font-sans flex h-dvh flex-col overflow-hidden bg-background text-foreground antialiased">
        <Providers>
          <CaptureProvider>
            <CaptureHeader />
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{children}</div>
            <Toaster />
          </CaptureProvider>
        </Providers>
      </body>
    </html>
  );
}
