import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Absolute Jersey — Order Lookup",
  description:
    "Search and track your Absolute Jersey custom jersey orders. Jersey for being absolutely chula!",
  keywords: [
    "jersey",
    "custom jersey",
    "order lookup",
    "absolute jersey",
    "chula",
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable}>
      <body>{children}<Analytics /></body>
    </html>
  );
}
