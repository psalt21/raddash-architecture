/**
 * Which verification artifacts a ticket actually has.
 *
 * A Prove-It only counts when the attachment is really a video AND carries the
 * stage flag. A screenshot flagged as a Prove-It does not open a gate.
 * Checklist-mode products (e.g. hardware or ops work with no UI to record)
 * meet the same gates with a completed checklist instead; the other artifact
 * type never substitutes.
 */

export type ProveItMode = "VIDEO" | "CHECKLIST";
export type ProveItStage = "LOCAL_TEST" | "DEV_TEST";

export interface Attachment {
  mimeType: string | null;
  isLocalTestProveIt?: boolean;
  isDevTestProveIt?: boolean;
  /** Captions stored beside the video; list payloads keep only a marker. */
  captions?: { language: "en" | "es"; vtt?: string; hasVtt?: boolean } | null;
  verificationLinks?: readonly string[];
}

export interface Checklist {
  stage: ProveItStage;
  items: readonly { outcome: "PASS" | "FAIL" | null }[];
}

export function isVideoMime(mimeType: string | null | undefined): boolean {
  return typeof mimeType === "string" && mimeType.toLowerCase().startsWith("video/");
}

export function videoPresence(rows: readonly Attachment[]): Record<ProveItStage, boolean> {
  let local = false;
  let dev = false;
  for (const row of rows) {
    if (!isVideoMime(row.mimeType)) continue;
    if (row.isLocalTestProveIt) local = true;
    if (row.isDevTestProveIt) dev = true;
  }
  return { LOCAL_TEST: local, DEV_TEST: dev };
}

/** A checklist counts only when every item has been run and passed. */
export function checklistComplete(c: Checklist): boolean {
  return c.items.length > 0 && c.items.every((i) => i.outcome === "PASS");
}

export function proveItPresence(args: {
  mode: ProveItMode;
  attachments: readonly Attachment[];
  checklists: readonly Checklist[];
}): { hasLocalTestProveIt: boolean; hasDevTestProveIt: boolean } {
  if (args.mode === "CHECKLIST") {
    const done = (stage: ProveItStage) => args.checklists.some((c) => c.stage === stage && checklistComplete(c));
    return { hasLocalTestProveIt: done("LOCAL_TEST"), hasDevTestProveIt: done("DEV_TEST") };
  }
  const v = videoPresence(args.attachments);
  return { hasLocalTestProveIt: v.LOCAL_TEST, hasDevTestProveIt: v.DEV_TEST };
}

/** Drop cue text from list payloads (it can be large); keep a marker so the UI knows captions exist. */
export function stripCaptionText(a: Attachment): Attachment {
  if (!a.captions?.vtt) return a;
  return { ...a, captions: { language: a.captions.language, hasVtt: true } };
}

export function hasCaptions(a: Attachment): boolean {
  return Boolean(a.captions?.vtt?.trim()) || a.captions?.hasVtt === true;
}

/** Verification links shown under a video must be http(s); anything else is dropped. */
export function safeVerificationLinks(links: readonly string[] = []): string[] {
  const out: string[] = [];
  for (const raw of links) {
    try {
      const url = new URL(raw);
      if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !out.includes(url.toString())) {
        out.push(url.toString());
      }
    } catch {
      /* not a URL */
    }
  }
  return out.slice(0, 10);
}
