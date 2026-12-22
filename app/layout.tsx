import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import "./style.css";
import { APP_NAME } from "@/lib/common";

export const metadata = {
  title: APP_NAME,
  description: "Tell it what to watch for.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
