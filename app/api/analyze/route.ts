import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

type Frame = { time: number; data: string };

export async function POST(req: NextRequest) {
  try {
    const key = process.env.GEMINI_API_KEY;
    if (!key) {
      return NextResponse.json({ error: "GEMINI_API_KEY is not configured in Vercel." }, { status: 503 });
    }

    const body = await req.json();
    const duration = Number(body.duration);
    const frames = body.frames as Frame[] | undefined;

    if (!Number.isFinite(duration) || duration <= 0 || duration > 60 * 60 * 8) {
      return NextResponse.json({ error: "Video duration must be between 1 second and 8 hours." }, { status: 400 });
    }
    if (!Array.isArray(frames) || frames.length < 2 || frames.length > 14) {
      return NextResponse.json({ error: "Send between 2 and 14 sampled video frames." }, { status: 400 });
    }

    const parts: Array<Record<string, unknown>> = [{
      text: `You are an expert short-form video editor. Analyze the timestamped visual frames sampled from a ${duration.toFixed(1)} second video. Find 3 to 5 compelling moments that can stand alone as social clips. Prioritize expressive faces, action, surprising visual changes, demonstrations, emotional moments, and clear story beats. You only have sampled frames, so do not claim to hear dialogue or infer events that are not visible. Return ONLY valid JSON in this exact shape: {"clips":[{"start":0,"end":15,"title":"Short title","reason":"Why this moment works","caption":"A concise on-screen hook, maximum 9 words","score":92}]}. Every start/end must fit the video, each clip should be 8 to 60 seconds where possible, clips must not overlap, and score must be 1-100. Use the supplied frame timestamps to estimate the strongest sections.`
    }];

    for (const frame of frames) {
      if (!frame || !Number.isFinite(frame.time) || frame.time < 0 || frame.time > duration ||
          typeof frame.data !== "string" || frame.data.length > 1_500_000) {
        return NextResponse.json({ error: "One of the sampled frames is invalid or too large." }, { status: 400 });
      }
      const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(frame.data);
      if (!match) {
        return NextResponse.json({ error: "Frames must be JPEG image samples." }, { status: 400 });
      }
      parts.push({ text: `Frame at ${frame.time.toFixed(1)} seconds:` });
      parts.push({ inline_data: { mime_type: "image/jpeg", data: match[1] } });
    }

    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: { responseMimeType: "application/json" }
      }),
      signal: AbortSignal.timeout(55000)
    });

    const result = await response.json();
    if (!response.ok) {
      const message = result?.error?.message || "Gemini could not analyze these video frames.";
      return NextResponse.json({ error: message }, { status: response.status });
    }

    const raw = result?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("") || "";
    let parsed: { clips?: Array<Record<string, unknown>> };
    try {
      parsed = JSON.parse(raw.replace(/^```json\s*/i, "").replace(/\s*```$/, ""));
    } catch {
      return NextResponse.json({ error: "AI returned an unreadable response. Please try again." }, { status: 502 });
    }

    const clips = Array.isArray(parsed.clips) ? parsed.clips
      .filter((c) => Number.isFinite(c.start) && Number.isFinite(c.end) &&
        Number(c.end) > Number(c.start) && Number(c.start) >= 0 && Number(c.end) <= duration + 0.5)
      .slice(0, 5)
      .map((c) => ({
        start: Math.max(0, Number(c.start)),
        end: Math.min(duration, Number(c.end)),
        title: String(c.title || "Highlight").slice(0, 80),
        reason: String(c.reason || "").slice(0, 240),
        caption: String(c.caption || "").slice(0, 90),
        score: Math.max(1, Math.min(100, Number(c.score) || 70))
      })) : [];

    if (!clips.length) {
      return NextResponse.json({ error: "No usable highlights were found. Try a different video." }, { status: 422 });
    }

    return NextResponse.json({ clips, duration, sourceType: "browser-video" });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unexpected analysis error." }, { status: 500 });
  }
}
