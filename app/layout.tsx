import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import "./style.css";
import type { Metadata } from "next";
import { APP_NAME } from "@/lib/common";

export const metadata: Metadata = {
  title: APP_NAME,
  description: "Tell it what to watch for.",
  appleWebApp: {
    capable: true,
    title: APP_NAME,
    statusBarStyle: "black-translucent",
  },
  icons: {
    apple: { url: "/apple-touch-icon.png", sizes: "180x180" },
    icon: { url: "/lens-192.png", sizes: "192x192" },
  },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
