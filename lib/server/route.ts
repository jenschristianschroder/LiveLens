import { neon } from "@neondatabase/serverless";
import { NextResponse, type NextRequest } from "next/server";
import { access, sessionId } from "./access";
import {
  comparisonInput,
  liveInput,
  visionInput,
  readBody,
} from "./validation";
import { connect, analyze, directAnswer, ApiError } from "./provider";

const caps = { live: 6, observe: 22, deep: 3 };
type Operation = keyof typeof caps;

async function allowance(id: string, op: Operation) {
  try {
    const sql = neon(process.env.DATABASE_URL!);
    const cap = caps[op];
    // A shared ceiling limits abuse even if someone repeatedly clears cookies.
    const [row] =
      await sql`SELECT take_demo_slot(${id}::uuid, ${op}, ${cap}) AND
      take_demo_slot('00000000-0000-4000-8000-000000000000', ${op}, ${cap * 4}) AS allowed`;
    return row.allowed;
  } catch {
    throw new ApiError(
      503,
      "config",
      "Usage limits unavailable. Check DATABASE_URL and run the Neon migrations.",
    );
  }
}

export function endpoint(op: Operation | "compare") {
  return async function POST(req: NextRequest) {
    try {
      const permission = access(req);
      const id = sessionId(req);
      if (permission === "disabled")
        throw new ApiError(
          503,
          "config",
          "Enable a protected preview and set DEMO_PASSWORD, or run locally in development.",
        );
      if (
        permission !== "allowed" ||
        !id ||
        req.headers.get("origin") !== req.nextUrl.origin
      )
        throw new ApiError(
          403,
          "auth",
          "Access denied. Reload the demo and sign in again.",
        );
      if (!process.env.OPENAI_API_KEY || !process.env.DATABASE_URL)
        throw new ApiError(
          503,
          "config",
          "Ask the owner to set OPENAI_API_KEY and DATABASE_URL on the server.",
        );
      const work = await prepare(req, op);
      // Direct snapshots share the existing per-session and global sampling budget.
      if (!(await allowance(id, op === "compare" ? "observe" : op)))
        throw new ApiError(
          429,
          "quota",
          "Demo limit reached. Try again next minute.",
        );
      const result = await work();
      if (result instanceof Response) return result;
      return NextResponse.json(result, {
        headers: { "Cache-Control": "no-store" },
      });
    } catch (error) {
      const e =
        error instanceof ApiError
          ? error
          : new ApiError(
              502,
              "temporary",
              "Unable to complete analysis. Check your connection and try again.",
            );
      return NextResponse.json(
        { error: e.message, code: e.code },
        { status: e.status, headers: { "Cache-Control": "no-store" } },
      );
    }
  };
}

async function prepare(req: NextRequest, op: Operation | "compare") {
  try {
    const input = await readBody(
      req,
      op === "live" ? 65_000 : op === "compare" ? 810_000 : undefined,
    );
    if (op === "live") {
      const { sdp, compare } = liveInput.parse(input);
      return () => connect(sdp, req.signal, compare);
    }
    if (op === "compare") {
      const { question, image } = comparisonInput.parse(input);
      return () => directAnswer(question, image, req.signal);
    }
    const data = visionInput(op === "deep").parse(input);
    return () => analyze(data, op === "deep", req.signal);
  } catch {
    throw new ApiError(
      400,
      "invalid",
      "Invalid camera request. Restart the camera and try again.",
    );
  }
}
