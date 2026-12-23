"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  Aperture,
  Activity,
  Box,
  Clock3,
  Cpu,
  Expand,
  LoaderCircle,
  ScanLine,
  ShieldCheck,
  Shrink,
  SlidersHorizontal,
  Square,
  SwitchCamera,
  X,
} from "lucide-react";
import { APP_NAME, duration } from "@/lib/common";
import { labels } from "@/lib/detections";
import { Scanner, type Scan, type ScanState } from "@/lib/scanner";
import { Hologram, Sights } from "./art";
import "./style.css";

export default function ScannerPage() {
  const shell = useRef<HTMLElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const controller = useRef<Scanner | null>(null);
  const [state, setState] = useState<ScanState>("Camera off");
  const [scan, setScan] = useState<Scan | null>(null);
  const [message, setMessage] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [supported, setSupported] = useState(false);
  const [switchable, setSwitchable] = useState(false);
  const [settings, setSettings] = useState(false);
  const [threshold, setThreshold] = useState(45);
  const [sweep, setSweep] = useState(true);
  const active = state !== "Camera off",
    scanning = state === "Scanning";

  useEffect(() => {
    const root = shell.current!;
    const changed = () => setFullscreen(document.fullscreenElement === root);
    const configure = () =>
      setSupported(!!document.fullscreenEnabled && !!root.requestFullscreen);
    configure();
    document.addEventListener("fullscreenchange", changed);
    const instance = new Scanner(video.current!, {
      state: (next) => {
        setState(next);
        if (next === "Camera off") {
          setSettings(false);
          if (document.fullscreenElement === root)
            void document.exitFullscreen().catch(() => {});
        }
      },
      notice: setMessage,
      readout: setScan,
      elapsed: (ms) => setSeconds(Math.floor(ms / 1000)),
      switchable: setSwitchable,
    });
    controller.current = instance;
    // Only the installed app's launch URL requests the camera automatically.
    // Consume it once so Stop, Back and a permission denial stay stopped.
    const installed =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone;
    const launch = requestAnimationFrame(() => {
      const url = new URL(window.location.href);
      if (
        !installed ||
        document.hidden ||
        url.searchParams.get("launch") !== "home"
      )
        return;
      url.searchParams.delete("launch");
      window.history.replaceState(window.history.state, "", url);
      instance.start();
    });
    return () => {
      cancelAnimationFrame(launch);
      document.removeEventListener("fullscreenchange", changed);
      instance.stop();
    };
  }, []);

  function enterFullscreen() {
    // Fullscreen the whole HUD. Native video fullscreen hides its overlays.
    if (document.fullscreenEnabled && !document.fullscreenElement)
      void shell.current
        ?.requestFullscreen({ navigationUI: "hide" })
        .catch(() => {});
  }
  function toggleFullscreen() {
    if (document.fullscreenElement)
      void document.exitFullscreen().catch(() => {});
    else enterFullscreen();
  }
  function start() {
    enterFullscreen();
    controller.current?.start();
  }
  const tracks = scan?.tracks.filter((t) => t.score >= threshold / 100) ?? [];
  const tags = scan ? labels(tracks, scan.width, scan.height) : [];
  return (
    <main
      className="scanner"
      ref={shell}
      data-active={active}
      onKeyDown={(event) => {
        if (event.key === "Escape") setSettings(false);
      }}
    >
      <video
        ref={video}
        hidden={!active}
        playsInline
        muted
        disablePictureInPicture
        aria-label="Scanner camera"
      />
      <div className="scanner-glass" />
      <Sights sweep={scanning && sweep} />
      <div className="scan-top">
        <span className="scan-brand">
          <Aperture size={28} />
          {APP_NAME}
          <span>Scanner</span>
        </span>
        <div className="scan-options">
          {supported && (
            <button
              title={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              onClick={toggleFullscreen}
            >
              {fullscreen ? <Shrink /> : <Expand />}
            </button>
          )}
          <Link
            prefetch={false}
            href="/"
            aria-label="Exit scanner"
            title="Return to Watch mode"
            onClick={() => controller.current?.stop()}
          >
            <X />
          </Link>
        </div>
      </div>

      {!active ? (
        <div className="scan-start">
          <Hologram />
          <h1>Object scanner</h1>
          <p>
            Point your camera at everyday objects to identify them in real time.
          </p>
          <button className="activate" onClick={start}>
            <ScanLine size={21} />
            Start scanner
          </button>
          {message ? (
            <p className="scan-error" role="alert">
              {message}
            </p>
          ) : (
            <div className="local-note">
              <ShieldCheck size={15} /> Video stays on this device
            </div>
          )}
        </div>
      ) : (
        <>
          <h1 className="sr-scan">Object scanner</h1>
          <div className="scan-progress" role="status">
            {scanning ? <i /> : <LoaderCircle size={14} className="spin" />}
            {state}
            <span>
              <Clock3 size={12} />
              {duration(seconds * 1000)}
            </span>
          </div>
          {scanning && (
            <div className="targets" role="list" aria-label="Detected objects">
              {tracks.map(({ id, x, y, w, h, label, score }, i) => (
                <div role="listitem" key={id} className="target">
                  <div
                    className="object-bounds"
                    style={{
                      left: x * 100 + "%",
                      top: y * 100 + "%",
                      width: w * 100 + "%",
                      height: h * 100 + "%",
                    }}
                  >
                    <i />
                    <i />
                    <i />
                    <i />
                    <span />
                  </div>
                  <div
                    className="object-tag"
                    style={{ left: tags[i].x, top: tags[i].y }}
                  >
                    <b>{label}</b>
                    <span>{Math.round(score * 100)}%</span>
                  </div>
                </div>
              ))}
            </div>
          )}
          {scanning && !tracks.length && (
            <p className="scan-empty">
              {scan ? "Looking for objects…" : "Analyzing first frame…"}
            </p>
          )}

          <div className="scan-actions">
            {switchable && (
              <button
                className="instrument"
                title="Switch camera"
                aria-label="Switch camera"
                onClick={() => controller.current?.switchCamera()}
              >
                <SwitchCamera />
              </button>
            )}
            <button
              className="scan-stop"
              onClick={() => controller.current?.stop()}
            >
              <Square size={13} fill="currentColor" />
              Stop
            </button>
            <button
              className="instrument"
              title="Scanner settings"
              aria-label="Scanner settings"
              aria-controls="scanner-settings"
              aria-expanded={settings}
              onClick={() => setSettings(!settings)}
            >
              <SlidersHorizontal />
            </button>
          </div>
          {settings && (
            <section
              id="scanner-settings"
              className="scanner-settings"
              aria-label="Scanner settings"
            >
              <div>
                <label htmlFor="confidence">Minimum confidence</label>
                <b>{threshold}%</b>
              </div>
              <input
                type="range"
                id="confidence"
                min="30"
                max="90"
                step="5"
                value={threshold}
                onChange={(event) => setThreshold(Number(event.target.value))}
              />
              <label>
                <input
                  type="checkbox"
                  checked={sweep}
                  onChange={(event) => setSweep(event.target.checked)}
                />
                Scan sweep
              </label>
              <p>
                Recognizes 80 common object categories. Higher thresholds hide
                less certain matches.
              </p>
            </section>
          )}
        </>
      )}

      <div className="scan-bottom">
        <div className="scan-data">
          {active ? (
            <>
              <span>
                <Box />
                {tracks.length} {tracks.length === 1 ? "object" : "objects"}
              </span>
              <span>
                <Activity />
                {scan ? scan.ms + " ms" : "—"}
                <em>{scan?.hz ? " / " + scan.hz.toFixed(1) + " Hz" : ""}</em>
              </span>
            </>
          ) : (
            <span>
              <i />
              Standby
            </span>
          )}
        </div>
        <span className="scan-device">
          <Cpu />
          <span>On device</span>
          <em>$0 API</em>
        </span>
      </div>
    </main>
  );
}
