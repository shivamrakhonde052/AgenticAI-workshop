"use client";

import {
  Award,
  Calendar,
  ExternalLink,
  MapPin,
  ShieldCheck,
} from "lucide-react";
import type { Opportunity, OpportunityType } from "@/lib/types";

interface OpportunityCardProps {
  opportunity: Opportunity;
  daysUntilDeadline: number | null;
}

const TYPE_BADGE_COLORS: Record<OpportunityType, string> = {
  Internship:
    "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/60",
  Hackathon:
    "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800/60",
  Competition:
    "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800/60",
  Scholarship:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60",
  Fellowship:
    "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800/60",
  "Open Source":
    "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/60",
};

function getFitRingColor(score: number): string {
  if (score >= 8) {
    return "border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300";
  }
  if (score >= 5) {
    return "border-amber-500 bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300";
  }
  return "border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400";
}

export function OpportunityCard({
  opportunity,
  daysUntilDeadline,
}: OpportunityCardProps) {
  const isClosingSoon =
    daysUntilDeadline !== null && daysUntilDeadline >= 0 && daysUntilDeadline <= 7;
  const isNoDeadline = !opportunity.deadline_iso;

  return (
    <article className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-slate-900">
      <div>
        {/* Top row: Type badge + Fit Score */}
        <div className="mb-3 flex items-start justify-between gap-3">
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
              TYPE_BADGE_COLORS[opportunity.type]
            }`}
          >
            {opportunity.type}
          </span>

          <div
            title={`Fit score: ${opportunity.fit_score}/10`}
            className={`flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-full border-2 text-xs font-bold ${getFitRingColor(
              opportunity.fit_score
            )}`}
          >
            <span className="leading-none">{opportunity.fit_score}</span>
            <span className="text-[9px] font-normal opacity-75">/10</span>
          </div>
        </div>

        {/* Title & Organization */}
        <h3 className="text-base font-semibold leading-snug text-slate-900 dark:text-slate-100">
          {opportunity.title}
        </h3>
        <p className="mt-0.5 text-sm font-medium text-slate-600 dark:text-slate-400">
          {opportunity.organization}
        </p>

        {/* Meta details */}
        <div className="mt-3 space-y-1.5 text-xs">
          <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>
              {opportunity.mode}
              {opportunity.location ? ` · ${opportunity.location}` : ""}
            </span>
          </div>

          <div
            className={`flex items-center gap-1.5 ${
              isNoDeadline
                ? "text-slate-400 dark:text-slate-500"
                : isClosingSoon
                  ? "font-semibold text-rose-600 dark:text-rose-400"
                  : "text-slate-700 dark:text-slate-300"
            }`}
          >
            <Calendar className="h-3.5 w-3.5 shrink-0" />
            <span>
              {isNoDeadline
                ? "Deadline not listed - check link"
                : `${opportunity.deadline_text}${
                    isClosingSoon
                      ? ` (${daysUntilDeadline === 0 ? "Today!" : `${daysUntilDeadline}d left`})`
                      : ""
                  }`}
            </span>
          </div>

          {opportunity.stipend_or_prize && (
            <div className="flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
              <Award className="h-3.5 w-3.5 shrink-0" />
              <span>{opportunity.stipend_or_prize}</span>
            </div>
          )}

          <div className="flex items-start gap-1.5 text-slate-600 dark:text-slate-400">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>{opportunity.eligibility}</span>
          </div>
        </div>

        {/* Why it fits */}
        {opportunity.why_it_fits && (
          <p className="mt-3 rounded-xl bg-slate-50 p-2.5 text-xs italic leading-relaxed text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
            &ldquo;{opportunity.why_it_fits}&rdquo;
          </p>
        )}

        {/* Matched keyword chips */}
        {opportunity.keyword_matches.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1">
            {opportunity.keyword_matches.slice(0, 5).map((kw) => (
              <span
                key={kw}
                className="rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
              >
                {kw}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Footer: via source + Apply button */}
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
        <span className="truncate text-xs text-slate-500 dark:text-slate-400">
          via {opportunity.source_name}
        </span>

        <a
          href={opportunity.link}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 dark:bg-indigo-500 dark:hover:bg-indigo-600 dark:focus:ring-offset-slate-900"
        >
          Apply / View
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
    </article>
  );
}
