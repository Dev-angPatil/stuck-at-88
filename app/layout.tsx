import type { Metadata, Viewport } from "next";
import { National_Park } from "next/font/google";
import "./globals.css";

const park = National_Park({ subsets: ["latin"], variable: "--park", display: "swap" });

export const metadata: Metadata = {
  title: "Stuck at 0.88",
  description:
    "A game about the Kaggle plateau. Reach 0.88 in minutes, then try to break 0.91. The models really train in your browser.",
};

export const viewport: Viewport = { themeColor: "#1d2747" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={park.variable}>
      <body>{children}</body>
    </html>
  );
}
