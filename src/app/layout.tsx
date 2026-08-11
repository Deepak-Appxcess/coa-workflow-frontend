import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ClientWrapper } from "../components/ClientWrapper";
import { themeBootstrapScript } from "../lib/theme";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "AgendaFlow - Enterprise Agenda Management",
  description: "Modern enterprise meeting agenda management for government and municipal bodies.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      // The bootstrap script below adds the `dark` class here before React sees
      // the document, which is a mismatch React would otherwise warn about.
      suppressHydrationWarning
    >
      <head>
        {/* Applies the saved theme before the first paint — see lib/theme.ts. */}
        <script dangerouslySetInnerHTML={{ __html: themeBootstrapScript }} />
      </head>
      <body className="min-h-full flex flex-col m-0 p-0">
        <ClientWrapper>
          {children}
        </ClientWrapper>
      </body>
    </html>
  );
}
