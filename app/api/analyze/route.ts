import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

type Frame = { time: number; data: string };

export async function POST(req: NextRequest) {
  try {
    const key = process.env.GEMINI_API_KEY;
    if (!key) return NextResponse.json({ error: "GEMINI_API_KEY is not configured in Vercel." }, { status: 503 });

    const body = await req.json();
    const frames = body.frames as Frame[];
    const duration = Number(body.duration);
    if (!Array.isArray(frames) || frames.length < 2 || frames.length > 14 || !Number.isFinite(duration) || duration <= 0) {
      return NextResponse.json({ error: "Please provide a valid video and frame samples." }, { status: 400 });
    }

    const parts: any[] = [{
      text: `You are an expert short-form video editor. Analyze these timestamped frames sampled from a ${duration.toFixed(1)} second video. Find 3 to 5 compelling moments that can stand alone as vertical social clips. Prioritize expressive faces, action, surprising visual changes, demonstrations, emotional moments, and clear story beats. Do not invent spoken dialogue. Return ONLY valid JSON in this exact shape: {"clips":[{"start":0,"end":15,"title":"Short title","reason":"Why this moment works","caption":"A concise on-screen hook, maximum 9 words","score":92}]}. Every start/end must fit the video, each clip must be 8 to 60 seconds where possible, clips must not overlap, and score must be 1-100. The supplied frame labels are timestamps in seconds.`
    }];
    for (const frame of frames) {
      const match = /^data:image\/jpeg;base64,(.+)$/.exec(frame.data || "");
      if (!match) continue;
      parts.push({ text: `Frame at ${frame.time.toFixed(1)} seconds:` });
      parts.push({ inline_data: { mime_type: "image/jpeg", data: match[1] } });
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
      const message = result?.error?.message || "Gemini could not analyze this video.";
      return NextResponse.json({ error: message }, { status: response.status });
    }
    const raw = result?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || "";
    const parsed = JSON.parse(raw.replace(/^```json\s*/i, "").replace(/\s*```$/, ""));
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
    if (!clips.length) return NextResponse.json({ error: "No usable highlights were found. Try a different video." }, { status: 422 });
    return NextResponse.json({ clips });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Unexpected analysis error." }, { status: 500 });
  }
}