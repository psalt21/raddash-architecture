import { describe, expect, it } from "vitest";
import { buildCaptionsVtt, escapeCueText, excerptNarration, formatVttTimestamp, normalizeCaptionsVtt } from "./captions.js";
import { hasCaptions, proveItPresence, safeVerificationLinks, stripCaptionText, videoPresence, type Attachment } from "./artifacts.js";

const vtt = buildCaptionsVtt([
  { start: 0, end: 4.5, text: "Open the CSV export on the Acme Web dashboard." },
  { start: 4.5, end: 9, text: "Totals now include   refunds <and> credits." },
  { start: 9, end: 9, text: "zero length is skipped" },
  { start: 60, end: 66, text: "Download completes in under a second." },
]);

describe("captions", () => {
  it("builds valid, escaped WebVTT", () => {
    expect(vtt.startsWith("WEBVTT\n\n1\n00:00:00.000 --> 00:00:04.500\n")).toBe(true);
    expect(vtt).toContain("refunds &lt;and&gt; credits.");
    expect(normalizeCaptionsVtt(vtt)).toMatchObject({ ok: true, cueCount: 3 });
  });

  it("normalizes BOM and CRLF uploads", () => {
    expect(normalizeCaptionsVtt("\uFEFFWEBVTT\r\n\r\n00:01.000 --> 00:02.000\r\nHi\r\n")).toEqual({
      ok: true, vtt: "WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n", cueCount: 1,
    });
  });

  it("rejects malformed documents with a precise reason", () => {
    expect(normalizeCaptionsVtt("hello")).toEqual({ ok: false, error: "Captions must start with WEBVTT." });
    expect(normalizeCaptionsVtt("WEBVTT\n\n00:05.000 --> 00:01.000\nx")).toMatchObject({ ok: false, error: expect.stringContaining("ends before it starts") });
    expect(normalizeCaptionsVtt("WEBVTT\n\n00:99.000 --> 01:00.000\nx")).toMatchObject({ ok: false, error: expect.stringContaining("Invalid cue timing") });
    expect(normalizeCaptionsVtt("WEBVTT")).toEqual({ ok: false, error: "Captions have no cues." });
    expect(normalizeCaptionsVtt(42)).toMatchObject({ ok: false });
  });

  it("formats and escapes", () => {
    expect(formatVttTimestamp(3725.5)).toBe("01:02:05.500");
    expect(escapeCueText("a & <b>")).toBe("a &amp; &lt;b&gt;");
  });

  it("excerpts the narration around a paused moment, falling back to the nearest cues", () => {
    expect(excerptNarration(vtt, 5)).toBe(
      "00:00:00.000 Open the CSV export on the Acme Web dashboard.\n00:00:04.500 Totals now include refunds &lt;and&gt; credits."
    );
    expect(excerptNarration(vtt, 120)).toContain("Download completes");
    expect(excerptNarration(vtt, 5, 30)).toHaveLength(30);
    expect(excerptNarration("WEBVTT", 5)).toBeNull();
  });
});

describe("artifacts", () => {
  const video = (extra: Partial<Attachment>): Attachment => ({ mimeType: "video/mp4", ...extra });

  it("only counts real videos with the stage flag", () => {
    expect(videoPresence([{ mimeType: "image/png", isLocalTestProveIt: true }])).toEqual({ LOCAL_TEST: false, DEV_TEST: false });
    expect(videoPresence([video({ isLocalTestProveIt: true })])).toEqual({ LOCAL_TEST: true, DEV_TEST: false });
  });

  it("checklist-mode products need a fully passed checklist; videos do not substitute", () => {
    const presence = proveItPresence({
      mode: "CHECKLIST",
      attachments: [video({ isLocalTestProveIt: true })],
      checklists: [
        { stage: "LOCAL_TEST", items: [{ outcome: "PASS" }, { outcome: "PASS" }] },
        { stage: "DEV_TEST", items: [{ outcome: "PASS" }, { outcome: null }] },
      ],
    });
    expect(presence).toEqual({ hasLocalTestProveIt: true, hasDevTestProveIt: false });
    expect(proveItPresence({ mode: "CHECKLIST", attachments: [video({ isLocalTestProveIt: true })], checklists: [] }).hasLocalTestProveIt).toBe(false);
  });

  it("strips cue text from list payloads but keeps the captions marker", () => {
    const full = video({ captions: { language: "en", vtt } });
    const stripped = stripCaptionText(full);
    expect(stripped.captions).toEqual({ language: "en", hasVtt: true });
    expect(hasCaptions(stripped)).toBe(true);
    expect(hasCaptions(video({}))).toBe(false);
  });

  it("keeps only http(s) verification links", () => {
    expect(safeVerificationLinks(["https://app.example.test/board", "javascript:alert(1)", "not a url", "https://app.example.test/board"]))
      .toEqual(["https://app.example.test/board"]);
  });
});
