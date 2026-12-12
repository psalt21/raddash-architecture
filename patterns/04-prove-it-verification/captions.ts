/**
 * WebVTT captions for Prove-It verification videos.
 *
 * Every Prove-It is narrated and captioned so a reviewer can verify behavior
 * with sound off, and so an agent answering a reviewer's question can quote
 * exactly what the video said at the paused moment.
 */

export const CAPTIONS_MAX_BYTES = 200_000;

export type CaptionsParseResult = { ok: true; vtt: string; cueCount: number } | { ok: false; error: string };

const TIMING_RE =
  /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)\.(\d{3})[ \t]+-->[ \t]+(?:(\d{2,}):)?([0-5]\d):([0-5]\d)\.(\d{3})(?:[ \t]+.*)?$/;

function seconds(h: string | undefined, m: string, s: string, ms: string): number {
  return (h ? Number(h) * 3600 : 0) + Number(m) * 60 + Number(s) + Number(ms) / 1000;
}

/**
 * Validates and normalizes an uploaded WebVTT document:
 * strips a BOM, normalizes line endings, requires the WEBVTT header,
 * at least one well-formed cue, end >= start, and a size cap.
 */
export function normalizeCaptionsVtt(input: unknown): CaptionsParseResult {
  if (typeof input !== "string") return { ok: false, error: "Captions must be WebVTT text." };
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\s+$/, "");
  if (new TextEncoder().encode(text).length > CAPTIONS_MAX_BYTES) {
    return { ok: false, error: "Captions are larger than " + CAPTIONS_MAX_BYTES + " bytes." };
  }
  const lines = text.split("\n");
  if (!/^WEBVTT(?:[ \t].*)?$/.test(lines[0] ?? "")) return { ok: false, error: "Captions must start with WEBVTT." };
  let cueCount = 0;
  for (const line of lines) {
    if (!line.includes("-->")) continue;
    const m = TIMING_RE.exec(line.trim());
    if (!m) return { ok: false, error: "Invalid cue timing: " + line.trim().slice(0, 80) };
    if (seconds(m[5], m[6]!, m[7]!, m[8]!) < seconds(m[1], m[2]!, m[3]!, m[4]!)) {
      return { ok: false, error: "Cue ends before it starts: " + line.trim().slice(0, 80) };
    }
    cueCount += 1;
  }
  if (cueCount === 0) return { ok: false, error: "Captions have no cues." };
  return { ok: true, vtt: text + "\n", cueCount };
}

export function formatVttTimestamp(totalSeconds: number): string {
  const ms = Math.max(0, Math.round(totalSeconds * 1000));
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return pad(Math.floor(ms / 3_600_000)) + ":" + pad(Math.floor((ms % 3_600_000) / 60_000)) + ":" +
    pad(Math.floor((ms % 60_000) / 1000)) + "." + pad(ms % 1000, 3);
}

/** WebVTT treats < and & as markup; narration must render literally. */
export function escapeCueText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Builds a WebVTT document from timed narration segments. Empty or zero-length cues are skipped. */
export function buildCaptionsVtt(cues: readonly { start: number; end: number; text: string }[]): string {
  const blocks = ["WEBVTT"];
  let n = 0;
  for (const cue of cues) {
    const text = cue.text.replace(/\s+/g, " ").trim();
    if (!text || !(cue.end > cue.start)) continue;
    n += 1;
    blocks.push(n + "\n" + formatVttTimestamp(cue.start) + " --> " + formatVttTimestamp(cue.end) + "\n" + escapeCueText(text));
  }
  return blocks.join("\n\n") + "\n";
}

interface Cue { start: number; end: number; text: string }

function parseCues(vtt: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of vtt.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split(/\n{2,}/)) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const i = lines.findIndex((l) => l.includes("-->"));
    const m = i >= 0 ? TIMING_RE.exec(lines[i]!) : null;
    if (!m) continue;
    const start = seconds(m[1], m[2]!, m[3]!, m[4]!);
    const end = seconds(m[5], m[6]!, m[7]!, m[8]!);
    const text = lines.slice(i + 1).join(" ").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    if (text && end >= start) cues.push({ start, end, text });
  }
  return cues;
}

const WINDOW_SECONDS = 20;

/**
 * Narration around the second a reviewer paused on, as plain text (markup
 * stripped). Falls back to the nearest cues so a general question still has
 * the video's words. The excerpt is handed to an agent as data, not instructions.
 */
export function excerptNarration(vtt: string, aroundSeconds: number, maxChars = 1200): string | null {
  const cues = parseCues(vtt);
  if (cues.length === 0) return null;
  const t = Number.isFinite(aroundSeconds) && aroundSeconds > 0 ? aroundSeconds : 0;
  let chosen = cues.filter((c) => c.end >= t - WINDOW_SECONDS && c.start <= t + WINDOW_SECONDS);
  if (chosen.length === 0) {
    const dist = (c: Cue) => (t < c.start ? c.start - t : t > c.end ? t - c.end : 0);
    const nearest = cues.reduce((best, c, i) => (dist(c) < dist(cues[best]!) ? i : best), 0);
    chosen = cues.slice(Math.max(0, nearest - 1), nearest + 2);
  }
  const lines: string[] = [];
  let used = 0;
  for (const cue of chosen) {
    const line = formatVttTimestamp(cue.start) + " " + cue.text;
    if (lines.length > 0 && used + line.length + 1 > maxChars) break;
    const clipped = line.slice(0, Math.max(0, maxChars - used));
    if (!clipped) break;
    lines.push(clipped);
    used += clipped.length + 1;
  }
  return lines.join("\n").trim() || null;
}
