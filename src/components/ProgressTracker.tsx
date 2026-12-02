"use client";

import { Check, Loader2 } from "lucide-react";
import type { PipelineStepId, UnderstandResult } from "@/lib/types";

export interface PageReadPill {
  url: string;
  label: string;
  status: "reading" | "ok" | "thin" | "failed";
}

interface ProgressTrackerProps {
  currentStep: PipelineStepId | null;
  statusMessage: string;
  understood: UnderstandResult | null;
  readingPages: PageReadPill[];
  isRunning: boolean;
}

const STEPS: Array<{ id: PipelineStepId; label: string }> = [
  { id: "understand", label: "Understanding you" },
  { id: "search", label: "Searching trusted sites" },
  { id: "fetch", label: "Reading pages" },
  { id: "match", label: "Matching" },
  { id: "done", label: "Done" },
];

export function ProgressTracker({
  currentStep,
  statusMessage,
  understood,
  readingPages,
  isRunning,
}: ProgressTrackerProps) {
  if (!currentStep) return null;

  const currentIdx = STEPS.findIndex((s) => s.id === currentStep);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {isRunning ? (
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600 dark:text-indigo-400" />
          ) : (
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
              <Check className="h-3.5 w-3.5" />
            </span>
          )}
          <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
            {statusMessage}
          </span>
        </div>
      </div>

      {/* Step bar */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {STEPS.map((step, idx) => {
          const isCompleted =
            currentStep === "done" ? idx <= currentIdx : idx < currentIdx;
          const isActive = idx === currentIdx && currentStep !== "done";

          return (
            <div
              key={step.id}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                isCompleted
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : isActive
                    ? "border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300"
                    : "border-slate-200 bg-slate-50 text-slate-400 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-500"
              }`}
            >
              <span
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] ${
                  isCompleted
                    ? "bg-emerald-600 text-white"
                    : isActive
                      ? "bg-indigo-600 text-white"
                      : "bg-slate-200 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                }`}
              >
                {isCompleted ? (
                  <Check className="h-2.5 w-2.5" />
                ) : isActive ? (
                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                ) : (
                  idx + 1
                )}
              </span>
              <span className="truncate">{step.label}</span>
            </div>
          );
        })}
      </div>

      {/* Extracted keywords */}
      {understood && understood.keywords.length > 0 && (
        <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
            What AI understood ({understood.level} · {understood.location_preference})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {understood.keywords.map((kw) => (
              <span
                key={kw}
                className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
              >
                {kw}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Page reading pills */}
      {readingPages.length > 0 && (
        <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Pages scanned ({readingPages.length})
          </div>
          <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
            {readingPages.map((p) => {
              const dotClass =
                p.status === "ok"
                  ? "bg-emerald-500"
                  : p.status === "thin"
                    ? "bg-amber-500"
                    : p.status === "failed"
                      ? "bg-rose-500"
                      : "bg-indigo-500 animate-pulse";
              return (
                <span
                  key={p.url}
                  title={p.url}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300"
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
                  <span className="max-w-[160px] truncate">{p.label}</span>
                </span>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
