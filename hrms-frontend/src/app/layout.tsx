// src/app/layout.tsx
import "@/lib/ist-polyfill"; // v3.42.4 — ALL date/time renders default to IST
import type { Metadata, Viewport } from "next";
import { Poppins } from "next/font/google";
import "./globals.css";
import Providers from "@/components/providers";

const poppins = Poppins({ 
  subsets: ["latin"],
  variable: "--font-sans",
  weight: ["300", "400", "500", "600", "700", "800", "900"],
  display: "swap",
});

// Professional SEO & OpenGraph Metadata
export const metadata: Metadata = {
  title: {
    default: "GlobizHR — Modern Workforce & Payroll Engine",
    template: "%s | GlobizHR",
  },
  description: "Enterprise human resource management system featuring automated payroll, smart attendance tracking, leave policies, and secure employee directories.",
  keywords: ["HRMS", "Payroll Software", "Attendance Tracking", "HR Management", "Next.js HRMS"],
  authors: [{ name: "GlobizHR Engineering" }],
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "https://globizhr.com",
    title: "GlobizHR — Modern Workforce & Payroll Engine",
    description: "Manage your people, not just your paperwork. Unified payroll, attendance, and team success.",
    siteName: "GlobizHR",
  },
  twitter: {
    card: "summary_large_image",
    title: "GlobizHR",
    description: "Enterprise human resource management system.",
  },
  icons: {
    // v3.8 fix: /icon.png and /apple-icon.png never existed in /public and
    // produced 404 console errors on every page. Only reference files that
    // actually ship; a super-admin custom favicon is applied client-side by
    // BrandingFaviconBoot (see src/lib/use-branding.ts).
    icon: [
      { url: "/favicon.ico" },
      { url: "/favicon.png", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: "#0066B2", // Matches GlobizHR vivid brand blue
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${poppins.variable} ${poppins.className} h-full antialiased font-sans`}
      suppressHydrationWarning
    >
      <body className={`${poppins.className} min-h-full flex flex-col font-sans bg-background text-foreground selection:bg-primary/30 selection:text-foreground`}>
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  );
}
