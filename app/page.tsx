"use client";

import { useEffect, useRef, useState } from "react";
import { Upload, Sparkles, Scissors, Download, Film, Play, Clock3, Captions, LoaderCircle, CheckCircle2, AlertCircle, WandSparkles } from "lucide-react";

type Clip = { start: number; end: number; title: string; reason: string; caption: string; score: number };
type FFmpegInstance = { load: (opts?: any) => Promise<void>; writeFile: (name: string, data: Uint8Array) => Promise<void>; exec: (args: string[]) => Promise<void>; readFile: (name: string) => Promise<Uint8Array>; deleteFile: (name: string) => Promise<void> };

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [duration, setDuration] = useState(0);
  const [clips, setClips] = useState<Clip[]>([]);
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [exporting, setExporting] = useState<number | null>(null);
  const [portrait, setPortrait] = useState(true);
  const [status, setStatus] = useState("Ready when you are");
  const inputRef = useRef<HTMLInputElement>(null);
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
    const value = videoUrl.trim();
    if (!value) { setError("Paste a public YouTube link or direct HTTPS video URL."); return; }
    setBusy("Sending video link to Gemini"); setError(""); setProgress(20); setReady(false); setClips([]);
    try {
      const response = await fetch("/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ videoUrl: value }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not analyze this link.");
      setClips(data.clips); setDuration(Number(data.duration) || 0); setSourceUrl(value);
      setProgress(100); setReady(true); setStatus("Link highlights are ready");
    } catch (e: any) { setError(e.message || "Link analysis failed."); setStatus("Analysis stopped"); }
    finally { setBusy(""); }
  }

  function openAtTimestamp(seconds: number) {
    if (!sourceUrl) return;
    const u = new URL(sourceUrl);
    if (u.hostname.includes("youtu.be") || u.hostname.includes("youtube.com")) u.searchParams.set("t", String(Math.floor(seconds)));
    window.open(u.toString(), "_blank", "noopener,noreferrer");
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
      <div className="section-head"><div><div className="step">01 / UPLOAD</div><h2>Bring your footage</h2></div><span className="format-note">MP4 · MOV · WEBM · up to 500 MB</span></div>
      <div className="link-entry"><div className="link-entry-title"><strong>Paste a video link</strong><span>YouTube public videos and direct public HTTPS video URLs</span></div><div className="link-row"><input aria-label="Video URL" value={videoUrl} onChange={e => setVideoUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=..." /><button className="primary" onClick={analyzeUrl} disabled={!!busy || !videoUrl.trim()}><WandSparkles size={16}/> Analyze link</button></div><p className="link-hint">For link analysis, Gemini reads the public video. To download edited MP4 clips, upload the original video file below.</p></div><div className="or-divider"><span>OR UPLOAD A VIDEO FILE</span></div>
      <input ref={inputRef} type="file" accept="video/*" hidden onChange={e => chooseVideo(e.target.files?.[0])}/>
      {!file ? <button className="dropzone" onClick={() => inputRef.current?.click()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); chooseVideo(e.dataTransfer.files?.[0]); }}>
        <span className="upload-icon"><Upload size={24}/></span><strong>Drop your video here</strong><span>or <u>browse files</u> from your device</span><small>Your video stays in your browser. Only sampled frames are sent for AI analysis.</small>
      </button> : <div className="video-panel"><video ref={videoRef} src={objectUrl.current} controls className="video-preview"/><div className="file-meta"><div className="file-symbol"><Film size={18}/></div><div className="file-name"><strong>{file.name}</strong><span>{(file.size / (1024*1024)).toFixed(1)} MB · {fmt(duration)} duration</span></div><button className="text-button" onClick={() => { setFile(null); setClips([]); setReady(false); }}>Remove</button></div></div>}
      {file && <div className="analyze-row"><div className="privacy"><CheckCircle2 size={15}/> Private browser processing</div><button className="primary" onClick={analyze} disabled={!!busy || !duration}>{busy && !ready ? <LoaderCircle className="spin" size={17}/> : <WandSparkles size={17}/>} {busy && !ready ? busy : "Find my best moments"}</button></div>}
      {busy && !ready && <div className="progress-wrap"><div className="progress-label"><span>{busy}</span><span>{progress}%</span></div><div className="progress"><i style={{width: progress + "%"}}/></div></div>}
      {error && <div className="error"><AlertCircle size={17}/>{error}</div>}
    </section>

    {ready && <section className="results">
      <div className="section-head"><div><div className="step">02 / YOUR HIGHLIGHTS</div><h2>Moments worth sharing</h2></div><span className="result-count">{clips.length} CLIPS FOUND</span></div>
      <div className="export-settings"><div><strong>Export format</strong><span>Choose your destination layout</span></div><div className="format-toggle"><button className={portrait ? "selected" : ""} onClick={() => setPortrait(true)}>9:16 Vertical</button><button className={!portrait ? "selected" : ""} onClick={() => setPortrait(false)}>16:9 Landscape</button></div></div>
      <div className="clip-list">{clips.map((clip, i) => <article className="clip-card" key={i}>
        <div className="clip-top"><div className="clip-number">0{i+1}</div><div className="clip-info"><h3>{clip.title}</h3><p>{clip.reason}</p></div><div className="score"><strong>{clip.score}</strong><span>FIT SCORE</span></div></div>
        <div className="clip-bottom"><span><Clock3 size={14}/>{fmt(clip.start)} – {fmt(clip.end)} <i>·</i> {fmt(clip.end - clip.start)}</span><div className="clip-actions"><button className="sub-button" onClick={() => downloadSrt(clip, i)}><Captions size={15}/> SRT</button>{file ? <button className="download-button" onClick={() => exportClip(clip, i)} disabled={exporting !== null}>{exporting === i ? <><LoaderCircle className="spin" size={15}/> Exporting</> : <><Download size={15}/> Export clip</>}</button> : <button className="download-button" onClick={() => openAtTimestamp(clip.start)}><Play size={15}/> Open moment</button>}</div></div>
        <div className="caption-preview"><span>AI HOOK CAPTION</span><strong>{clip.caption}</strong></div>
      </article>)}</div>
      {busy && <div className="export-progress"><LoaderCircle className="spin" size={16}/>{busy} · {progress}%</div>}
      <p className="disclaimer">Link mode returns highlight timestamps and lets you jump to each moment in the original video. To download edited MP4 clips, upload the source video file. SRT files contain suggested hook text, not verbatim speech transcription.</p>
    </section>}

    <footer><a className="brand footer-brand" href="#"><span className="brand-icon"><Scissors size={16}/></span> clipforge<span className="brand-ai">AI</span></a><span>MAKE SOMETHING THAT MOVES.</span><span>© 2026 CLIPFORGE AI</span></footer>
  </main>;
}