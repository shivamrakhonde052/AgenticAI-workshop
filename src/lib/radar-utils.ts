import type { Opportunity, SearchResultItem } from "./types";

export function getTodayIso(): string {
  // Use IST (UTC+5:30) for Indian college students
  const now = new Date();
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const ist = new Date(now.getTime() + istOffsetMs);
  return ist.toISOString().slice(0, 10);
}

export function getDateDaysAgoIso(days: number): string {
  const now = new Date();
  const past = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  return past.toISOString().slice(0, 10);
}

export function slugifyKeyword(keyword: string): string {
  return keyword
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function getDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "unknown";
  }
}

/**
 * Merges search results, dedupes by URL, and caps at maxPerDomain per domain.
 */
export function mergeAndCapSearchResults(
  lists: SearchResultItem[][],
  maxPerDomain = 3
): SearchResultItem[] {
  const seenUrls = new Set<string>();
  const domainCounts = new Map<string, number>();
  const merged: SearchResultItem[] = [];

  for (const list of lists) {
    for (const item of list) {
      if (!item.url) continue;
      const normalizedUrl = item.url.split("#")[0].replace(/\/+$/, "");
      if (seenUrls.has(normalizedUrl)) continue;

      const domain = getDomain(item.url);
      const count = domainCounts.get(domain) ?? 0;
      if (count >= maxPerDomain) continue;

      seenUrls.add(normalizedUrl);
      domainCounts.set(domain, count + 1);
      merged.push(item);
    }
  }

  return merged;
}

function infoRichnessScore(opp: Opportunity): number {
  let score = 0;
  if (opp.deadline_iso) score += 4;
  if (opp.stipend_or_prize) score += 2;
  if (opp.evidence) score += 1;
  if (opp.eligibility && opp.eligibility !== "Check official link") score += 1;
  if (opp.why_it_fits) score += 1;
  score += opp.keyword_matches.length * 0.2;
  return score;
}

function normalizeKey(str: string): string {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function validateAndRankOpportunities(
  raw: Opportunity[],
  todayIso: string
): { opportunities: Opportunity[]; droppedExpired: number } {
  let droppedExpired = 0;
  const active: Opportunity[] = [];

  for (const item of raw) {
    if (item.deadline_iso && item.deadline_iso < todayIso) {
      droppedExpired++;
      continue;
    }

    active.push({
      ...item,
      deadline_text: item.deadline_iso
        ? item.deadline_text
        : "Deadline not listed - check link",
    });
  }

  // Dedupe by normalized title + organization, keeping the richer item
  const dedupedMap = new Map<string, Opportunity>();
  for (const item of active) {
    const key = `${normalizeKey(item.title)}::${normalizeKey(item.organization)}`;
    const existing = dedupedMap.get(key);
    if (!existing || infoRichnessScore(item) > infoRichnessScore(existing)) {
      dedupedMap.set(key, item);
    }
  }

  const deduped = Array.from(dedupedMap.values());

  // Sort by fit_score desc, then nearest deadline (nulls last)
  deduped.sort((a, b) => {
    if (b.fit_score !== a.fit_score) {
      return b.fit_score - a.fit_score;
    }
    if (a.deadline_iso && b.deadline_iso) {
      return a.deadline_iso.localeCompare(b.deadline_iso);
    }
    if (a.deadline_iso) return -1;
    if (b.deadline_iso) return 1;
    return 0;
  });

  return {
    opportunities: deduped.slice(0, 30),
    droppedExpired,
  };
}
