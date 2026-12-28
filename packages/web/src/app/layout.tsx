import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { TooltipProvider } from "@/components/ui/tooltip";
import { isDesktop } from "@/lib/save-file";
import { siteUrl } from "@/lib/site-url";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

const title = "Utraxis 3D — Turn text, images and models into 3D";
const description = "Type text or drop an SVG, an image or a 3D model. Change every color, animate, then export a 4K image, a video or a 3D print. Free, no account needed.";

export const metadata: Metadata = {
  title,
  description,
  applicationName: "Utraxis 3D",
  metadataBase: new URL(siteUrl),
  openGraph: { title, description, url: "/", siteName: "Utraxis 3D", type: "website" },
  twitter: { card: "summary_large_image", title, description },
  keywords: ["3d", "svg", "react", "three.js", "embed", "webgl", "3d text", "emoji", "image to 3d", "svg to 3d", "stl", "step", "3mf", "free"],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`dark ${geistSans.variable} ${geistMono.variable}`}>
      <body className="antialiased">
        <TooltipProvider delayDuration={700}>{children}</TooltipProvider>
        {/* Its script only exists where Vercel serves the site */}
        {!isDesktop && process.env.VERCEL && <Analytics />}
      </body>
    </html>
  );
}
