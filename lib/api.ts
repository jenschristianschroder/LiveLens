import type { Failure } from "./common";

export class RequestError extends Error {
  constructor(
    public code: Failure["code"],
    message: string,
  ) {
    super(message);
  }
}

export async function post<T>(
  path: string,
  body: string,
  signal: AbortSignal,
): Promise<T> {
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
    const json = await res.json();
    if (!res.ok)
      throw new RequestError(
        json.code || "temporary",
        json.error || "Analysis failed. Try again.",
      );
    return json;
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
