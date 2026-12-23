import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { proxy } from "../proxy";
import { cookieName } from "../lib/server/access";
import { endpoint } from "../lib/server/route";

test("Vercel production requires a password, a signed session and matching origin before API validation", async () => {
  const saved = process.env;
  process.env = {
    ...saved,
    VERCEL: "1",
    VERCEL_ENV: "production",
    OPENAI_API_KEY: "test-only",
    DATABASE_URL: "test-only",
  };
  try {
    const origin = "https://demo.example";
    const auth = {
      authorization:
        "Basic " + Buffer.from("demo:test-only").toString("base64"),
    };
    const page = (headers = {}) => proxy(new NextRequest(origin, { headers }));
    const post = (headers = {}) =>
      endpoint("live")(
        new NextRequest(origin + "/api/live", {
          method: "POST",
          headers: { "content-type": "application/json", origin, ...headers },
          body: "{}",
        }),
      );
    delete process.env.DEMO_PASSWORD;
    assert.equal(page(auth).status, 503);
    assert.equal((await post(auth)).status, 503);
    process.env.DEMO_PASSWORD = "test-only";
    assert.equal(page().status, 401);
    assert.equal(page({ authorization: "Basic incorrect" }).status, 401);
    const signedIn = page(auth);
    assert.equal(signedIn.status, 200);
    const session = signedIn.cookies.get(cookieName);
    assert.ok(session?.secure && session.httpOnly);
    const cookie = cookieName + "=" + session.value;
    assert.equal((await post({ cookie })).status, 403);
    assert.equal((await post(auth)).status, 403);
    assert.equal(
      (await post({ ...auth, cookie, origin: "https://other.example" })).status,
      403,
    );
    assert.equal((await post({ ...auth, cookie })).status, 400);
    process.env.VERCEL_ENV = "preview";
    assert.equal(page(auth).status, 200);
    process.env.VERCEL_ENV = "development";
    assert.equal(page(auth).status, 503);
  } finally {
    process.env = saved;
  }
});
