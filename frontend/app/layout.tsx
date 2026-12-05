import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Intelpark | Access console",
  description: "Manage your Intelpark gates, cameras, guest passes, and notifications.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className="dark scheme-dark"><body>{children}</body></html>;
}
