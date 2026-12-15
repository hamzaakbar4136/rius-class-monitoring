import type { Metadata, Viewport } from "next";
import PwaRegister from "./pwa-register";
import "./globals.css";

export const metadata: Metadata = {
  title: "RIUS Class Monitor",
  description: "University timetable import and class monitoring",
  manifest: "/manifest.json",
};

export const viewport: Viewport = {
  themeColor: "#2f6548",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body><PwaRegister />{children}</body>
    </html>
  );
}
