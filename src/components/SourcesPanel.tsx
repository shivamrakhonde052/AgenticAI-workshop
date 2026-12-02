"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Database } from "lucide-react";
import type { SourceReport, SourceStatus } from "@/lib/types";

interface SourcesPanelProps {
  sources: SourceReport[];
}

const STATUS_DOT: Record<SourceStatus, string> = {
  ok: "bg-emerald-500",
  thin: "bg-amber-500",
  failed: "bg-rose-500",
  unused: "bg-slate-300 dark:bg-slate-600",
};

const STATUS_LABEL: Record<SourceStatus, string> = {
  ok: "OK",
  thin: "Thin text",
  failed: "Failed",
  unused: "Not used",
};

export function SourcesPanel({ sources }: SourcesPanelProps) {
  const [open, setOpen] = useState(false);

  if (sources.length === 0) return null;

  const okCount = sources.filter((s) => s.status === "ok").length;
  const activeCount = sources.filter((s) => s.status !== "unused").length;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between px-5 py-4 text-left transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
      >
        <div className="flex items-center gap-2.5">
          <Database className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Trusted Sources ({sources.length})
          </span>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {okCount}/{activeCount} readable
          </span>
        </div>
        {open ? (
          <ChevronUp className="h-4 w-4 text-slate-500" />
        ) : (
          <ChevronDown className="h-4 w-4 text-slate-500" />
        )}
      </button>

      {open && (
        <div className="border-t border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="mb-3 flex flex-wrap gap-4 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> OK
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-500" /> Thin (&lt;500 chars)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-rose-500" /> Failed
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-slate-300 dark:bg-slate-600" /> Not used for this search
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {sources.map((src) => (
              <a
                key={src.name}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs transition-colors hover:border-indigo-200 dark:border-slate-800 dark:bg-slate-800/40 dark:hover:border-indigo-800"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[src.status]}`}
                    title={STATUS_LABEL[src.status]}
                  />
                  <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                    {src.name}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2 text-slate-500 dark:text-slate-400">
                  <span className="text-[11px]">{src.category}</span>
                  {src.opportunitiesFound > 0 && (
                    <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                      {src.opportunitiesFound}
                    </span>
                  )}
                </div>
              </a>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
