import type { Failure } from "./common";

export class RequestError extends Error {
  constructor(
    public code: Failure["code"],
    message: string,
  ) {
    super(message);
  }
}

async function request(
  path: string,
  body: string,
  signal: AbortSignal,
): Promise<Response> {
  try {
    const res = await fetch("/api/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal: AbortSignal.any([
        signal,
        AbortSignal.timeout(path === "deep" ? 120000 : 20000),
      ]),
    });
    if (res.status === 401 || res.status === 403)
      throw new RequestError(
        "auth",
        "Access denied. Reload the page and sign in.",
      );
    if (!res.ok) {
      const json = await res.json();
      throw new RequestError(
        json.code || "temporary",
        json.error || "Analysis failed. Try again.",
      );
    }
    return res;
  } catch (e) {
    if (e instanceof RequestError) throw e;
    throw new RequestError(
      "temporary",
      "Connection lost. Check your network and try again.",
    );
  }
}

export function terminal(e: unknown) {
  return (
    e instanceof RequestError &&
    ["quota", "auth", "config", "invalid"].includes(e.code)
  );
}

export async function post<T>(
  path: string,
  body: string,
  signal: AbortSignal,
): Promise<T> {
  return (await request(path, body, signal)).json();
}

export async function streamAnswer(
  body: string,
  signal: AbortSignal,
  delta: (text: string) => void,
): Promise<number | undefined> {
  const res = await request("compare", body, signal);
  if (!res.body) throw Error();
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) throw Error("Missing completion");
      const lines = (pending + chunk.value).split("\n");
      pending = lines.pop()!;
      for (const line of lines) {
        const event = JSON.parse(line);
        if (event.done === true) return event.costUsd;
        if (typeof event.delta !== "string") throw Error("Incomplete answer");
        delta(event.delta);
      }
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}
