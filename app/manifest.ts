import type { MetadataRoute } from "next";
import { APP_NAME } from "@/lib/common";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: APP_NAME,
    short_name: APP_NAME,
    description: "Scan objects with your camera on this device.",
    start_url: "/scanner?launch=home",
    scope: "/",
    display: "standalone",
    background_color: "#04111c",
    theme_color: "#04111c",
    icons: [
      { src: "/lens-192.png", sizes: "192x192", type: "image/png" },
      { src: "/lens-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
