# LiveLens

Tell it what to watch for. The camera watches a scene, reports changes under the current focus and can review up to ten seconds of recent frames on request. The display name lives in `lib/common.ts`.

## Fullscreen scanner

**From the iPhone Home Screen** — Open [LiveLens Scanner](https://livelens-beryl.vercel.app/scanner?launch=home) in Safari. Choose **Share → Add to Home Screen**, enable **Open as Web App** if offered and tap **Add**. Replace any older shortcut that opens a browser tab. On a fresh launch, sign in if prompted and allow camera access. The installed app starts scanning as soon as the camera is available. If iOS resumes a paused session, tap **Start scanner** to restart it. The app still needs an internet connection to load.

Choose **Scanner** from either mode or visit `/scanner`. Press **Start scanner** and allow camera access. The video fills the viewport, and the app requests browser fullscreen for the entire display where supported. The expand button toggles it. On devices without the Fullscreen API the browser may keep its own controls visible. The scanner uses the rear camera by default and offers a switch when multiple cameras are available.

- Cyan brackets follow detected objects. Labels show class and model confidence. The settings button changes the minimum score and toggles the sweep. The default is 45%. A lower setting can pick up more objects and more false positives.
- The display shows the visible object count, elapsed time, latest capture-to-result latency in milliseconds and scan frequency in Hz where space permits. Scanning is independent of the camera refresh rate and uses at most one frame in flight. A short hold reduces flicker. Moving objects can lag behind the picture.
- Video stays in the browser. Scanner uses no microphone, uploads, OpenAI calls or database operations. **Stop**, leaving the page, hiding the tab, losing the camera or reaching five minutes releases the stream and terminates the worker. Restart explicitly to scan again.
- The EfficientDet-Lite0 model runs on the CPU using [LiteRT.js](https://ai.google.dev/edge/litert/web) and recognizes 80 common COCO categories. It can miss, mislabel or merge objects. It doesn't identify individuals or read text. Use a current browser with camera access, WebAssembly SIMD and gzip decompression support. The worker needs no WebGL or offscreen canvas. Performance varies with hardware, lighting and framing.

The checked-in [EfficientDet-Lite0 float16 model](https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite) has SHA-256 `4b59100025bea1235a84c1038879a6cccc9f6c49f5e41144e91e74d99e780993`. See [model attribution](public/efficientdet-NOTICE.txt). The npm dev and build scripts bundle the worker and stage the pinned LiteRT compatibility runtime in `public/scanner-runtime`. The worker downloads the model and compressed engine from this deployment after the camera starts, about 11 MB in total. The HUD shows download percentage, then scanner initialization. A 15-second stall in either step releases the camera and allows a retry. The decoder in `lib/efficientdet.ts` matches the input size, class order, anchors and output tensors of this exact model. Check these values and rerun the image test if replacing it.

## Local setup

Use Node.js 22 or 24, npm and a recent browser. To run just the scanner locally, run `npm ci`, then `npm run dev -- --hostname 127.0.0.1` and visit [the scanner](http://localhost:3000/scanner). Watch mode and Speed test also require Neon and an OpenAI project with access to the models below. Real OpenAI sessions cost API credits.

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

### Deploying to Vercel from GitHub Actions

GitHub Actions is the source of the runtime settings. The owner starts [Deploy LiveLens](.github/workflows/preview.yml) manually from `main`. Choose `preview` (the default) or `production`. Pushes and pull requests do not start this workflow.

1. The workflow targets the existing `jcschrod/livelens` Next.js project by name. No Vercel ID variables are required. Keep **Deployment Protection → Vercel Authentication** enabled for all previews and leave Vercel system variables enabled. For another account, change the workflow’s `--scope` and `--project` flags together before deploying.
2. In GitHub **Settings → Environments**, use environments named `preview` and `production`. Restrict deployments to `main` and configure reviewers as appropriate. Add the settings below to the corresponding environment. Repository-level Actions secrets and variables also work, but environment-scoped secrets can be restricted to approved deployments.
3. Open **Actions → Deploy LiveLens → Run workflow**, select `main` and the desired target, then run the workflow. Open the resulting preview URL or [production](https://livelens-beryl.vercel.app). Complete Vercel authentication if prompted, then sign in as `demo` with the configured password.

| GitHub setting | Type | Value |
| --- | --- | --- |
| `DATABASE_URL` | Secret | Neon Connect → pooled connection string including TLS options |
| `OPENAI_API_KEY` | Secret | OpenAI project key with Live and Responses access |
| `DEMO_PASSWORD` | Secret | Long random passphrase for the demo account |
| `VERCEL_TOKEN` | Secret | [Deployment token](https://vercel.com/account/tokens) scoped to the `jcschrod` team |

The deployment step checks all four secrets before publishing. It passes the three app values by name as runtime variables to the selected deployment. The token authenticates the CLI. You do not need to enter the app settings again in Vercel. Run the workflow again after rotation. Existing deployments retain their original settings, so retire old previews or revoke old credentials as needed.

Never put credentials in plain variables or `NEXT_PUBLIC_*`. Both targets require HTTP Basic credentials and block access without a configured password. Paid requests also require a matching origin, a signed browser session and quota availability. The production verification step uses only `DEMO_PASSWORD` to check the login challenge, protected pages and API input validation on the fixed production domain in `scripts/check-production.mjs`. Its empty requests stop before database or provider calls. Keep request bodies, credentials and model output out of logging, analytics and tracing.

## Desk demo

1. Place a notebook on a desk. Choose **Objects**, edit if needed, then press **Apply focus** or Enter. A blank submission restores the default.
2. Start the camera and wait for an initial report. Add a mug, pause, then remove the notebook. Repeated answers and “No change” refresh **Last checked** and the timing panel without adding reports.
3. Press **Look deeper** once. Check the original question, precise window, answer, timestamped evidence and uncertainty. Watch for new live reports while the review runs.
4. Apply “What colour is the mug?” without restarting the camera. Earlier observations stay under their original focus.
5. Press **Stop** and verify the camera indicator turns off. Clear observations or reload to remove the text.

## Estimated API cost

Both modes show a running USD estimate. Expand **Estimated cost** for the calculation. Watch mode separates Live, sampled checks and deeper reviews. Speed test separates the continuous Live connection from individual mini snapshots. The total covers this page visit across questions, camera restarts and cleared results. Leaving the page or reloading starts a fresh total. No cost data is saved in Neon.

- [GPT-Live 1.2](https://developers.openai.com/api/docs/guides/voice-latency-cost?api=live#webrtc-initialization-charges) costs $0.05 per active minute plus $0.02 per minute of video. Each successful WebRTC session creation incurs an initial 15 seconds of voice charges ($0.0125), credited against that session’s active time. The estimate uses elapsed time, cumulative provider seconds and the final receipt when available. Video time runs from confirmed outbound frames until disconnect. Keeping the camera connected between trials costs money. One minute of continuous Live video costs about $0.07.
- [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini) uses $0.75 per million input tokens, $0.075 per million cached input tokens and $4.50 per million output tokens. Every completed snapshot or sampled check counts, including unchanged scenes.
- [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) uses $8, $0.40 and $40 respectively. Above 272,000 input tokens these become $16, $0.80 and $60. [Cache writes](https://developers.openai.com/api/docs/guides/prompt-caching) cost 1.25 times the input rate for 30 minutes and 2.5 times for 12 hours. Unspecified write lifetimes use the 30-minute rate.
- The server prices reported Responses usage, including image and reasoning tokens, and returns only the estimated amount alongside the answer. Missing or invalid usage marks the total partial. Cancelled or failed work may incur charges that the app cannot see. Account discounts, service tier premiums, taxes and hosting are excluded. Check the OpenAI billing dashboard for actual charges.

[Standard pricing](https://developers.openai.com/api/docs/pricing/) checked 2026-12-22. Update Live rates in `lib/cost.ts` and Responses rates in `lib/server/pricing.ts` if pricing changes.

## Comparing model speed

Open **Speed test** or go to [the local comparison page](http://localhost:3000/compare). This mode spends credits on both live video and a direct image request for each trial. The camera streams while connected. No questions are scheduled automatically.

1. Choose a simple question like “How many fingers am I holding up?” and start the camera. Wait for **Ready**.
2. Hold the scene steady, press **Run comparison** and keep still until both answers arrive. Both models are asked for one to three words.
3. Mark each answer **Correct** or **Wrong** before the next trial. Repeat at least five times with the same question, varying the correct answer between trials. Check the first-text and completion medians alongside the count correct out of rated answers. **Clear all** resets the results.
4. Press **Stop** to end capture. Results remain in memory until cleared or you leave the page. A hidden tab, track loss or five-minute timeout also stops the camera.

Each trial uses a shared browser start time. **First text** measures arrival of the first nonblank fragment. **Complete** for GPT-Live 1.2 is estimated from terminal punctuation or 450 ms of silence. This can split a slow phrase. Live has no turn IDs, so the app serializes trials, waits another 600 ms after a pair before enabling the next trial and ends the session on a Live timeout. A late or unsolicited reply could still be misattributed. Live stays connected across trials and can use earlier context. It has no automatic fallback in this mode.

GPT-5.4 mini gets a fresh JPEG up to 512 pixels on the longest side at low image detail with reasoning disabled. Its clock includes encoding, upload, the Neon quota check, provider work and streaming through the server until the Responses completion event. Network buffering may deliver several fragments together. The protected `/api/compare` endpoint shares the sampled checks quota. No extra environment settings or migration are required.

The numbers compare user-facing paths. Live setup is excluded and the two views can differ. The summary uses only fully completed pairs for the last submitted question, including incorrect answers. Accuracy depends on manual grading. Timings and answers stay in the page and are never saved to Neon.

## Testing analysis speed in watch mode

Start the camera and wait for **Live**. For a repeatable comparison, keep the same device, connection and focus. Place an object in view and press **Check now** when enabled. Alternate adding and removing it for several trials. Read the duration on each changed report. The speed panel also counts checks that found no change.

| Measurement | What the browser measures |
| --- | --- |
| Startup | Camera playback ready to the first text of the first accepted reply, including session setup. Permission prompts are excluded. |
| First text | Time from sending the latest check to receiving its first nonblank transcript fragment. Text that could be a duplicate or “No change” is held back from the feed. |
| Complete | Time from the check to the grouped report. A punctuated answer settles after 220 ms of quiet. Unfinished phrases get 1.1 seconds to continue. |
| Median | Median completion time and sample count for this focus and analysis mode, including unchanged scenes. |

These durations include network and browser work. They cannot isolate model computation or determine exactly when an object moved. A change occurring between checks adds detection time before a request begins. Live deltas lack turn IDs, so request attribution is approximate. Retried and unmatched replies are excluded from the median. Sampled frames return a complete response, so First text and Complete coincide. Timing data stays in browser memory.

Live requests earlier replies with high speech eagerness. It checks every five seconds from the previous request when idle. A local comparison of 32 × 18 thumbnails can trigger a check after 2.5 seconds if the scene changes and the last answer has settled. Camera movement and lighting changes can trigger early checks. More checks can increase provider usage. **Check now** uses the same Live session. It does not invoke deep review.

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


The scanner browser tests load the real WebAssembly detector on a synthetic video stream. To include a recognition test with [Google’s two-cat, two-dog sample](https://storage.googleapis.com/mediapipe-assets/cats_and_dogs.jpg), save the sample outside the app and set `SCANNER_FIXTURE` to its absolute path for `npm run test:browser`. The test uses an iPhone Edge user agent and checks labels in landscape, the confidence control, and which objects remain visible after a portrait crop. To run that test with WebKit, set `WEBKIT_PATH` to your Playwright WebKit executable and run `npm run test:browser -- tests/scanner.spec.ts -g "real model"` with the same fixture.
