import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

// Both Vercel targets require the demo password, including production domains
// that are exempt from the team's preview sign-in screen.
export function access(req: NextRequest) {
  const host = req.nextUrl.hostname;
  const local =
    !process.env.VERCEL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(host) &&
    process.env.NODE_ENV === "development";
  if (
    process.env.VERCEL &&
    process.env.VERCEL_ENV !== "preview" &&
    process.env.VERCEL_ENV !== "production"
  )
    return "disabled";
  const secret = process.env.DEMO_PASSWORD;
  if (!secret) return local ? "allowed" : "disabled";
  const auth = req.headers.get("authorization") || "";
  const expected = Buffer.from(
    "Basic " + Buffer.from("demo:" + secret).toString("base64"),
  );
  return expected.length === Buffer.byteLength(auth) &&
    timingSafeEqual(expected, Buffer.from(auth))
    ? "allowed"
    : "denied";
}

export const cookieName = "demo-session";
function sign(id: string) {
  return createHmac(
    "sha256",
    process.env.DEMO_PASSWORD || process.env.OPENAI_API_KEY || "local",
  )
    .update(id)
    .digest("base64url");
}
export function token() {
  const id = randomUUID();
  return id + "." + sign(id);
}
export function sessionId(req: NextRequest) {
  const raw = req.cookies.get(cookieName)?.value || "";
  const id = raw.slice(0, 36);
  if (id.length === 36 && raw === id + "." + sign(id)) return id;
}
