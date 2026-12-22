/**
 * Turns an attempt's raw event log into something a tutor can act on: how often
 * the candidate left the exam, for how long, how long they sat idle, what they
 * pasted, and a timeline to show the candidate as evidence.
 *
 * Durations come from server timestamps, not from anything the browser claims,
 * so a candidate cannot shorten their own time away.
 *
 * Pure and dependency-free so the monitor, the results page and the scripts can
 * all share it.
 */

export type ActivityEventInput = {
  id: string;
  type: string;
  severity: string;
  metadata: unknown;
  createdAt: Date | string;
};

export type ActivityEntry = {
  id: string;
  at: string;
  kind:
    | "start"
    | "submit"
    | "away"
    | "idle"
    | "paste"
    | "network"
    | "connection"
    | "device"
    | "tutor"
    | "other";
  label: string;
  /** Length of an away or idle spell. */
  durationMs: number | null;
  /** True when the spell had not ended by the end of the attempt. */
  open: boolean;
  /** For a paste: the question it went into (1-based), when known. */
  questionNumber: number | null;
  concern: "none" | "low" | "high";
};

export type ActivitySummary = {
  tabSwitches: number;
  timeAwayMs: number;
  longestAwayMs: number;
  awayNow: boolean;
  idleSpells: number;
  idleMs: number;
  longestIdleMs: number;
  pastes: number;
  pastedChars: number;
  networkChanges: number;
  secondDevice: number;
  disconnections: number;
  /** A sorting hint for the tutor, never a verdict. */
  level: "clean" | "some" | "high";
};

/** A quiet spell is only counted from this long; the client waits this long too. */
export const IDLE_AFTER_MS = 60_000;

function meta(event: ActivityEventInput): Record<string, unknown> {
  return event.metadata && typeof event.metadata === "object"
    ? (event.metadata as Record<string, unknown>)
    : {};
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return s > 0 ? `${m}m ${s}s` : `${m}m`;
  return `${s}s`;
}

export function buildActivity(
  rawEvents: ActivityEventInput[],
  options: {
    /** When the attempt ended, or now for a live one. */
    endedAt: Date;
    live: boolean;
    /** questionId -> 1-based position on the candidate's paper. */
    questionNumbers?: Map<string, number>;
  },
): { summary: ActivitySummary; timeline: ActivityEntry[] } {
  const events = [...rawEvents].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
  const end = options.endedAt.getTime();

  const timeline: ActivityEntry[] = [];
  const summary: ActivitySummary = {
    tabSwitches: 0,
    timeAwayMs: 0,
    longestAwayMs: 0,
    awayNow: false,
    idleSpells: 0,
    idleMs: 0,
    longestIdleMs: 0,
    pastes: 0,
    pastedChars: 0,
    networkChanges: 0,
    secondDevice: 0,
    disconnections: 0,
    level: "clean",
  };

  let away: ActivityEntry | null = null;
  let awayFrom = 0;
  let idle: ActivityEntry | null = null;
  let idleFrom = 0;

  const closeAway = (at: number) => {
    if (!away) return;
    const ms = Math.max(0, at - awayFrom);
    away.durationMs = ms;
    away.label = `Left the exam page for ${formatDuration(ms)}`;
    away.concern = ms >= 60_000 ? "high" : ms >= 15_000 ? "low" : "none";
    summary.timeAwayMs += ms;
    summary.longestAwayMs = Math.max(summary.longestAwayMs, ms);
    away = null;
  };

  const closeIdle = (at: number) => {
    if (!idle) return;
    const ms = Math.max(0, at - idleFrom);
    idle.durationMs = ms;
    idle.label = `No activity on the exam page for ${formatDuration(ms)}`;
    idle.concern = ms >= 5 * 60_000 ? "high" : ms >= 2 * 60_000 ? "low" : "none";
    summary.idleMs += ms;
    summary.longestIdleMs = Math.max(summary.longestIdleMs, ms);
    idle = null;
  };

  for (const event of events) {
    const at = new Date(event.createdAt).getTime();
    const m = meta(event);
    const base = {
      id: event.id,
      at: new Date(at).toISOString(),
      durationMs: null,
      open: false,
      questionNumber: null,
      concern: "none" as const,
    };

    switch (event.type) {
      case "FOCUS_LOST": {
        if (away) break; // a duplicate while already away
        closeIdle(at); // leaving the page ends a quiet spell; the rest is time away
        summary.tabSwitches += 1;
        awayFrom = at;
        away = { ...base, kind: "away", label: "Left the exam page" };
        timeline.push(away);
        break;
      }
      case "FOCUS_REGAINED":
        closeAway(at);
        break;
      case "IDLE_STARTED": {
        if (idle || away) break;
        // The browser reports this once the page has been quiet for a minute, so
        // the spell began that long before. Capped so a bad value cannot inflate it.
        const quiet = Math.min(num(m.inactiveForMs) ?? IDLE_AFTER_MS, 10 * 60_000);
        idleFrom = at - quiet;
        summary.idleSpells += 1;
        idle = { ...base, at: new Date(idleFrom).toISOString(), kind: "idle", label: "No activity" };
        timeline.push(idle);
        break;
      }
      case "IDLE_ENDED":
        closeIdle(at);
        break;
      case "PASTE": {
        summary.pastes += 1;
        const chars = num(m.chars);
        if (chars) summary.pastedChars += chars;
        const questionId = typeof m.questionId === "string" ? m.questionId : null;
        const questionNumber = questionId
          ? (options.questionNumbers?.get(questionId) ?? null)
          : null;
        timeline.push({
          ...base,
          kind: "paste",
          questionNumber,
          label: `Pasted ${chars ? `${chars} character${chars === 1 ? "" : "s"}` : "text"}${
            questionNumber ? ` into question ${questionNumber}` : ""
          }`,
          concern: chars && chars >= 40 ? "high" : "low",
        });
        break;
      }
      case "IP_CHANGED":
        summary.networkChanges += 1;
        timeline.push({ ...base, kind: "network", label: "Network address changed", concern: "high" });
        break;
      case "SECOND_DEVICE_BLOCKED":
        summary.secondDevice += 1;
        timeline.push({
          ...base,
          kind: "device",
          label: "Tried to open the exam on a second device (blocked)",
          concern: "high",
        });
        break;
      case "DISCONNECTED":
        summary.disconnections += 1;
        timeline.push({ ...base, kind: "connection", label: "Lost connection" });
        break;
      case "RECONNECTED":
        timeline.push({ ...base, kind: "connection", label: "Reconnected" });
        break;
      case "FULLSCREEN_EXIT":
        timeline.push({ ...base, kind: "other", label: "Left fullscreen", concern: "low" });
        break;
      case "TIME_ANOMALY":
        timeline.push({ ...base, kind: "other", label: "Device clock anomaly", concern: "low" });
        break;
      case "ATTEMPT_STARTED":
        timeline.push({ ...base, kind: "start", label: "Started the exam" });
        break;
      case "ATTEMPT_SUBMITTED":
        closeAway(at);
        closeIdle(at);
        timeline.push({ ...base, kind: "submit", label: "Submitted" });
        break;
      case "FORCE_SUBMITTED":
        closeAway(at);
        closeIdle(at);
        timeline.push({ ...base, kind: "tutor", label: "Submitted by the tutor" });
        break;
      case "EXTRA_TIME_GRANTED": {
        const minutes = num(m.minutes);
        timeline.push({
          ...base,
          kind: "tutor",
          label: minutes ? `Given ${minutes} extra minutes` : "Given extra time",
        });
        break;
      }
      default:
        timeline.push({ ...base, kind: "other", label: event.type.toLowerCase().replace(/_/g, " ") });
    }
  }

  // Spells still open at the end: count them up to the end of the attempt.
  if (away) {
    const entry: ActivityEntry = away;
    closeAway(end);
    entry.open = true;
    if (options.live) {
      summary.awayNow = true;
      entry.label = `Away from the exam page for ${formatDuration(entry.durationMs ?? 0)} so far`;
    } else {
      entry.label += " and did not come back before the exam ended";
    }
  }
  if (idle) {
    const entry: ActivityEntry = idle;
    closeIdle(end);
    entry.open = true;
    if (options.live) entry.label += " so far";
  }

  const high =
    summary.tabSwitches >= 5 ||
    summary.timeAwayMs >= 3 * 60_000 ||
    summary.pastedChars >= 200 ||
    summary.networkChanges > 0 ||
    summary.secondDevice > 0;
  const some =
    summary.tabSwitches > 0 ||
    summary.pastes > 0 ||
    summary.longestIdleMs >= 2 * 60_000;
  summary.level = high ? "high" : some ? "some" : "clean";

  return { summary, timeline };
}

/** One line for a list row, e.g. "4 tab switches · 6m 20s away · 2 pastes". */
export function summaryLine(s: ActivitySummary): string {
  const parts: string[] = [];
  if (s.tabSwitches > 0) {
    parts.push(`${s.tabSwitches} tab switch${s.tabSwitches === 1 ? "" : "es"}`);
    parts.push(`${formatDuration(s.timeAwayMs)} away`);
  }
  if (s.idleMs >= IDLE_AFTER_MS) parts.push(`${formatDuration(s.idleMs)} idle`);
  if (s.pastes > 0) parts.push(`${s.pastes} paste${s.pastes === 1 ? "" : "s"}`);
  if (s.networkChanges > 0) {
    parts.push(`${s.networkChanges} network change${s.networkChanges === 1 ? "" : "s"}`);
  }
  if (s.secondDevice > 0) parts.push("second device");
  return parts.length > 0 ? parts.join(" · ") : "No activity flagged";
}
