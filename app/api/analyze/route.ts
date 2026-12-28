import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

type Frame = { time: number; data: string };

function isAllowedVideoUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const u = new URL(value);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    return host === "youtube.com" || host.endsWith(".youtube.com") ||
      host === "youtu.be" || host === "youtube-nocookie.com" ||
      host.endsWith(".youtube-nocookie.com") ||
      !["localhost", "127.0.0.1", "::1"].includes(host);
  } catch { return false; }
}

export async function POST(req: NextRequest) {
  try {
    const key = process.env.GEMINI_API_KEY;
    if (!key) return NextResponse.json({ error: "GEMINI_API_KEY is not configured in Vercel." }, { status: 503 });
    const body = await req.json();
    const videoUrl = body.videoUrl;
    const frames = body.frames as Frame[] | undefined;
    const isUrl = Boolean(videoUrl);
    let duration = Number(body.duration);

    if (isUrl && !isAllowedVideoUrl(videoUrl)) {
      return NextResponse.json({ error: "Please use a public HTTPS video URL or a public YouTube link." }, { status: 400 });
    }
    if (!isUrl && (!Array.isArray(frames) || frames.length < 2 || frames.length > 14 || !Number.isFinite(duration) || duration <= 0)) {
      return NextResponse.json({ error: "Please provide a valid video and frame samples." }, { status: 400 });
    }

    const prompt = isUrl
      ? `You are an expert short-form video editor. Analyze the video at this public URL: ${videoUrl}. Find 3 to 5 compelling moments for short-form social clips. Use actual video and audio context where available; prioritize hooks, expressive moments, action, surprising changes, demonstrations, emotional moments, and clear story beats. Return ONLY valid JSON: {"duration":123,"clips":[{"start":0,"end":15,"title":"Short title","reason":"Why this moment works","caption":"A concise on-screen hook, maximum 9 words","score":92}]}. Timestamps must be seconds from the beginning, each clip should be 8 to 60 seconds where possible, clips must not overlap, and score must be 1-100. Estimate the full video duration accurately.`
      : `You are an expert short-form video editor. Analyze these timestamped frames sampled from a ${duration.toFixed(1)} second video. Find 3 to 5 compelling moments that can stand alone as vertical social clips. Prioritize expressive faces, action, surprising visual changes, demonstrations, emotional moments, and clear story beats. Do not invent spoken dialogue. Return ONLY valid JSON in this exact shape: {"clips":[{"start":0,"end":15,"title":"Short title","reason":"Why this moment works","caption":"A concise on-screen hook, maximum 9 words","score":92}]}. Every start/end must fit the video, each clip must be 8 to 60 seconds where possible, clips must not overlap, and score must be 1-100. The supplied frame labels are timestamps in seconds.`;

    const parts: any[] = [{ text: prompt }];
    if (isUrl) {
      parts.push({ file_data: { mime_type: "video/mp4", file_uri: videoUrl } });
    } else {
      for (const frame of frames!) {
        const match = /^data:image\/jpeg;base64,(.+)$/.exec(frame.data || "");
        if (!match) continue;
        parts.push({ text: `Frame at ${frame.time.toFixed(1)} seconds:` });
        parts.push({ inline_data: { mime_type: "image/jpeg", data: match[1] } });
      }
    }

    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: { temperature: 0.35, responseMimeType: "application/json" }
      }),
      signal: AbortSignal.timeout(55000)
    });
    const result = await response.json();
    if (!response.ok) {
      const message = result?.error?.message || "Gemini could not analyze this video URL.";
      return NextResponse.json({ error: message }, { status: response.status });
    }
    const raw = result?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || "";
    const parsed = JSON.parse(raw.replace(/^```json\s*/i, "").replace(/\s*```$/, ""));
    if (isUrl) duration = Number(parsed.duration) || 28800;
    const clips = Array.isArray(parsed.clips) ? parsed.clips
      .filter((c: any) => Number.isFinite(c.start) && Number.isFinite(c.end) && c.end > c.start && c.start >= 0 && c.end <= duration + 0.5)
      .slice(0, 5)
      .map((c: any) => ({
        start: Math.max(0, Number(c.start)), end: Math.min(duration, Number(c.end)),
        title: String(c.title || "Highlight").slice(0, 80),
        reason: String(c.reason || "").slice(0, 240),
        caption: String(c.caption || "").slice(0, 90),
        score: Math.max(1, Math.min(100, Number(c.score) || 70))
      })) : [];
    if (!clips.length) return NextResponse.json({ error: "No usable highlights were found. Try another public video link." }, { status: 422 });
    return NextResponse.json({ clips, duration, sourceType: isUrl ? "url" : "upload" });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Unexpected analysis error." }, { status: 500 });
  }
}