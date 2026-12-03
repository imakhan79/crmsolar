import type { Metadata } from "next";
import { Geist, Geist_Mono, Montserrat } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const montserrat = Montserrat({ variable: "--font-montserrat", subsets: ["latin"], weight: ["500", "600", "700", "800"] });

export const metadata: Metadata = {
  title: { default: "AE Power CRM", template: "%s · AE Power CRM" },
  description: "Solar EPC & Operations CRM for AE Power (aepower.pk) · Powering Pakistan Since 2012",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${montserrat.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        {children}
        {/* Below the 56px dashboard header so long-lived reminders never cover the bell or sign-out. */}
        <Toaster richColors position="top-right" offset={{ top: 68, right: 16 }} mobileOffset={{ top: 64 }} />
      </body>
    </html>
  );
}
