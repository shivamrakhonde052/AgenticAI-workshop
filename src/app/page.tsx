"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Clock,
  Moon,
  Radar,
  Search,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import {
  ALL_CATEGORIES,
  TRUSTED_SOURCES,
  type OpportunityCategory,
} from "@config/sources";
import { OpportunityCard } from "@/components/OpportunityCard";
import {
  ProgressTracker,
  type PageReadPill,
} from "@/components/ProgressTracker";
import { SourcesPanel } from "@/components/SourcesPanel";
import type {
  Opportunity,
  OpportunityType,
  PipelineStepId,
  RadarStreamEvent,
  SourceReport,
  UnderstandResult,
} from "@/lib/types";

const EXAMPLES = [
  {
    label: "Paid AI/ML internship, 3rd year B.Tech",
    lookingFor: "Paid AI/ML or data science internship, remote or Bengaluru",
    profile:
      "3rd year B.Tech CSE student in Pune. Skills: Python, PyTorch, NLP, scikit-learn, FastAPI. Looking for summer/winter paid internships with mentorship.",
    categories: ["Internships"] as OpportunityCategory[],
  },
  {
    label: "Hackathons for beginners in web dev",
    lookingFor: "Beginner-friendly web dev or full-stack hackathons with prizes",
    profile:
      "2nd year B.Tech IT student in Delhi NCR. Skills: React, Next.js, TypeScript, Tailwind CSS, Node.js. Interested in building consumer apps and AI tools.",
    categories: ["Hackathons"] as OpportunityCategory[],
  },
  {
    label: "Scholarships for engineering students",
    lookingFor: "Merit or need-based scholarships and research fellowships for Indian engineering undergrads",
    profile:
      "2nd year B.E. Electronics & Communication student in Chennai, 8.9 CGPA. Interested in embedded systems, robotics, and research funding.",
    categories: ["Scholarships", "Fellowships"] as OpportunityCategory[],
  },
];

const ALL_OPPORTUNITY_TYPES: OpportunityType[] = [
  "Internship",
  "Hackathon",
  "Competition",
  "Scholarship",
  "Fellowship",
  "Open Source",
];

function computeDaysUntil(deadlineIso: string | null): number | null {
  if (!deadlineIso) return null;
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const parts = deadlineIso.split("-").map(Number);
  if (parts.length !== 3) return null;
  const targetUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  return Math.round((targetUtc - todayUtc) / (24 * 60 * 60 * 1000));
}

const DEFAULT_SOURCES_REPORT: SourceReport[] = TRUSTED_SOURCES.map((s) => ({
  name: s.name,
  url: s.url,
  domain: s.domain,
  category: s.category,
  jsHeavy: s.jsHeavy,
  status: "unused",
  opportunitiesFound: 0,
}));

export default function HomePage() {
  const [darkMode, setDarkMode] = useState(false);

  // Form state
  const [lookingFor, setLookingFor] = useState("");
  const [profile, setProfile] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<
    OpportunityCategory[]
  >([]); // empty = All

  // Pipeline & SSE state
  const [isRunning, setIsRunning] = useState(false);
  const [currentStep, setCurrentStep] = useState<PipelineStepId | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [understood, setUnderstood] = useState<UnderstandResult | null>(null);
  const [readingPages, setReadingPages] = useState<PageReadPill[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  // Results & Sources
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [sourcesReport, setSourcesReport] = useState<SourceReport[]>(
    DEFAULT_SOURCES_REPORT
  );

  // Filters
  const [typeFilter, setTypeFilter] = useState<OpportunityType | "All">("All");
  const [closingSoonOnly, setClosingSoonOnly] = useState(false);
  const [sortBy, setSortBy] = useState<"fit" | "deadline">("fit");

  const abortRef = useRef<AbortController | null>(null);

  // Initialize dark mode
  useEffect(() => {
    const stored = localStorage.getItem("opportunity-radar-theme");
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const enableDark = stored ? stored === "dark" : prefersDark;
    setDarkMode(enableDark);
    document.documentElement.classList.toggle("dark", enableDark);
  }, []);

  const toggleDarkMode = () => {
    setDarkMode((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      localStorage.setItem("opportunity-radar-theme", next ? "dark" : "light");
      return next;
    });
  };

  const toggleCategory = (cat: OpportunityCategory | "All") => {
    if (cat === "All") {
      setSelectedCategories([]);
      return;
    }
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const applyExample = (ex: (typeof EXAMPLES)[number]) => {
    setLookingFor(ex.lookingFor);
    setProfile(ex.profile);
    setSelectedCategories(ex.categories);
    setErrorMessage(null);
  };

  const lookingForInputRef = useRef<HTMLInputElement | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedLookingFor = lookingFor.trim();
    const trimmedProfile = profile.trim();

    if (!trimmedLookingFor && !trimmedProfile && selectedCategories.length === 0) {
      lookingForInputRef.current?.focus();
      setErrorMessage(
        "Type what you're looking for above, or click one of the 3 example buttons below."
      );
      return;
    }

    const effectiveLookingFor =
      trimmedLookingFor ||
      (selectedCategories.length > 0
        ? `Currently open ${selectedCategories.join(", ")} for college students in India`
        : "Currently open internships, hackathons, scholarships, or fellowships matching my profile");

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsRunning(true);
    setHasSearched(true);
    setErrorMessage(null);
    setCurrentStep("understand");
    setStatusMessage("Starting Opportunity Radar...");
    setUnderstood(null);
    setReadingPages([]);
    setOpportunities([]);
    setTypeFilter("All");
    setClosingSoonOnly(false);

    try {
      const res = await fetch("/api/radar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lookingFor: effectiveLookingFor,
          profile: trimmedProfile,
          categories: selectedCategories,
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || "Could not start the opportunity scan.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";

        for (const chunk of events) {
          const line = chunk
            .split("\n")
            .find((l) => l.startsWith("data: "));
          if (!line) continue;

          const event = JSON.parse(line.slice(6)) as RadarStreamEvent;

          if (event.type === "step") {
            setCurrentStep(event.step);
            setStatusMessage(event.message);
          } else if (event.type === "understood") {
            setUnderstood(event.data);
          } else if (event.type === "reading_page") {
            setReadingPages((prev) => {
              const idx = prev.findIndex((p) => p.url === event.url);
              if (idx === -1) {
                return [
                  ...prev,
                  { url: event.url, label: event.label, status: event.status },
                ];
              }
              const updated = [...prev];
              updated[idx] = {
                url: event.url,
                label: event.label,
                status: event.status,
              };
              return updated;
            });
          } else if (event.type === "result") {
            setOpportunities(event.opportunities);
            setSourcesReport(event.sources);
          } else if (event.type === "error") {
            setErrorMessage(event.message);
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : "Something went wrong while scanning opportunities."
        );
      }
    } finally {
      setIsRunning(false);
    }
  };

  const filteredOpportunities = useMemo(() => {
    const list = opportunities.filter((opp) => {
      if (typeFilter !== "All" && opp.type !== typeFilter) return false;
      if (closingSoonOnly) {
        const days = computeDaysUntil(opp.deadline_iso);
        if (days === null || days < 0 || days > 7) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "deadline") {
        if (a.deadline_iso && b.deadline_iso) {
          return a.deadline_iso.localeCompare(b.deadline_iso);
        }
        if (a.deadline_iso) return -1;
        if (b.deadline_iso) return 1;
        return b.fit_score - a.fit_score;
      }
      if (b.fit_score !== a.fit_score) return b.fit_score - a.fit_score;
      if (a.deadline_iso && b.deadline_iso) {
        return a.deadline_iso.localeCompare(b.deadline_iso);
      }
      if (a.deadline_iso) return -1;
      if (b.deadline_iso) return 1;
      return 0;
    });
  }, [opportunities, typeFilter, closingSoonOnly, sortBy]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Bar */}
      <header className="border-b border-slate-200/80 bg-white/80 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Radar className="h-5 w-5" />
            </div>
            <span className="text-base font-bold tracking-tight">
              Opportunity Radar
            </span>
          </div>

          <button
            type="button"
            onClick={toggleDarkMode}
            aria-label="Toggle dark mode"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 sm:py-10">
        {/* Hero & Search Form */}
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto max-w-3xl text-center">
            <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
              <Sparkles className="h-3.5 w-3.5" />
              Live Web Data · India College Students
            </div>
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl dark:text-white">
              Opportunity Radar
            </h1>
            <p className="mt-2 text-sm text-slate-600 sm:text-base dark:text-slate-400">
              Live opportunities from 20 trusted sources, matched to you
            </p>
          </div>

          <form onSubmit={handleSubmit} className="mx-auto mt-7 max-w-3xl space-y-5">
            <div>
              <label
                htmlFor="lookingFor"
                className="mb-1.5 block text-sm font-semibold text-slate-800 dark:text-slate-200"
              >
                What are you looking for?
              </label>
              <input
                ref={lookingForInputRef}
                id="lookingFor"
                type="text"
                value={lookingFor}
                onChange={(e) => setLookingFor(e.target.value)}
                placeholder='e.g. "paid ML internship, remote, or AI hackathons"'
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:bg-slate-800"
              />
            </div>

            <div>
              <label
                htmlFor="profile"
                className="mb-1.5 block text-sm font-semibold text-slate-800 dark:text-slate-200"
              >
                About you{" "}
                <span className="font-normal text-slate-500 dark:text-slate-400">
                  (course, year, college/city, skills, interests)
                </span>
              </label>
              <textarea
                id="profile"
                rows={3}
                value={profile}
                onChange={(e) => setProfile(e.target.value)}
                placeholder="e.g. 3rd year B.Tech CSE in Bengaluru. Skills: Python, PyTorch, React, SQL. Interested in applied AI, open source, and summer internships."
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:bg-slate-800"
              />
            </div>

            {/* Category Chips */}
            <div>
              <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Categories
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => toggleCategory("All")}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    selectedCategories.length === 0
                      ? "bg-indigo-600 text-white shadow-sm dark:bg-indigo-500"
                      : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  }`}
                >
                  All (AI decides)
                </button>
                {ALL_CATEGORIES.map((cat) => {
                  const active = selectedCategories.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleCategory(cat)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? "bg-indigo-600 text-white shadow-sm dark:bg-indigo-500"
                          : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Example Buttons */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Try an example:
              </span>
              {EXAMPLES.map((ex) => (
                <button
                  key={ex.label}
                  type="button"
                  onClick={() => applyExample(ex)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50/70 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300"
                >
                  {ex.label}
                </button>
              ))}
            </div>

            {/* Submit */}
            <button
              type="submit"
              disabled={isRunning}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-6 py-3.5 text-sm font-semibold text-white shadow-sm transition-all hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-indigo-500 dark:hover:bg-indigo-600 dark:focus:ring-offset-slate-900"
            >
              <Search className="h-4 w-4" />
              {isRunning ? "Scanning live opportunities..." : "Find opportunities"}
            </button>
          </form>
        </section>

        {/* Friendly Error Banner */}
        {errorMessage && (
          <div className="flex items-start justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-sm text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-200">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="rounded-lg p-1 text-rose-600 hover:bg-rose-100 dark:text-rose-400 dark:hover:bg-rose-900/40"
              aria-label="Dismiss error"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Live Progress Tracker */}
        <ProgressTracker
          currentStep={currentStep}
          statusMessage={statusMessage}
          understood={understood}
          readingPages={readingPages}
          isRunning={isRunning}
        />

        {/* Results Section */}
        {hasSearched && !isRunning && (
          <section className="space-y-5">
            {/* Filters Bar */}
            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTypeFilter("All")}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                    typeFilter === "All"
                      ? "bg-indigo-600 text-white dark:bg-indigo-500"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  }`}
                >
                  All ({opportunities.length})
                </button>
                {ALL_OPPORTUNITY_TYPES.map((t) => {
                  const count = opportunities.filter((o) => o.type === t).length;
                  if (count === 0) return null;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTypeFilter(t)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                        typeFilter === t
                          ? "bg-indigo-600 text-white dark:bg-indigo-500"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                      }`}
                    >
                      {t} ({count})
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setClosingSoonOnly((p) => !p)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                    closingSoonOnly
                      ? "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  }`}
                >
                  <Clock className="h-3.5 w-3.5" />
                  Closing soon (&le;7d)
                </button>

                <select
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(e.target.value as "fit" | "deadline")
                  }
                  aria-label="Sort opportunities"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="fit">Sort: Best match</option>
                  <option value="deadline">Sort: Nearest deadline</option>
                </select>
              </div>
            </div>

            {/* Cards Grid or Friendly Empty State */}
            {filteredOpportunities.length > 0 ? (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                {filteredOpportunities.map((opp, idx) => (
                  <OpportunityCard
                    key={`${opp.link}-${opp.title}-${idx}`}
                    opportunity={opp}
                    daysUntilDeadline={computeDaysUntil(opp.deadline_iso)}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
                <Radar className="mx-auto h-10 w-10 text-slate-400 dark:text-slate-500" />
                <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
                  No currently open opportunities matched those filters
                </h2>
                <p className="mx-auto mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">
                  We never show expired listings as fallbacks. Try broadening your
                  keywords, selecting &ldquo;All&rdquo; categories, or turning off
                  the &ldquo;Closing soon&rdquo; filter.
                </p>
              </div>
            )}
          </section>
        )}

        {/* Collapsible Trusted Sources Panel */}
        <SourcesPanel sources={sourcesReport} />
      </main>
    </div>
  );
}
