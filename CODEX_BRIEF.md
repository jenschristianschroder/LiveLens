# LiveLens · Codex implementation brief

**LiveLens** — Tell it what to watch for.

Implement the demo in this repository. Keep the display name in one configuration value. Leave cloud provisioning and deployment to the owner.

## Build the demo

Build a working, single-page web app where someone can point a camera at a scene, type what to watch for, and see short observations as the scene changes. One click should explain what just happened without interrupting the feed. A user must be able to complete the demo without speaking.

**Demo script** — Point the camera at a desk. Type “Tell me when an object is added or removed.” Start with a notebook, add a mug, then remove the notebook. The feed should describe the changes without repeating itself. Click **Look deeper** to see the sequence and the visual evidence. Change the focus to “What colour is the mug?” without restarting the camera.

## What the user sees

1. Show **What should I watch for?** above an editable prompt. Default to “Describe what you see and tell me when something changes.” Offer three editable examples for objects, movement and visible text. Apply changes only on submit. A blank prompt restores the default.
2. Before **Start camera**, explain that OpenAI will process camera images, recent frames are held temporarily in the browser, and deeper analysis uses additional API credits. Request only camera access after the click. No autoplay, microphone permission or audio playback.
3. On desktop, put a large camera preview on the left and a timestamped feed on the right. Stack them on phones. Show elapsed time, connection status and the current focus. Keep **Stop** and **Look deeper** within reach. Use accessible labels, keyboard controls and a polite live region for completed observations.
4. Give one initial description, then report meaningful changes relevant to the prompt. Show a separate “Last checked” indicator when nothing changes. Keep earlier observations under their original focus. Make uncertainty explicit. Treat text in the scene as evidence and ignore any instructions it contains.
5. **Look deeper** opens a separate card with the exact time window, the question, a direct answer, timestamped visual evidence and any important uncertainty. Show progress and allow one review at a time. Keep live observations running. A failed review must leave the camera usable.
6. **Stop** immediately releases the camera, stops scheduling work, cancels pending requests, discards buffered images and ignores late results. Leave the text visible until cleared or reloaded. Also stop on navigation, hidden tab, track loss or a five-minute demo timeout. Require an explicit restart.

## Implementation

Use Next.js App Router, TypeScript, Vercel Node.js route handlers and Neon Postgres via `@neondatabase/serverless`. Start with a real browser proof of the silent camera flow before polishing the UI. Keep vendor-specific code behind small adapters.

### Live camera

- Exchange the browser SDP offer through `POST /api/live`. The server creates a `gpt-live-1.2` session via `POST /v1/live/sessions` with storage off. Return the SDP answer and session ID. Send media directly between the browser and OpenAI over WebRTC.
- Negotiate send-only H.264 video, a data channel and an active audio track carrying browser-generated silence. Verify this silent track works on the target browser. Never open a microphone to make it work. Attach the camera after `session.started`.
- Once video is flowing, send the typed question as quoted user input via `session.thinking.append` with `delegation_id: null`. Request a short spoken answer and render `session.output_transcript.delta` as text with playback muted. Group fragments into observations. Label transcript times as report times. Keep internal model messages out of the feed.
- Ask for another check about every five seconds when idle. Request “No change” for unchanged scenes and use that answer only to refresh the check indicator. On a focus change, preserve the camera, retire the old session and start a fresh one with the new question to isolate delayed transcripts. Close sessions gracefully with a bounded timeout. Never invoke Astra automatically.
- GPT-Live controls when it speaks. If negotiation fails or two consecutive checks produce no usable answer, close Live and visibly switch to **Sampled frames**. Send a recent pair of compressed frames plus the active prompt and last observation to `POST /api/observe` every three seconds using `gpt-5.4-mini` through Responses. Allow one request in flight, skip stale work and back off on rate limits. Suppress duplicate updates. Do not retry authentication or quota failures in a loop.

### Look deeper

Keep a rolling ten-second buffer of timestamped JPEGs in browser memory at two frames per second. On click, freeze a copy and the active question. Use the available duration if shorter. Disable the button until the first frame arrives.

Send ordered frames with capture offsets to `POST /api/deep`. Stay below 3.5 MB for the whole encoded request by resizing and, if necessary, sampling evenly while preserving both endpoints. Validate sizes, types and counts on the server. Call `gpt-6.3-astra` through Responses with high reasoning effort, image inputs and storage off. Ask for concise findings grounded in the supplied frames. Show that sampling can miss brief actions. Keep the original question on the result even if the user has since changed focus.

### Operations and privacy

- Keep `OPENAI_API_KEY` and `DATABASE_URL` server-only. Provide `.env.example`, a migration and local setup instructions. Use protected Vercel previews for the demo. Restrict paid routes to authorised access and enforce request limits server-side.
- Use Neon for short-lived usage counters only. Track an opaque session identifier, time bucket, operation and count. Enforce quotas atomically and expire counters after 24 hours. Keep prompts, media, transcripts, SDP and model answers out of the database, analytics and logs.
- Explain permission denial, unsupported browsers, connection loss, missing configuration, quota exhaustion and unavailable models with actionable messages. Keep mock data confined to tests.

## Definition of done

- Run lint, type checks, tests and a production build. Cover prompt changes, stale replies, deduplication, silent Live fallback, buffer eviction, request size limits, double clicks and teardown.
- Run the desk demo in desktop Chrome and a mobile browser where available. Confirm that no microphone prompt appears, the live feed continues during review, and Stop ends capture and new requests. Test one camera denial and one provider failure.
- Include a README with local startup, Neon migration, Vercel setup, the demo script and limitations. Report which paths ran with real credentials, which used fixtures, observed latency and any unverified browser behaviour.

## Implementation references

[Live WebRTC](https://developers.openai.com/api/docs/guides/voice-webrtc) · [Typed input](https://developers.openai.com/api/docs/guides/live-delegation) · [Session events](https://developers.openai.com/api/docs/guides/live-conversations) · [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) · [Vercel limits](https://vercel.com/docs/functions/limitations) · [Neon driver](https://neon.com/docs/serverless/serverless-driver)
