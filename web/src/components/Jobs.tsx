import type { JobSnap } from "../lib/api";
import { api } from "../lib/api";
import type { RecentItem } from "../lib/store";
import { useEffect, useRef, useState } from "react";
import { PLATFORM_NAME, bytes, cx, duration, isIOS, mimeFor, speed } from "../lib/util";
import { ErrorBlock } from "./Feedback";
import { SponsorLine } from "./Sponsor";
import { MiniHeader } from "./Media";

export interface JobMeta {
  thumb: string | null;
  aspect: string;
  platform: string;
  what: string; // e.g. "1080p60 MP4"
  muxed: boolean;
  convert: boolean;
  gif: boolean;
}

type Step = [string, JobSnap["status"][]];

function stepsFor(job: JobSnap, meta: JobMeta): Step[] {
  if (job.mode === "audio")
    return [["Fetch", ["queued", "fetching"]], ["Audio", ["downloading_audio", "downloading_video"]], [meta.convert ? "Convert" : "Extract", ["converting", "merging"]], ["Ready", ["ready"]]];
  if (job.mode === "video")
    return [["Fetch", ["queued", "fetching"]], ["Video", ["downloading_video", "downloading_audio"]], [meta.gif ? "GIF" : "Finish", ["converting", "merging"]], ["Ready", ["ready"]]];
  if (meta.muxed)
    return [["Fetch", ["queued", "fetching"]], ["Download", ["downloading_video", "downloading_audio"]], [meta.gif ? "GIF" : "Finish", ["merging", "converting"]], ["Ready", ["ready"]]];
  return [["Fetch", ["queued", "fetching"]], ["Video", ["downloading_video"]], ["Audio", ["downloading_audio"]], [meta.gif ? "GIF" : "Merge", ["merging", "converting"]], ["Ready", ["ready"]]];
}

const HEAD: Record<JobSnap["status"], string> = {
  queued: "Waiting in line",
  fetching: "Getting ready",
  downloading_video: "Downloading video",
  downloading_audio: "Downloading audio",
  merging: "Merging video and audio",
  converting: "Converting",
  ready: "Ready",
  failed: "Failed",
  cancelled: "Download cancelled",
};

export function statusText(j: JobSnap): string {
  if (j.status === "failed") return j.error?.title ?? "Failed";
  if (j.status.startsWith("downloading") && j.percent != null) return `${HEAD[j.status]}, ${Math.floor(j.percent)}%`;
  if (j.status === "ready" && isIOS()) return "On server";
  if (j.status === "ready") return j.size ? `Ready, ${bytes(j.size)}` : "Ready";
  return HEAD[j.status];
}

type CardProps = {
  job: JobSnap;
  meta: JobMeta;
  local: boolean;
  onCancel: () => void;
  onAgain: () => void;
  onAction: (a: string) => void;
  autoSaved: boolean;
};

export function JobCard(props: CardProps) {
  return <Card key={props.job.id} {...props} />;
}

function Card({ job, meta, local, onCancel, onAgain, onAction, autoSaved }: CardProps) {
  const ios = isIOS();
  const transfer = useDeviceFile(ios && job.status === "ready" ? job : null);
  const pending = ios && job.status === "ready" && !transfer.file;
  const heading = pending ? (transfer.error ? "Transfer interrupted" : "Downloading to device") : HEAD[job.status];
  const steps = stepsFor(job, meta);
  let at = steps.findIndex(([, st]) => st.includes(job.status));
  if (pending) steps[steps.length - 1] = ["Device", ["ready"]];
  if (job.status === "failed" || job.status === "cancelled") at = -1;
  const live = !["ready", "failed", "cancelled"].includes(job.status);
  const downloading = job.status.startsWith("downloading");
  const pct = job.percent ?? 0;
  return (
    <section className="job" aria-labelledby={`jh-${job.id}`}>
      <div className="job-head">
        <h2 id={`jh-${job.id}`}>{job.status === "failed" ? "Download failed" : heading}</h2>
        <span className="mono job-what">{meta.what}</span>
      </div>

      {job.status !== "failed" && job.status !== "cancelled" && (
        <ol className="steps" aria-label="Stages">
          {steps.map(([name], i) => (
            <li key={name} className={cx(i < at && "done", i === at && (pending || job.status !== "ready") && "now", !pending && job.status === "ready" && "done")}
              aria-current={i === at ? "step" : undefined}>
              {name}
            </li>
          ))}
        </ol>
      )}

      {live && (
        <>
          <div className={cx("bar", !downloading && "bar-wait")} role="progressbar" aria-label={HEAD[job.status]}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={downloading && job.percent != null ? Math.round(pct) : undefined}
            aria-valuetext={downloading && job.percent != null ? `${Math.round(pct)} percent` : HEAD[job.status]}>
            <i style={downloading ? { width: `${pct}%` } : undefined} />
          </div>
          <div className="readout mono">
            <div className="pct" aria-hidden="true">{downloading && job.percent != null ? `${pct.toFixed(1)}%` : job.status === "queued" ? "–" : "…"}</div>
          </div>
          <div className="readout mono" aria-hidden="true">
            <div><b>{job.downloaded != null ? `${bytes(job.downloaded).replace(/ (MB|GB|KB)$/, "")} / ${bytes(job.total)}` : "–"}</b><span>downloaded</span></div>
            <div><b>{speed(job.speed)}</b><span>speed</span></div>
            <div><b>{job.eta != null ? duration(job.eta) : "–"}</b><span>left</span></div>
          </div>
          <div className="job-foot">
            <p className="small">{job.status === "merging" ? "Merging is a remux: the video is copied, not re-encoded." :
              job.status === "queued" ? "It starts when a slot frees up." : "You can keep using SnagOtter while this runs."}</p>
            <button className="btn btn-2" onClick={onCancel}>Cancel download</button>
          </div>
        </>
      )}

      {pending && (
        <>
          <div className="bar" role="progressbar" aria-label="Downloading to device"
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={transfer.percent}>
            <i style={{ width: transfer.percent + "%" }} />
          </div>
          <div className="readout mono">
            <div className="pct">{transfer.percent}%</div>
            <div>{bytes(transfer.loaded)} / {bytes(job.size)}</div>
          </div>
          <div className="job-foot">
            {transfer.error ? (
              <>
                <p className="small" role="alert">{transfer.error === "expired" ? "This download expired." : "The transfer stopped. Retry to resume."}</p>
                <button className="btn btn-2" onClick={transfer.error === "expired" ? () => onAction("retry") : transfer.retry}>Try again</button>
              </>
            ) : (
              <>
                <p className="small">Keep SnagOtter open until the file is on your device.</p>
                <button className="btn btn-2" onClick={onAgain}>Stop transfer</button>
              </>
            )}
          </div>
        </>
      )}

      {job.status === "ready" && !pending && (
        <div className="done-block">
          <p className="fname" dir="auto">{job.filename}</p>
          <p className="small" role="status">
            {job.saved_to ? `Saved to ${job.saved_to}` : autoSaved ? `Sent to your browser's downloads${job.size ? `, ${bytes(job.size)}` : ""}.` : `${bytes(job.size)}, ready to save.`}
          </p>
          <div className="row-actions">
            {transfer.file ? <IOSSave file={transfer.file} /> : (
              <a className="btn btn-1" href={api.fileUrl(job.id)} download={job.filename ?? true}>
                {autoSaved ? "Download again" : "Save file"}
              </a>
            )}
            {local && !job.saved_to && (
              <button className="btn btn-2" onClick={() => onAction("save")}>Save to the SnagOtter folder</button>
            )}
            {job.extras.includes("subtitles") && <a className="btn btn-quiet" href={api.fileUrl(job.id, "subtitles")}>Subtitles (.srt)</a>}
            {job.extras.includes("thumbnail") && <a className="btn btn-quiet" href={api.fileUrl(job.id, "thumbnail")}>Thumbnail</a>}
            <button className="btn btn-quiet" onClick={onAgain}>Pick another format</button>
          </div>
          <SponsorLine />
        </div>
      )}

      {job.status === "failed" && job.error && <ErrorBlock error={job.error} local={local} onAction={onAction} embedded />}
      {job.status === "cancelled" && (
        <div className="row-actions">
          <p className="small">Partial files were deleted.</p>
          <button className="btn btn-2" onClick={onAgain}>Pick a format again</button>
        </div>
      )}
      <span className="sr" aria-live="polite">{pending ? heading : ["ready", "failed", "cancelled", "merging", "converting"].includes(job.status) ? statusText(job) : ""}</span>
    </section>
  );
}

export function JobFocus(props: Parameters<typeof JobCard>[0] & { title: string; sub: string }) {
  const { meta } = props;
  return (
    <>
      <MiniHeader title={props.title} sub={props.sub} thumb={meta.thumb} aspect={meta.aspect} platform={meta.platform} />
      <JobCard {...props} />
    </>
  );
}

export function Queue({ jobs, focus, onFocus }: { jobs: JobSnap[]; focus: string | null; onFocus: (id: string) => void }) {
  if (!jobs.length) return null;
  const active = jobs.filter((j) => !["ready", "failed", "cancelled"].includes(j.status)).length;
  return (
    <section aria-labelledby="queue-h">
      <h2 id="queue-h">Queue {active ? <span className="count mono">{active} active</span> : null}</h2>
      <ul className="queue">
        {jobs.map((j) => (
          <li key={j.id} className={cx(!["ready", "failed", "cancelled"].includes(j.status) && "now", j.status === "failed" && "bad", j.status === "ready" && "ok")}>
            <button className="qbtn" onClick={() => onFocus(j.id)} aria-current={j.id === focus || undefined}>
              <span className="u" dir="auto">{j.title ?? j.url.replace(/^https?:\/\/(www\.)?/, "")}</span>
              <span className="st">{statusText(j)}</span>
              {j.status.startsWith("downloading") && (
                <span className="minibar" aria-hidden="true"><i style={{ width: `${j.percent ?? 0}%` }} /></span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const rel = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
function ago(t: number) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return rel.format(-Math.round(s / 60), "minute");
  if (s < 86400) return rel.format(-Math.round(s / 3600), "hour");
  return rel.format(-Math.round(s / 86400), "day");
}

export function Recent({ items, onClear, onOpen }: { items: RecentItem[]; onClear: () => void; onOpen: (url: string) => void }) {
  return (
    <section aria-labelledby="recent-h">
      <div className="sec-head">
        <h2 id="recent-h">Recent</h2>
        {items.length > 0 && <button className="linkbtn" onClick={onClear}>Clear</button>}
      </div>
      {items.length === 0 ? (
        <p className="empty-note">Downloads you finish show up here. The list stays in this browser.</p>
      ) : (
        <ul className="queue recent">
          {items.slice(0, 8).map((r) => (
            <li key={r.id}>
              <button className="qbtn" onClick={() => onOpen(r.url)} title="Fetch this link again">
                <span className="u" dir="auto">{r.title}</span>
                <span className="st">{PLATFORM_NAME[r.platform as keyof typeof PLATFORM_NAME] ?? r.platform}, {r.size ? bytes(r.size) : "done"}, {ago(r.at)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Handles() {
  const rows: [string, string][] = [
    ["YouTube", "Videos, Shorts, Music, finished live streams, playlists"],
    ["Instagram", "Reels, posts, carousels"],
    ["TikTok", "Videos and short links, without the watermark when one is offered"],
    ["X", "Videos and GIFs, including posts with several"],
    ["Facebook", "Public videos and Reels"],
    ["Other", "Most sites yt-dlp supports"],
  ];
  return (
    <section aria-labelledby="handles-h">
      <h2 id="handles-h">What it handles</h2>
      <ul className="handles">
        {rows.map(([a, b]) => <li key={a}><b>{a}</b><span>{b}</span></li>)}
      </ul>
    </section>
  );
}

// Only one completed file is retained when switching between queue items.
let latest: { url: string; file: File } | undefined;
const MAX_PART = 32 * 1024 * 1024;
const LANES = 4;

function useDeviceFile(job: (JobSnap & { parallel_ranges?: boolean }) | null) {
  const url = job ? api.fileUrl(job.id) : "";
  const size = job?.size ?? 0;
  const filename = job?.filename;
  const [file, setFile] = useState<File | null>(() => latest?.url === url ? latest.file : null);
  const [loaded, setLoaded] = useState(0);
  const [error, setError] = useState<"expired" | "network" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [single, setSingle] = useState(false);
  const supportsRanges = job?.parallel_ranges === true;
  const parts = useRef<Blob[]>([]);

  useEffect(() => {
    if (!url || file) return;
    latest = undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const chunks = parts.current;
    // Balance the last batch too. A 111 MB video takes four equal requests.
    const ranged = !single && size > 16 * 1024 * 1024;
    const count = ranged ? LANES * Math.ceil(size / (MAX_PART * LANES)) : 1;
    const partSize = Math.ceil(size / count);
    const progress = Array.from({ length: count }, (_, i) => chunks[i]?.size ?? 0);
    const report = () => setLoaded(progress.reduce((a, b) => a + b, 0));
    report();

    // Current engines advertise range support in the ready event. On older
    // engines wait only for the first 206 headers, never for a full part.
    let parallel = ranged && (supportsRanges || (!!chunks[0] && chunks[0].size !== size));
    let startLanes: () => void;
    const headers = new Promise<void>((resolve) => { startLanes = resolve; });
    function read(i: number, range: boolean) {
      return new Promise<Blob>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const start = i * partSize;
        const end = Math.min(size, start + partSize);
        xhr.open("GET", url);
        if (range) xhr.setRequestHeader("Range", `bytes=${start}-${end - 1}`);
        xhr.responseType = "blob";
        xhr.onreadystatechange = () => {
          if (xhr.readyState !== XMLHttpRequest.HEADERS_RECEIVED) return;
          if (range && xhr.status === 206) {
            const match = /^content-range:\s*([^\r\n]+)/im.exec(xhr.getAllResponseHeaders());
            if (match && match[1].trim() !== `bytes ${start}-${end - 1}/${size}`) {
              xhr.abort();
              return;
            }
            if (i === 0) {
              parallel = true;
              startLanes();
            }
          } else if (xhr.status === 200 && (parallel || i !== 0)) {
            reject("unsupported");
            xhr.abort();
          }
        };
        let timer = 0;
        const abort = () => xhr.abort();
        signal.addEventListener("abort", abort, { once: true });
        const reset = () => {
          clearTimeout(timer);
          timer = window.setTimeout(abort, 45000);
        };
        xhr.onloadend = () => {
          clearTimeout(timer);
          signal.removeEventListener("abort", abort);
        };
        xhr.onprogress = (e) => {
          reset();
          progress[i] = e.loaded;
          if (!signal.aborted) report();
        };
        xhr.onerror = xhr.onabort = xhr.ontimeout = () => reject("network");
        xhr.onload = () => {
          const body: Blob | null = xhr.response;
          if (xhr.status === 404 || xhr.status === 410) return reject("expired");
          const whole = xhr.status === 200 && i === 0 && !parallel;
          const partial = range && xhr.status === 206;
          if (!body?.size || (!partial && !whole) || (size && body.size !== (whole ? size : end - start))
              || (mimeFor(filename) === "video/mp4" && body.type && !body.type.startsWith("video/mp4"))) {
            return reject("network");
          }
          resolve(body);
        };
        reset();
        xhr.send();
      });
    }

    async function part(i: number) {
      if (chunks[i] || signal.aborted) return;
      try {
        chunks[i] = await read(i, ranged);
      } catch (reason) {
        if (signal.aborted || reason === "expired" || reason === "unsupported" || !navigator.onLine) throw reason;
        // A failed first range can be a network that disallows Range headers.
        chunks[i] = await read(i, ranged && (parallel || i !== 0));
      }
      progress[i] = chunks[i].size;
      if (!signal.aborted) report();
    }

    async function run() {
      const first = part(0);
      if (!parallel) await Promise.race([first, headers]);
      if (signal.aborted) return;
      if (ranged && parallel) {
        let next = 1;
        const worker = async () => {
          while (!signal.aborted && next < count) await part(next++);
        };
        await Promise.all([first.then(worker), ...Array.from({ length: LANES - 1 }, worker)]);
      }
      if (signal.aborted) return;
      const video = mimeFor(filename) === "video/mp4";
      const stem = filename?.replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{N}-]+/gu, " ").slice(0, 64).trim();
      const name = video ? (stem || "SnagOtter") + ".mp4" : filename || "SnagOtter";
      const result = new File(chunks[0].size === size ? [chunks[0]] : chunks, name, { type: mimeFor(name) });
      if (!result.size || (size && result.size !== size)) throw new Error("Incomplete transfer");
      latest = { url, file: result };
      parts.current = [];
      setFile(result);
    }
    run().catch((reason) => {
      if (signal.aborted) return;
      controller.abort();
      if (reason === "unsupported" && ranged) {
        // A proxy stripped Range. Cancel the extra responses before their
        // bodies arrive and fall back to a single whole-file request.
        parts.current = [];
        setSingle(true);
        return;
      }
      setError(reason === "expired" ? "expired" : "network");
    });
    return () => controller.abort();
  }, [url, size, filename, attempt, file, single, supportsRanges]);

  const percent = size ? Math.min(99, Math.floor(100 * loaded / size)) : 0;
  return { file, loaded, percent, error, retry: () => { setError(null); setAttempt((n) => n + 1); } };
}

function IOSSave({ file }: { file: File }) {
  const [fallback, setFallback] = useState(() => typeof navigator.share !== "function");
  const [preview, setPreview] = useState(false);
  const [localUrl, setLocalUrl] = useState("");
  const video = file.type === "video/mp4";
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setLocalUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // iOS owns both destinations. Invoke share in the same tap, with the
  // already-complete file. Never navigate the PWA to the engine's domain.
  const share = async () => {
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setFallback(true);
    }
  };
  return (
    <>
      {!fallback && <button className="btn btn-1" onClick={share}>{video ? "Save to Photos" : "Save or share"}</button>}
      {fallback ? (
        localUrl && <a className="btn btn-2" download={file.name} href={localUrl}>Save to Files</a>
      ) : video && <button className="btn btn-2" onClick={share}>Save to Files</button>}
      {video && <button className="btn btn-2" onClick={() => setPreview(!preview)}>{preview ? "Close video" : "Open video"}</button>}
      {preview && localUrl && <video src={localUrl} controls playsInline style={{ width: "100%" }} />}
      <p className="small" role="status">
        {fallback ? "Sharing unavailable. Save the file locally and open it in Files."
          : video ? "Choose Save Video for Photos or Save to Files in the share sheet." : "Choose Save to Files in the share sheet."}
      </p>
    </>
  );
}
