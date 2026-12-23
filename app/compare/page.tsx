"use client";
import Link from "next/link";
import { CameraCost, CostSummary } from "@/app/cost";
import { addCharge, initialCost } from "@/lib/cost";
import { useEffect, useReducer, useRef, useState } from "react";
import {
  ArrowLeft,
  Box,
  ChartNoAxesColumn,
  Check,
  Hand,
  Image as ImageIcon,
  LoaderCircle,
  Palette,
  Radio,
  Square,
  Trash2,
  Video,
  X,
  ScanLine,
  Zap,
} from "lucide-react";
import { APP_NAME, MAX_FOCUS } from "@/lib/common";
import {
  Benchmark,
  paired,
  summarize,
  type Trial,
  type Status,
  type Model,
} from "@/lib/benchmark";
import { formatMs } from "@/lib/timing";
import { Lens, Mark } from "../art";
import "./style.css";

const presets = [
  { icon: Box, label: "Object", question: "What am I holding?" },
  {
    icon: Palette,
    label: "Color",
    question: "What color is the object I’m holding?",
  },
  { icon: Hand, label: "Count", question: "How many fingers am I holding up?" },
];
const models = ["live", "mini"] as const;
const names = { live: "GPT-Live 1.2", mini: "GPT-5.4 mini" };

function Result({
  model,
  trial,
  rate,
}: {
  model: Model;
  trial?: Trial;
  rate: (correct?: boolean) => void;
}) {
  const live = model === "live",
    answer = trial?.[model];
  const Icon = live ? Radio : ImageIcon;
  const waiting = answer && !answer.error && answer.completeMs === undefined;
  return (
    <article aria-label={names[model]} className={"panel result " + model}>
      <div className="row">
        <span className="model-icon">
          <Icon size={20} />
        </span>
        <div>
          <h2>{names[model]}</h2>
          <p>{live ? "Live video" : "Single image"}</p>
        </div>
      </div>
      <div className="answer" role="status">
        {answer?.error ? (
          <p className="problem">{answer.error}</p>
        ) : (
          answer?.text || (
            <span>{waiting ? "Analyzing…" : "Awaiting trial"}</span>
          )
        )}
      </div>
      <dl>
        {(["firstMs", "completeMs"] as const).map((key) => (
          <div key={key}>
            <dt>{key === "firstMs" ? "First text" : "Complete"}</dt>
            <dd>{formatMs(answer?.[key])}</dd>
          </div>
        ))}
      </dl>
      <div className="rating">
        {[true, false].map((value) => {
          const Icon = value ? Check : X;
          return (
            <button
              key={String(value)}
              disabled={!trial || !paired(trial)}
              aria-pressed={answer?.correct === value}
              onClick={() =>
                rate(answer?.correct === value ? undefined : value)
              }
            >
              <Icon size={15} />
              {value ? "Correct" : "Wrong"}
            </button>
          );
        })}
      </div>
    </article>
  );
}

function lead(trial: Trial, key: "firstMs" | "completeMs") {
  const diff = Math.round(trial.live[key]! - trial.mini[key]!);
  if (!diff) return "Tie";
  return (diff < 0 ? "Live" : "Mini") + " by " + formatMs(Math.abs(diff));
}

export default function Compare() {
  const [question, setQuestion] = useState(presets[0].question);
  const [status, setStatus] = useState<Status>("Camera off");
  const [cost, charge] = useReducer(addCharge, initialCost);
  const [notice, setNotice] = useState("");
  const [trials, setTrials] = useState<Trial[]>([]);
  const video = useRef<HTMLVideoElement>(null);
  const bench = useRef<Benchmark | null>(null);
  useEffect(() => {
    const instance = new Benchmark(video.current!, {
      charge,
      status: setStatus,
      notice: setNotice,
      update: (trial, newTrial) =>
        setTrials((old) =>
          newTrial ? [trial, ...old] : [trial, ...old.slice(1)],
        ),
    });
    bench.current = instance;
    return () => instance.stop();
  }, []);
  const latest = trials[0];
  const pairs = trials.filter(
    (t) => paired(t) && t.question === latest.question,
  );
  const off = status === "Camera off",
    running = status === "Running";
  const canRun = status === "Ready" && !!question.trim();
  function rate(model: Model, correct?: boolean) {
    setTrials(([trial, ...rest]) => [
      { ...trial, [model]: { ...trial[model], correct } },
      ...rest,
    ]);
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
              onClick={() => bench.current?.stop()}
            >
              <ScanLine size={17} /> Scanner
            </Link>
            <Link
              href="/"
              prefetch={false}
              onClick={() => bench.current?.stop()}
              className="speed-link"
            >
              <ArrowLeft size={16} />
              Watch mode
            </Link>
          </nav>
        </div>
      </header>
      <main className="wrap benchmark" data-active={!off}>
        <h1>Speed test</h1>
        <p className="intro">
          Ask both models the same question. Hold the scene steady for a fair
          comparison.
        </p>
        <div className="arena">
          <section
            className="panel test-camera"
            aria-label="Camera and question"
          >
            <div className="screen">
              <video
                ref={video}
                hidden={off}
                muted
                playsInline
                aria-label="Camera preview"
              />
              {off && (
                <div className="start">
                  <Lens />
                  <button
                    className="primary"
                    onClick={() => bench.current?.start()}
                  >
                    <Video size={20} />
                    Start camera
                  </button>
                </div>
              )}
              {!off && <CameraCost cost={cost} />}
              <div className="hud">
                <span
                  className={"badge" + (off ? "" : " active")}
                  role="status"
                >
                  <i />
                  {status}
                </span>
                {!off && (
                  <button
                    className="end-test"
                    onClick={() => bench.current?.stop()}
                  >
                    <Square size={12} fill="currentColor" />
                    Stop
                  </button>
                )}
              </div>
            </div>
            {notice && (
              <p role="alert" className="problem">
                {notice}
              </p>
            )}
            <div className="test-controls">
              <label htmlFor="prompt">Question for both models</label>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (canRun) bench.current?.run(question);
                }}
              >
                <textarea
                  rows={1}
                  id="prompt"
                  value={question}
                  maxLength={MAX_FOCUS}
                  disabled={running}
                  onChange={(e) => setQuestion(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      if (canRun) bench.current?.run(question);
                    }
                  }}
                />
              </form>
              <div className="examples">
                {presets.map(({ label, question: q, icon: Icon }) => (
                  <button
                    key={label}
                    aria-pressed={question === q}
                    disabled={running}
                    onClick={() => setQuestion(q)}
                  >
                    <Icon size={15} />
                    {label}
                  </button>
                ))}
              </div>
              <button
                className="primary run-test"
                disabled={!canRun}
                onClick={() => bench.current?.run(question)}
              >
                {running || status === "Connecting" ? (
                  <LoaderCircle className="spin" size={18} />
                ) : (
                  <Zap size={18} />
                )}
                {running
                  ? "Comparing…"
                  : status === "Connecting"
                    ? "Connecting…"
                    : "Run comparison"}
              </button>
              <p className="price">
                {off
                  ? "OpenAI processes live video while the camera is on. Each trial also sends one snapshot and uses extra API credits."
                  : "Streaming to OpenAI · Stop ends the stream"}
              </p>
            </div>
          </section>
          <section className="results" aria-label="Results">
            <div className="cards">
              {models.map((m) => (
                <Result
                  key={m}
                  model={m}
                  trial={latest}
                  rate={(correct) => rate(m, correct)}
                />
              ))}
            </div>
            <div className="verdict" role="status">
              <Zap size={18} />
              {!latest ? (
                "Run a comparison to see which model responds faster."
              ) : running ? (
                "Timing both responses…"
              ) : paired(latest) ? (
                <div>
                  <span>
                    First text <b>{lead(latest, "firstMs")}</b>
                  </span>
                  <span>
                    Complete <b>{lead(latest, "completeMs")}</b>
                  </span>
                </div>
              ) : (
                "Incomplete trial excluded from medians."
              )}
            </div>
            <CostSummary cost={cost} compare />
            <div className="panel stats">
              <div className="row">
                <ChartNoAxesColumn size={19} />
                <h2>Trial medians</h2>
                <button
                  disabled={!latest || running}
                  onClick={() => setTrials([])}
                >
                  <Trash2 size={15} />
                  Clear all
                </button>
              </div>
              <p>
                {pairs.length} paired {pairs.length === 1 ? "trial" : "trials"}
                {latest ? " · " + latest.question : " · Grouped by question"}
              </p>
              <table aria-label="Trial medians">
                <thead>
                  <tr>
                    <th>Model</th>
                    <th>First text</th>
                    <th>Complete</th>
                    <th>Correct</th>
                  </tr>
                </thead>
                <tbody>
                  {models.map((model) => {
                    const stats = summarize(pairs, model);
                    return (
                      <tr key={model}>
                        <th scope="row" className={model}>
                          {names[model]}
                        </th>
                        <td>{formatMs(stats.firstMs)}</td>
                        <td>{formatMs(stats.completeMs)}</td>
                        <td>
                          {stats.rated
                            ? stats.correct + " / " + stats.rated
                            : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p>
                Rate each answer before the next trial. Only rated answers count
                toward accuracy.
              </p>
            </div>
            <details>
              <summary>How timing works</summary>
              <p>
                Both clocks start when you run a trial. Live is already
                streaming. Mini’s time includes capturing and uploading a fresh
                image, plus the server’s usage check. The views can differ
                slightly.
              </p>
              <p>
                First text measures the first nonblank fragment received. Live
                completion is estimated at final punctuation or after a 450 ms
                pause. Mini finishes on its completion event. Both are asked for
                one to three words.
              </p>
              <p>
                Only completed pairs for the last submitted question contribute
                to medians. Results stay in this tab until cleared or you leave
                the page. The camera stops after five minutes or when you leave.
              </p>
            </details>
          </section>
        </div>
      </main>
    </>
  );
}
