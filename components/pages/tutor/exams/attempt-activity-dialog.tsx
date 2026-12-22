"use client";

import { getAttemptActivity, type AttemptActivity } from "@/data/exam-monitor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  formatDuration,
  summaryLine,
  type ActivityEntry,
  type ActivitySummary,
} from "@/lib/exam/activity";
import { timezoneLabel } from "@/lib/exam/timezone";
import { cn } from "@/lib/utils";
import { Activity, Copy, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

function formatTime(iso: string | Date, timezone: string, withDate = false): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      ...(withDate ? { dateStyle: "medium" as const } : {}),
      timeStyle: "medium",
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

/** The clickable one-line summary used in the monitor and results lists. */
export function ActivityBadge({
  summary,
  onClick,
}: {
  summary: ActivitySummary;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="See how this attempt was sat. For your review, not a verdict.">
      <Badge
        variant={
          summary.level === "high"
            ? "destructive"
            : summary.level === "some"
              ? "secondary"
              : "outline"
        }
        className="cursor-pointer gap-1 hover:opacity-80">
        <Activity className="size-3" />
        {summary.awayNow ? "Away now · " : ""}
        {summaryLine(summary)}
      </Badge>
    </button>
  );
}

function reportText(a: AttemptActivity): string {
  const s = a.summary;
  const tz = a.timezone;
  const lines = [
    `Exam activity report: ${a.examTitle}`,
    `Candidate: ${a.candidateName} (${a.candidateEmail})`,
    `Attempt ${a.attemptNumber}. Started ${formatTime(a.startedAt, tz, true)}${
      a.submittedAt ? `, submitted ${formatTime(a.submittedAt, tz, true)}` : ""
    } (${timezoneLabel(tz)})`,
    "",
    `Left the exam page: ${s.tabSwitches} time${s.tabSwitches === 1 ? "" : "s"}, ${formatDuration(
      s.timeAwayMs,
    )} in total (longest ${formatDuration(s.longestAwayMs)})`,
    `No activity on the page: ${s.idleSpells} time${s.idleSpells === 1 ? "" : "s"}, ${formatDuration(
      s.idleMs,
    )} in total (longest ${formatDuration(s.longestIdleMs)})`,
    `Pasted text: ${s.pastes} time${s.pastes === 1 ? "" : "s"}${
      s.pastedChars ? `, ${s.pastedChars} characters` : ""
    }`,
  ];
  if (s.networkChanges) lines.push(`Network address changed: ${s.networkChanges} times`);
  if (s.secondDevice) lines.push(`Second device blocked: ${s.secondDevice} times`);
  lines.push("", "Timeline:");
  for (const e of a.timeline) lines.push(`${formatTime(e.at, tz)}  ${e.label}`);
  return lines.join("\n");
}

function Stat({
  label,
  value,
  detail,
  alert,
}: {
  label: string;
  value: string;
  detail?: string;
  alert?: boolean;
}) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-[11px] uppercase tracking-wide text-gray-400">{label}</p>
      <p className={cn("text-lg font-semibold tabular-nums", alert && "text-destructive")}>
        {value}
      </p>
      {detail && <p className="text-xs text-gray-400">{detail}</p>}
    </div>
  );
}

const DOT: Record<ActivityEntry["concern"], string> = {
  none: "bg-gray-500",
  low: "bg-amber-500",
  high: "bg-destructive",
};

/**
 * The activity report for one attempt. Opens for live and finished attempts
 * alike: the record does not disappear when the candidate submits.
 */
export function AttemptActivityDialog({
  attemptId,
  onClose,
}: {
  attemptId: string | null;
  onClose: () => void;
}) {
  const [data, setData] = useState<AttemptActivity | null>(null);
  const [failed, setFailed] = useState(false);
  const [onlyConcerns, setOnlyConcerns] = useState(false);

  useEffect(() => {
    if (!attemptId) return;
    let cancelled = false;
    setData(null);
    setFailed(false);
    getAttemptActivity(attemptId)
      .then((result) => {
        if (cancelled) return;
        if (result) setData(result);
        else setFailed(true);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [attemptId]);

  const copy = async () => {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(reportText(data));
      toast.success("Report copied. Paste it into a message to the student.");
    } catch {
      toast.error("Could not copy. Select the timeline and copy it instead.");
    }
  };

  const s = data?.summary;
  const timeline = data
    ? onlyConcerns
      ? data.timeline.filter((e) => e.concern !== "none")
      : data.timeline
    : [];

  return (
    <Dialog open={!!attemptId} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            Activity{data ? ` for ${data.candidateName}` : ""}
          </DialogTitle>
          {data && (
            <DialogDescription>
              Attempt {data.attemptNumber} · started {formatTime(data.startedAt, data.timezone, true)}
              {data.submittedAt
                ? ` · submitted ${formatTime(data.submittedAt, data.timezone)}`
                : data.live
                  ? " · still sitting"
                  : ""}{" "}
              · times in {timezoneLabel(data.timezone)}
            </DialogDescription>
          )}
        </DialogHeader>

        {failed ? (
          <p className="py-6 text-center text-sm text-gray-400">
            This report could not be loaded.
          </p>
        ) : !data || !s ? (
          <p className="py-6 text-center text-sm text-gray-400">
            <Loader2 className="mr-2 inline size-4 animate-spin" />
            Loading…
          </p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat
                label="Left the page"
                value={`${s.tabSwitches}×`}
                detail={s.tabSwitches ? `longest ${formatDuration(s.longestAwayMs)}` : undefined}
                alert={s.tabSwitches >= 5}
              />
              <Stat
                label="Time away"
                value={formatDuration(s.timeAwayMs)}
                detail={s.awayNow ? "away right now" : undefined}
                alert={s.timeAwayMs >= 3 * 60_000 || s.awayNow}
              />
              <Stat
                label="Idle"
                value={formatDuration(s.idleMs)}
                detail={s.idleSpells ? `longest ${formatDuration(s.longestIdleMs)}` : undefined}
              />
              <Stat
                label="Pasted"
                value={`${s.pastes}×`}
                detail={s.pastedChars ? `${s.pastedChars} characters` : undefined}
                alert={s.pastedChars >= 200}
              />
            </div>

            {(s.networkChanges > 0 || s.secondDevice > 0) && (
              <p className="rounded-lg border border-destructive/40 bg-destructive/5 p-2 text-sm text-destructive">
                {s.networkChanges > 0 &&
                  `The network address changed ${s.networkChanges} time${s.networkChanges === 1 ? "" : "s"}. `}
                {s.secondDevice > 0 && "Someone tried to open this attempt on a second device."}
              </p>
            )}

            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium">Timeline</p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setOnlyConcerns(!onlyConcerns)}>
                  {onlyConcerns ? "Show everything" : "Only what needs a look"}
                </Button>
                <Button size="sm" variant="outline" onClick={copy}>
                  <Copy className="mr-1.5 size-3.5" />
                  Copy report
                </Button>
              </div>
            </div>

            {timeline.length === 0 ? (
              <p className="py-4 text-center text-sm text-gray-400">
                {onlyConcerns ? "Nothing that needs a look." : "Nothing recorded for this attempt."}
              </p>
            ) : (
              <ol className="space-y-1">
                {timeline.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-start gap-3 rounded border p-2 text-sm">
                    <span className="w-20 shrink-0 pt-0.5 text-xs tabular-nums text-gray-400">
                      {formatTime(entry.at, data.timezone)}
                    </span>
                    <span
                      className={cn("mt-1.5 size-2 shrink-0 rounded-full", DOT[entry.concern])}
                    />
                    <span
                      className={cn(
                        "min-w-0 flex-1",
                        entry.concern === "high" && "text-destructive",
                        entry.concern === "low" && "text-amber-500",
                      )}>
                      {entry.label}
                    </span>
                  </li>
                ))}
              </ol>
            )}

            <p className="text-xs text-gray-400">
              A record of what happened, worked out from server times. Leaving the page
              or going quiet can have innocent explanations, so it is for you to judge.
              Idle time and paste sizes are only recorded for attempts sat since they
              were added, so older attempts show tab switches and time away only.
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
