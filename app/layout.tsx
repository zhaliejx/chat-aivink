import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Aivink — the free endpoint we all share",
  description: "A shared AI workspace. Organize projects, create reusable skills, and work with AI from one endpoint.",
  applicationName: "Aivink",
  icons: {
    icon: "https://aivink.xyz/assets/logos/aivink-64.png?v=4",
    apple: "https://aivink.xyz/assets/logos/aivink-180.png?v=4"
  }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
