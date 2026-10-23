import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { getSiteUrl } from "@/lib/site";
import "./globals.css";

// latin-ext carries the kahakō in "Kōkua"; latin carries the ʻokina.
const sans = Plus_Jakarta_Sans({
  subsets: ["latin", "latin-ext"],
  variable: "--font-jakarta",
  display: "swap",
});

export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  themeColor: "#0a4d63",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: getSiteUrl(),
  title: { default: "Kōkua Counter", template: "%s | Kōkua Counter" },
  description: "Fund a meal for a Hawaiʻi student. Students redeem a meal pass at participating eateries.",
  applicationName: "Kōkua Counter",
  openGraph: {
    type: "website",
    siteName: "Kōkua Counter",
    locale: "en_US",
    title: "Kōkua Counter",
    description: "Fund a meal for a Hawaiʻi student. Students redeem a meal pass at participating eateries.",
  },
  twitter: { card: "summary_large_image", title: "Kōkua Counter", description: "Fund a meal for a Hawaiʻi student." },
  icons: {
    icon: "/icon.svg",
    shortcut: "/icon.svg",
    apple: "/icon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${sans.variable} flex min-h-screen flex-col font-sans`}
      >
        <SiteHeader />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6">{children}</main>
        <SiteFooter />
        <Analytics />
      </body>
    </html>
  );
}
