// Keep the credential on the project's fixed HTTPS origin. Never follow
// redirects or print headers, response bodies, session IDs or credentials.
const origin = "https://livelens-beryl.vercel.app";
const password = process.env.DEMO_PASSWORD;
if (!password) throw new Error("Missing DEMO_PASSWORD");
const authorization =
  "Basic " + Buffer.from("demo:" + password).toString("base64");

async function check(path, status, options = {}) {
  const response = await fetch(origin + path, {
    ...options,
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  if (response.status !== status)
    throw new Error(`${path} returned ${response.status}, expected ${status}`);
  return response;
}

const login = await check("/", 401);
if (!login.headers.get("www-authenticate")?.startsWith("Basic "))
  throw new Error("Missing demo login challenge");

const page = await check("/", 200, { headers: { authorization } });
const cookie = page.headers
  .getSetCookie()
  .find((c) => c.startsWith("demo-session="))
  ?.split(";")[0];
if (!cookie) throw new Error("Missing signed demo session");
for (const path of ["/compare", "/scanner"]) {
  await check(path, 401);
  await check(path, 200, { headers: { authorization, cookie } });
}

// An empty JSON object must reach validation after auth and configuration
// checks. It is rejected before the usage counter or provider is called.
for (const path of ["/api/live", "/api/observe", "/api/compare", "/api/deep"]) {
  const response = await check(path, 400, {
    method: "POST",
    headers: {
      authorization,
      cookie,
      origin,
      "content-type": "application/json",
    },
    body: "{}",
  });
  if ((await response.json()).code !== "invalid")
    throw new Error(`Unexpected validation result for ${path}`);
}
console.log("Production login, session and API configuration checks passed.");
