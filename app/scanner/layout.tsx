import type { Viewport } from "next";
import { APP_NAME } from "@/lib/common";

export const metadata = { title: "Object scanner · " + APP_NAME };
export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: "#04111c",
};

export default function ScannerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
