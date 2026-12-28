"use client";

import { useEffect, useRef, useState } from "react";
import { Sparkles, Scissors, Download, Film, Clock3, Captions, LoaderCircle, AlertCircle, WandSparkles } from "lucide-react";

type Clip = { start: number; end: number; title: string; reason: string; caption: string; score: number };
type FFmpegInstance = { load: (opts?: any) => Promise<void>; writeFile: (name: string, data: Uint8Array) => Promise<void>; exec: (args: string[]) => Promise<void>; readFile: (name: string) => Promise<Uint8Array>; deleteFile: (name: string) => Promise<void> };

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [videoUrlInput, setVideoUrlInput] = useState("");
  const [duration, setDuration] = useState(0);
  const [clips, setClips] = useState<Clip[]>([]);
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [exporting, setExporting] = useState<number | null>(null);
  const [portrait, setPortrait] = useState(true);
  const [status, setStatus] = useState("Ready when you are");
  const videoRef = useRef<HTMLVideoElement>(null);
  const ffmpegRef = useRef<FFmpegInstance | null>(null);
  const objectUrl = useRef("");

  useEffect(() => () => { if (objectUrl.current) URL.revokeObjectURL(objectUrl.current); }, []);

  function chooseVideo(next: File | undefined) {
    if (!next) return;
    if (!next.type.startsWith("video/")) { setError("Please choose a video file."); return; }
    if (next.size > 500 * 1024 * 1024) { setError("This browser MVP supports files up to 500 MB. Try a shorter or smaller video."); return; }
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    const url = URL.createObjectURL(next);
    objectUrl.current = url;
    setFile(next); setClips([]); setError(""); setReady(false); setProgress(0);
    const v = document.createElement("video");
    v.preload = "metadata"; v.onloadedmetadata = () => setDuration(v.duration || 0); v.src = url;
  }

  async function analyze() {
    if (!file || !duration) return;
    setBusy("Preparing video samples"); setError(""); setProgress(4); setStatus("Sampling key frames");
    try {
      const video = document.createElement("video");
      video.muted = true; video.playsInline = true; video.src = objectUrl.current;
      await new Promise<void>((resolve, reject) => { video.onloadedmetadata = () => resolve(); video.onerror = () => reject(new Error("Could not read this video format.")); });
      const count = Math.min(14, Math.max(6, Math.ceil(duration / 12)));
      const frames: { time: number; data: string }[] = [];
      const canvas = document.createElement("canvas");
      canvas.width = 640; canvas.height = 360;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Your browser could not prepare video frames.");
      for (let i = 0; i < count; i++) {
        const time = Math.min(Math.max(0.1, duration - 0.15), (duration * (i + 0.5)) / count);
        video.currentTime = time;
        await new Promise<void>((resolve) => { video.onseeked = () => resolve(); });
        const scale = Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
        const w = video.videoWidth * scale, h = video.videoHeight * scale;
        ctx.fillStyle = "#080b12"; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(video, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
        frames.push({ time, data: canvas.toDataURL("image/jpeg", 0.72) });
        setProgress(5 + Math.round(((i + 1) / count) * 35));
      }
      setBusy("Finding your best moments"); setStatus("AI is reviewing the moments");
      const response = await fetch("/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ duration, frames }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "AI analysis failed.");
      setClips(data.clips); setProgress(100); setReady(true); setStatus("Highlights are ready");
    } catch (e: any) { setError(e.message || "Something went wrong."); setStatus("Analysis stopped"); }
    finally { setBusy(""); }
  }

  async function analyzeUrl() {
    const value = videoUrlInput.trim();
    if (!value) { setError("Paste a direct HTTPS MP4 video URL."); return; }
    let parsed: URL;
    try { parsed = new URL(value); } catch { setError("That is not a valid URL."); return; }
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== "https:" || parsed.username || parsed.password ||
      host === "localhost" || host.endsWith(".localhost") || host === "127.0.0.1" ||
      host === "::1" || /^10\\./.test(host) || /^192\\.168\\./.test(host) ||
      /^172\\.(1[6-9]|2[0-9]|3[01])\\./.test(host) ||
      host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtu.be") {
      setError("Use a public HTTPS direct video-file URL. YouTube watch links cannot be exported as MP4 by this tool.");
      return;
    }
    setBusy("Fetching your video from its URL"); setError(""); setProgress(8); setReady(false); setClips([]);
    try {
      const response = await fetch(value, { mode: "cors", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(45000) });
      if (!response.ok) throw new Error("The video host did not allow the download (HTTP " + response.status + ").");
      const type = (response.headers.get("content-type") || "").toLowerCase();
      if (!type.startsWith("video/") && !/\\.(mp4|mov|webm)(?:$|[?#])/i.test(parsed.pathname + parsed.search)) {
        throw new Error("This URL did not return a video file. Paste a direct MP4, MOV, or WEBM file URL.");
      }
      const declaredSize = Number(response.headers.get("content-length") || 0);
      if (declaredSize > 500 * 1024 * 1024) throw new Error("This browser version supports video files up to 500 MB.");
      const blob = await response.blob();
      if (!blob.size || blob.size > 500 * 1024 * 1024) throw new Error("The video is empty or larger than the 500 MB limit.");
      const mime = type.startsWith("video/") ? type.split(";")[0] : "video/mp4";
      const downloaded = new File([blob], "clipforge-source." + (mime.includes("webm") ? "webm" : mime.includes("quicktime") ? "mov" : "mp4"), { type: mime });
      const localUrl = URL.createObjectURL(downloaded);
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      objectUrl.current = localUrl;
      setFile(downloaded);
      setBusy("Reading video duration"); setProgress(20);
      const v = document.createElement("video");
      v.preload = "metadata"; v.src = localUrl;
      const seconds = await new Promise<number>((resolve, reject) => {
        v.onloadedmetadata = () => resolve(v.duration || 0);
        v.onerror = () => reject(new Error("The downloaded file could not be opened as a video."));
      });
      if (!Number.isFinite(seconds) || seconds <= 0) throw new Error("Could not read the video duration.");
      setDuration(seconds);
      setStatus("Video fetched successfully. Ready for AI analysis.");
      setProgress(30);
      await analyzeDownloadedFile(downloaded, localUrl, seconds);
    } catch (e: any) {
      setError(e.message || "Could not fetch this video. The host may block browser access (CORS).");
      setStatus("URL import stopped");
    } finally { setBusy(""); }
  }

  async function analyzeDownloadedFile(downloaded: File, localUrl: string, seconds: number) {
    setBusy("Sampling video frames"); setProgress(32);
    const video = document.createElement("video");
    video.muted = true; video.playsInline = true; video.src = localUrl;
    await new Promise<void>((resolve, reject) => { video.onloadedmetadata = () => resolve(); video.onerror = () => reject(new Error("Could not read this video format.")); });
    const count = Math.min(14, Math.max(6, Math.ceil(seconds / 12)));
    const frames: { time: number; data: string }[] = [];
    const canvas = document.createElement("canvas"); canvas.width = 640; canvas.height = 360;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Your browser could not prepare video frames.");
    for (let i = 0; i < count; i++) {
      const time = Math.min(Math.max(0.1, seconds - 0.15), (seconds * (i + 0.5)) / count);
      video.currentTime = time;
      await new Promise<void>((resolve) => { video.onseeked = () => resolve(); });
      const scale = Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
      const w = video.videoWidth * scale, h = video.videoHeight * scale;
      ctx.fillStyle = "#080b12"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(video, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
      frames.push({ time, data: canvas.toDataURL("image/jpeg", 0.72) });
      setProgress(32 + Math.round(((i + 1) / count) * 38));
    }
    setBusy("Finding your best moments");
    const response = await fetch("/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ duration: seconds, frames }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "AI analysis failed.");
    setClips(data.clips); setProgress(100); setReady(true); setStatus("Highlights are ready to export.");
  }

  async function getFFmpeg() {
    if (ffmpegRef.current) return ffmpegRef.current;
    setBusy("Loading video editor");
    const { FFmpeg } = await import("@ffmpeg/ffmpeg");
    const { toBlobURL } = await import("@ffmpeg/util");
    const ff = new FFmpeg();
    ff.on("progress", ({ progress }: { progress: number }) => setProgress(Math.round(progress * 100)));
    const base = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd";
    await ff.load({ coreURL: await toBlobURL(base + "/ffmpeg-core.js", "text/javascript"), wasmURL: await toBlobURL(base + "/ffmpeg-core.wasm", "application/wasm") });
    ffmpegRef.current = ff as unknown as FFmpegInstance;
    return ffmpegRef.current;
  }

  async function exportClip(clip: Clip, index: number) {
    if (!file) return;
    setExporting(index); setError(""); setProgress(0);
    try {
      const ff = await getFFmpeg();
      setBusy("Preparing your clip");
      await ff.writeFile("source-video", new Uint8Array(await file.arrayBuffer()));
      const filter = portrait
        ? "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920"
        : "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2";
      const output = `clip-${index + 1}.mp4`;
      await ff.exec(["-ss", clip.start.toFixed(2), "-i", "source-video", "-t", (clip.end - clip.start).toFixed(2), "-vf", filter, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23", "-c:a", "aac", "-movflags", "+faststart", output]);
      const bytes = await ff.readFile(output);
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "video/mp4" }));
      const a = document.createElement("a"); a.href = url; a.download = `clipforge-${index + 1}.mp4`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      await ff.deleteFile(output);
      setStatus("Clip exported");
    } catch (e: any) {
      setError("Export failed: " + (e.message || "Your device may not have enough memory. Try a shorter video."));
    } finally { setBusy(""); setExporting(null); }
  }

  function downloadSrt(clip: Clip, index: number) {
    const stamp = (s: number) => { const ms = Math.floor((s % 1) * 1000); const total = Math.floor(s); return `${String(Math.floor(total / 3600)).padStart(2,"0")}:${String(Math.floor((total % 3600)/60)).padStart(2,"0")}:${String(total % 60).padStart(2,"0")},${String(ms).padStart(3,"0")}`; };
    const text = `1\n${stamp(0)} --> ${stamp(Math.max(2, clip.end - clip.start))}\n${clip.caption}\n`;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `clipforge-${index + 1}.srt`; a.click(); URL.revokeObjectURL(url);
  }

  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

  return <main className="shell">
    <nav className="nav"><a className="brand" href="#"><span className="brand-icon"><Scissors size={19}/></span> clipforge<span className="brand-ai">AI</span></a><span className="nav-note"><span className="live-dot"/> YOUR CREATIVE WORKSPACE</span></nav>
    <section className="hero">
      <div className="eyebrow"><Sparkles size={14}/> AI VIDEO REPURPOSING STUDIO</div>
      <h1>Make every second<br/><span>count.</span></h1>
      <p className="hero-copy">Drop in a long video. Let AI spot the moments worth sharing. Turn them into scroll-stopping clips.</p>
    </section>

    <section className="workspace">
      <div className="section-head"><div><div className="step">01 / VIDEO URL</div><h2>Paste your video link</h2></div><span className="format-note">HTTPS · up to 500 MB</span></div>
      <div className="link-entry">
        <label className="link-entry-title" htmlFor="video-url"><strong>Turn a video URL into edited clips</strong><span>Paste a direct MP4, MOV, or WEBM file URL.</span></label>
        <input id="video-url" className="url-input" type="url" value={videoUrlInput} onChange={e => setVideoUrlInput(e.target.value)} placeholder="https://example.com/video.mp4" autoComplete="url"/>
        <p className="link-hint">ClipForge fetches the source video in your browser, AI finds the highlights, and FFmpeg creates downloadable MP4 clips. The video host must allow browser access (CORS). YouTube watch links are not direct video files and cannot be exported here.</p>
        <button className="primary url-primary" onClick={analyzeUrl} disabled={!!busy || !videoUrlInput.trim()}>{busy ? <LoaderCircle className="spin" size={17}/> : <WandSparkles size={17}/>} {busy || "Fetch video & find highlights"}</button>
      </div>
      {file && <div className="video-panel"><video ref={videoRef} src={objectUrl.current} controls className="video-preview"/><div className="file-meta"><div className="file-symbol"><Film size={18}/></div><div className="file-name"><strong>{file.name}</strong><span>{(file.size / (1024*1024)).toFixed(1)} MB · {fmt(duration)} duration</span></div><button className="text-button" onClick={() => { setFile(null); setClips([]); setReady(false); setVideoUrlInput(""); }}>Remove</button></div></div>}
      {busy && !ready && <div className="progress-wrap"><div className="progress-label"><span>{busy}</span><span>{progress}%</span></div><div className="progress"><i style={{width: progress + "%"}}/></div></div>}
      {error && <div className="error"><AlertCircle size={17}/>{error}</div>}
    </section>

    {ready && <section className="results">
      <div className="section-head"><div><div className="step">02 / YOUR HIGHLIGHTS</div><h2>Moments worth sharing</h2></div><span className="result-count">{clips.length} CLIPS FOUND</span></div>
      <div className="export-settings"><div><strong>Export format</strong><span>Choose your destination layout</span></div><div className="format-toggle"><button className={portrait ? "selected" : ""} onClick={() => setPortrait(true)}>9:16 Vertical</button><button className={!portrait ? "selected" : ""} onClick={() => setPortrait(false)}>16:9 Landscape</button></div></div>
      <div className="clip-list">{clips.map((clip, i) => <article className="clip-card" key={i}>
        <div className="clip-top"><div className="clip-number">0{i+1}</div><div className="clip-info"><h3>{clip.title}</h3><p>{clip.reason}</p></div><div className="score"><strong>{clip.score}</strong><span>FIT SCORE</span></div></div>
        <div className="clip-bottom"><span><Clock3 size={14}/>{fmt(clip.start)} – {fmt(clip.end)} <i>·</i> {fmt(clip.end - clip.start)}</span><div className="clip-actions"><button className="sub-button" onClick={() => downloadSrt(clip, i)}><Captions size={15}/> SRT</button><button className="download-button" onClick={() => exportClip(clip, i)} disabled={exporting !== null}>{exporting === i ? <><LoaderCircle className="spin" size={15}/> Exporting</> : <><Download size={15}/> Download MP4</>}</button></div></div>
        <div className="caption-preview"><span>AI HOOK CAPTION</span><strong>{clip.caption}</strong></div>
      </article>)}</div>
      {busy && <div className="export-progress"><LoaderCircle className="spin" size={16}/>{busy} · {progress}%</div>}
      <p className="disclaimer">Each Download MP4 button creates a separate edited video file on your device. SRT files contain suggested hook text, not verbatim speech transcription.</p>
    </section>}

    <footer><a className="brand footer-brand" href="#"><span className="brand-icon"><Scissors size={16}/></span> clipforge<span className="brand-ai">AI</span></a><span>MAKE SOMETHING THAT MOVES.</span><span>© 2026 CLIPFORGE AI</span></footer>
  </main>;
}