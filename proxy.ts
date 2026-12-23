import { NextResponse, type NextRequest } from "next/server";
import { access, cookieName, sessionId, token } from "./lib/server/access";

export function proxy(req: NextRequest) {
  if (access(req) === "denied") {
    return new NextResponse(
      "Enter the demo credentials provided by the owner.",
      {
        status: 401,
        headers: {
          "WWW-Authenticate": 'Basic realm="Camera demo"',
          "Cache-Control": "no-store",
        },
      },
    );
  }
  const res = NextResponse.next();
  if (!sessionId(req))
    res.cookies.set(cookieName, token(), {
      httpOnly: true,
      secure: req.nextUrl.protocol === "https:",
      sameSite: "strict",
      path: "/",
      maxAge: 86400,
    });
  return res;
}
export const config = { matcher: ["/", "/compare", "/scanner"] };
