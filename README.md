# LiveLens

Tell it what to watch for. The camera watches a scene, reports changes under the current focus and can review up to ten seconds of recent frames on request. The display name lives in `lib/common.ts`.

## Local setup

Use Node.js 22 or 24, npm, a recent browser and an OpenAI project with access to the models below. Real sessions cost API credits.

1. Prepare Neon as described below. An existing migrated database can be reused.
2. Run `npm ci` and `cp .env.example .env.local`.
3. Supply the pooled Neon URL in `DATABASE_URL` and a project key in `OPENAI_API_KEY`. Keep both on the server. Leave `DEMO_PASSWORD` empty only for localhost development.
4. Run `npm run dev -- --hostname 127.0.0.1` and visit [localhost](http://localhost:3000). Cameras need HTTPS or localhost. Allow camera access after pressing **Start camera**.

For a local production build set a strong `DEMO_PASSWORD`, run `npm run build` then `npm start -- --hostname 127.0.0.1`. Sign in as `demo` with that password. Use HTTPS for any remote access.

### Neon

For a fresh project use the `neondb` database. Run these files in order as database owner in the Neon SQL editor.

1. [001_usage.sql](migrations/001_usage.sql) creates the counter table and atomic quota function.
2. Set the compute's Postgres setting `cron.database_name` to `neondb` and enable pg_cron support. If pending restart, wait for the compute to suspend and reconnect. Verify with `SHOW cron.database_name`.
3. [002_expiry.sql](migrations/002_expiry.sql) registers a named cleanup job. Verify with `SELECT jobname, active FROM cron.job WHERE jobname = 'expire-demo-usage'`. The job runs each minute while awake. After suspension the next quota check also purges expired buckets.

Only opaque session UUIDs, minute buckets, operations and counts go into the usage table. Buckets expire after 24 hours. An HTTP-only signed cookie identifies the browser. Per minute, each session can open six Live sessions, request 22 sampled checks and run three deep reviews. A shared limit at four times these values also applies. Counts include attempts that reach OpenAI and fail. These limits do not bound total spend or provider-side session length. Configure project budget alerts and restrict access.

### Protected Vercel Preview

The owner controls deployment. Import the repo as Next.js and enable **Deployment Protection → Vercel Authentication** for all previews before adding secrets. Limit secrets to trusted branches. Set the following server variables in the **Preview** environment and create a fresh preview.

| Name | Value |
| --- | --- |
| `DATABASE_URL` | Neon Connect → pooled connection string including TLS options |
| `OPENAI_API_KEY` | Project key with Live and Responses access |
| `DEMO_PASSWORD` | A long random passphrase for the `demo` account |

Keep Vercel system variables enabled. Paid routes are disabled for Vercel production. Use a plan and runtime that support a 120-second Node function. Deployment protection is configured in Vercel. The app additionally checks HTTP Basic credentials, the same-origin request and a signed browser session. Keep request bodies, credentials and model output out of logging, analytics and tracing.

GitHub Actions secrets are separate from Vercel. Store any connection string needed by Actions as a repository **secret** named `DATABASE_URL`. No workflow copies credentials to Vercel. Never expose them through plain GitHub variables or `NEXT_PUBLIC_*`.

## Desk demo

1. Place a notebook on a desk. Choose **Objects**, edit if needed, then press **Apply focus** or Enter. A blank submission restores the default.
2. Start the camera and wait for an initial report. Add a mug, pause, then remove the notebook. Repeated answers and “No change” should only refresh **Last checked**.
3. Press **Look deeper** once. Check the original question, precise window, answer, timestamped evidence and uncertainty. Watch for new live reports while the review runs.
4. Apply “What colour is the mug?” without restarting the camera. Earlier observations stay under their original focus.
5. Press **Stop** and verify the camera indicator turns off. Clear observations or reload to remove the text.

## How it works

- `/api/live` exchanges SDP for a `gpt-live-1.2` session. WebRTC carries send-only H.264 video directly to OpenAI. A Web Audio source generates silence. The page never opens the microphone or plays remote audio. After session start and outbound video, the client sends quoted typed checks. Only spoken transcript deltas become reports. Report times reflect receipt and grouping, not the instant an object moved.
- Live chooses when to speak. Negotiation failure or two missed checks switches to **Sampled frames**. `/api/observe` sends two JPEGs, the question and the last report to `gpt-5.4-mini` about every three seconds, with one request at a time and backoff. Changing focus retires the old analysis session. Stale results are ignored.
- The browser retains a rolling ten seconds of JPEGs at two frames per second. Only **Look deeper** invokes `/api/deep` and `gpt-6.3-astra` with high reasoning effort. Uploaded images are resized to at most 960 pixels on the longest edge and evenly subsampled when needed to keep the encoded request under 3.5 MB. Brief actions may be missed. Verify important findings independently.
- All provider requests set `store: false`. Provider data handling terms still apply. The app does not persist images, prompts, SDP, transcripts or answers. Stop, navigation, a hidden tab, track loss or five minutes ends capture and discards buffered images. In-flight provider work may still incur charges after local cancellation.

## Verification

Run the following from the repo root.

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

Set `CHROMIUM_PATH` to use an installed Chromium binary instead of downloading one. Playwright starts the production build on loopback port 3100 with test-only credentials and no provider keys. Browser tests use a synthetic camera and simulated provider replies. The separate silence proof checks the generated audio and actual browser SDP offer. The phone test uses a narrow Chromium viewport. These tests do not establish end-to-end OpenAI connectivity, answer accuracy, physical phone compatibility or paid-model latency. Run the desk demo on a protected preview with real credentials before presenting it.
