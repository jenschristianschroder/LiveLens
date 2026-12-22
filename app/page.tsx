"use client";
import Link from "next/link";
import { CameraCost, CostSummary } from "@/app/cost";
import { addCharge, initialCost } from "@/lib/cost";
import { useEffect, useReducer, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  Box,
  CircleHelp,
  Clock3,
  Focus,
  Footprints,
  Gauge,
  ScanLine,
  Zap,
  LoaderCircle,
  LockKeyhole,
  ScanText,
  Sparkles,
  Square,
  Trash2,
  Video,
  X,
} from "lucide-react";
import {
  APP_NAME,
  clock,
  DEFAULT_FOCUS,
  duration,
  MAX_FOCUS,
} from "@/lib/common";
import { Camera, type Detail, type Report, type Status } from "@/lib/camera";
import { Empty, Lens, Mark } from "./art";
import { type Measurements, formatMs } from "@/lib/timing";

const examples = [
  {
    icon: Box,
    label: "Objects",
    question: "Tell me when an object is added or removed.",
  },
  {
    icon: Footprints,
    label: "Movement",
    question: "Tell me when something moves and in which direction.",
  },
  {
    icon: ScanText,
    label: "Visible text",
    question: "Read any visible text and tell me when it changes.",
  },
];
function timestamp(t: number) {
  return clock(t) + "." + String(t % 1000).padStart(3, "0");
}
function ReviewCard({ detail, close }: { detail: Detail; close: () => void }) {
  const { start, end, result, error, question } = detail;
  return (
    <article className="review" aria-label="Deeper review">
      <div className="row">
        <Sparkles size={18} />
        <strong>Deeper review</strong>
        {(result || error) && (
          <button className="icon" aria-label="Dismiss review" onClick={close}>
            <X size={16} />
          </button>
        )}
      </div>
      <div className="window">
        {timestamp(start)} – {timestamp(end)}
      </div>
      <p className="question">{question}</p>
      <div role="status">
        {error ? (
          <p>{error}</p>
        ) : result ? (
          <>
            <p>
              <strong>{result.answer}</strong>
            </p>
            <ol>
              {result.evidence.map((e, i) => (
                <li key={i}>
                  <time>{timestamp(start + e.offset)}</time> {e.text}
                </li>
              ))}
            </ol>
            {result.uncertainty && <p>{result.uncertainty}</p>}
          </>
        ) : (
          <p className="row">
            <LoaderCircle className="spin" size={16} /> Reviewing recent frames…
          </p>
        )}
      </div>
      <small>Sampling can miss brief actions.</small>
    </article>
  );
}

export default function Home() {
  const [draft, setDraft] = useState(DEFAULT_FOCUS);
  const [focus, setFocus] = useState(DEFAULT_FOCUS);
  const [status, setStatus] = useState<Status>("Camera off");
  const [elapsed, setElapsed] = useState(0);
  const [checked, setChecked] = useState(0);
  const [buffered, setBuffered] = useState(false);
  const [cost, charge] = useReducer(addCharge, initialCost);
  const [notice, setNotice] = useState("");
  const [partial, setPartial] = useState("");
  const [canCheck, setCanCheck] = useState(false);
  const [timings, setTimings] = useState<Measurements>({ count: 0 });
  const [reports, setReports] = useState<Report[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const camera = useRef<Camera | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const help = useRef<HTMLDialogElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const active = status !== "Camera off";
  const reviewing = !!detail && !detail.result && !detail.error;

  useEffect(() => {
    const instance = new Camera(video.current!, {
      charge,
      status: setStatus,
      elapsed: setElapsed,
      checked: setChecked,
      buffered: setBuffered,
      notice: setNotice,
      report: (item) => setReports((old) => [item, ...old]),
      detail: setDetail,
      partial: setPartial,
      available: setCanCheck,
      timings: setTimings,
    });
    camera.current = instance;
    return () => instance.stop();
  }, []);

  function apply() {
    const next = draft.trim() || DEFAULT_FOCUS;
    setFocus(next);
    setDraft(next);
    camera.current?.focus(next);
  }
  return (
    <>
      <header>
        <div className="wrap">
          <div className="brand">
            <Mark />
            {APP_NAME}
          </div>
          <nav className="row modes">
            <Link
              className="speed-link"
              href="/scanner"
              prefetch={false}
              onClick={() => camera.current?.stop()}
            >
              <ScanLine size={17} /> Scanner
            </Link>
            <Link
              className="speed-link"
              href="/compare"
              prefetch={false}
              onClick={() => camera.current?.stop()}
            >
              <Gauge size={17} /> Speed test
            </Link>
            <button
              aria-label="How it works"
              className="help"
              onClick={() => help.current?.showModal()}
            >
              <CircleHelp size={18} />
              <span>How it works</span>
            </button>
          </nav>
        </div>
      </header>
      <main className="wrap">
        <h1>
          <label htmlFor="question">What should I watch for?</label>
        </h1>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            apply();
          }}
        >
          <textarea
            ref={input}
            id="question"
            maxLength={MAX_FOCUS}
            rows={1}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                apply();
              }
            }}
          />
          <button className="primary apply" type="submit">
            Apply focus <ArrowRight size={17} />
          </button>
        </form>
        <div className="examples">
          <span>Try</span>
          {examples.map(({ icon: Icon, label, question }) => (
            <button
              key={label}
              onClick={() => {
                setDraft(question);
                input.current?.focus();
              }}
            >
              <Icon size={15} />
              {label}
            </button>
          ))}
        </div>
        <div className="workspace">
          <section
            className={"camera panel" + (active ? " running" : "")}
            aria-label="Camera"
          >
            <div className="screen">
              <video
                ref={video}
                muted
                playsInline
                aria-label="Camera preview"
                hidden={!active}
              />
              <div className="hud">
                <span
                  className={"badge " + (active ? "active" : "")}
                  role="status"
                >
                  <i />
                  {status}
                </span>
                <span className="timer">
                  <Clock3 size={15} />
                  {duration(elapsed)}
                </span>
              </div>
              {active && <CameraCost cost={cost} />}
              <div className="corners" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </div>
              {!active ? (
                <div className="start">
                  <Lens />
                  <button
                    className="primary"
                    aria-describedby="privacy"
                    onClick={() => camera.current?.start(focus)}
                  >
                    <Video size={20} />
                    Start camera
                  </button>
                </div>
              ) : (
                <button className="stop" onClick={() => camera.current?.stop()}>
                  <Square size={14} fill="currentColor" />
                  Stop
                </button>
              )}
            </div>
            {notice && (
              <p className="notice" role="alert">
                {notice}
              </p>
            )}
            <section className="speed" aria-label="Analysis speed">
              <div className="row">
                <Gauge size={17} /> Analysis speed
                <button
                  disabled={!canCheck}
                  onClick={() => camera.current?.checkNow()}
                  title="Ask Live for a check as soon as the previous reply settles"
                >
                  <Zap size={14} />
                  Check now
                </button>
              </div>
              <dl>
                <div title="From camera ready to the first response">
                  <dt>Startup</dt>
                  <dd>{formatMs(timings.startupMs)}</dd>
                </div>
                <div title="From the latest completed check request to its first text">
                  <dt>First text</dt>
                  <dd>{formatMs(timings.latest?.firstMs)}</dd>
                </div>
                <div title="From the request to the completed report, including grouping">
                  <dt>Complete</dt>
                  <dd>{formatMs(timings.latest?.completeMs)}</dd>
                </div>
                <div title="Median completion time for this focus and mode, including unchanged scenes">
                  <dt>Median · {timings.count}</dt>
                  <dd>{formatMs(timings.medianMs)}</dd>
                </div>
              </dl>
            </section>
            <CostSummary cost={cost} />
            <div className="controls">
              <div className="focus">
                <div className="row">
                  <Focus size={16} />
                  Current focus
                </div>
                <p>{focus}</p>
              </div>
              <div className="actions">
                {active && (
                  <button
                    className="stop mobile"
                    onClick={() => camera.current?.stop()}
                  >
                    <Square size={14} fill="currentColor" />
                    Stop
                  </button>
                )}
                <button
                  className="deeper"
                  disabled={!buffered || reviewing}
                  onClick={() => {
                    void camera.current?.review();
                    feed.current?.scrollTo(0, 0);
                  }}
                >
                  {reviewing ? (
                    <LoaderCircle className="spin" size={18} />
                  ) : (
                    <Sparkles size={18} />
                  )}
                  {reviewing ? "Reviewing…" : "Look deeper"}
                </button>
              </div>
            </div>
          </section>
          <section className="feed panel" aria-label="Observations">
            <div className="feedhead row">
              <Activity size={21} />
              <h2>Observations</h2>
              <span className="count">{reports.length}</span>
              <button
                className="icon"
                aria-label="Clear observations"
                title="Clear observations"
                disabled={(!reports.length && !detail) || reviewing}
                onClick={() => {
                  setReports([]);
                  setDetail(null);
                  setChecked(0);
                }}
              >
                <Trash2 size={17} />
              </button>
            </div>
            <div className="scroll" ref={feed}>
              {detail && (
                <ReviewCard detail={detail} close={() => setDetail(null)} />
              )}
              {partial && (
                <div className="transcript" aria-hidden="true">
                  <span>Receiving</span>
                  <p>{partial}</p>
                </div>
              )}
              {!reports.length && !detail && !partial && (
                <div className="empty">
                  <Empty />
                  <h3>
                    {active ? "Watching for changes" : "No observations yet"}
                  </h3>
                  <p>
                    {active
                      ? "The first report will appear here shortly."
                      : "Start the camera to see live observations here."}
                  </p>
                </div>
              )}
              <div role="log" aria-live="polite" aria-label="Reports">
                {reports.map((item, i) => (
                  <article
                    className="report"
                    key={item.group + "-" + item.time}
                  >
                    {reports[i - 1]?.group !== item.group && (
                      <p className="question">{item.question}</p>
                    )}
                    <time>
                      Reported at {clock(item.time)}
                      {item.latency && (
                        <span> · {formatMs(item.latency.completeMs)}</span>
                      )}
                    </time>
                    <p>{item.text}</p>
                  </article>
                ))}
              </div>
            </div>
            <div className="last row">
              <Clock3 size={15} />
              Last checked <span>{checked ? clock(checked) : "—"}</span>
            </div>
          </section>
        </div>
        <p className="privacy" id="privacy">
          <LockKeyhole size={15} />
          <span>
            OpenAI processes camera images. Your browser temporarily holds 10
            seconds of frames. Look deeper uses extra API credits.
          </span>
        </p>
      </main>
      <dialog ref={help} aria-labelledby="help-title">
        <div className="row">
          <h2 id="help-title">How it works</h2>
          <button
            className="icon"
            aria-label="Close"
            onClick={() => help.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        <h3>1. Choose a focus</h3>
        <p>
          Type a question or edit an example. Press Enter or Apply focus to use
          it. A blank question resets the focus.
        </p>
        <h3>2. Start the camera</h3>
        <p>
          Allow camera access. OpenAI analyzes images without your microphone.
          Reports show when answers arrive. If Live is unavailable, sampled
          frames are checked about every three seconds.
        </p>
        <h3>3. Measure a check</h3>
        <p>
          Change the scene and press Check now when Live is idle. Startup runs
          from camera readiness to the first text. First text and Complete
          measure the last check from request to first words and to the grouped
          answer. Median includes unchanged checks for this focus and mode.
        </p>
        <p>
          These are browser timings, including network delays. Live reply timing
          is approximate. Sampled frames return the whole answer at once.
        </p>
        <h3>4. Look deeper</h3>
        <p>
          Review up to ten seconds of recent frames for additional API credits.
          The camera keeps watching. Check important results yourself, as
          details may be missed.
        </p>
        <p>
          Stop releases the camera and clears the image buffer. Switching tabs
          or reaching five minutes also stops capture. Text stays until you
          clear it or reload.
        </p>
      </dialog>
    </>
  );
}
