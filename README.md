# ClipForge AI

AI-assisted video highlight finder and browser-based short clip exporter.

## Features
- Upload a local video (up to 500 MB; browser memory and device limits apply).
- Samples frames locally and asks Gemini to identify visually compelling moments.
- Exports selected time ranges as vertical 9:16 or landscape 16:9 MP4 using FFmpeg WebAssembly in the browser.
- Downloads suggested hook captions as SRT files.

## Setup
1. Install dependencies: `npm install`
2. Add `GEMINI_API_KEY` to Vercel Project Settings → Environment Variables.
3. Deploy with Vercel.

The Gemini key is only used by the server route and is never sent to the browser.

## Current MVP limitations
- AI analyzes sampled visual frames, not the full audio track.
- Suggested captions are hook text, not speech-to-text transcription.
- Video export runs on the visitor's device; long/high-resolution videos may exceed browser memory or CPU limits.
- The first export downloads FFmpeg WebAssembly assets from unpkg.

## Local development
`npm run dev`
