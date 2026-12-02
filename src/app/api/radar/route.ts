import { NextRequest } from "next/server";
import {
  ALL_CATEGORIES,
  TRUSTED_SOURCES,
  type OpportunityCategory,
  type TrustedSource,
} from "@config/sources";
import { mapWithConcurrency } from "@/lib/concurrency";
import { toFriendlyError } from "@/lib/errors";
import {
  extractOpportunitiesFromPage,
  triageSearchResults,
  understandStudentQuery,
} from "@/lib/gemini";
import {
  getDateDaysAgoIso,
  getDomain,
  getTodayIso,
  mergeAndCapSearchResults,
  slugifyKeyword,
  validateAndRankOpportunities,
} from "@/lib/radar-utils";
import {
  tinyFishFetchBatch,
  tinyFishSearch,
  type FetchedPage,
} from "@/lib/tinyfish";
import type {
  Opportunity,
  RadarStreamEvent,
  SearchResultItem,
  SourceReport,
  SourceStatus,
} from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

const EXCLUDE_SOCIAL_DOMAINS = [
  "instagram.com",
  "facebook.com",
  "x.com",
  "twitter.com",
  "linkedin.com",
  "youtube.com",
  "reddit.com",
  "pinterest.com",
  "quora.com",
  "medium.com",
];

interface RadarRequestBody {
  lookingFor?: string;
  profile?: string;
  categories?: OpportunityCategory[];
}

export async function POST(req: NextRequest) {
  let body: RadarRequestBody;
  try {
    body = (await req.json()) as RadarRequestBody;
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const rawLookingFor = (body.lookingFor ?? "").trim();
  const profile = (body.profile ?? "").trim();
  const selectedCategories = Array.isArray(body.categories)
    ? body.categories.filter((c): c is OpportunityCategory =>
        (ALL_CATEGORIES as string[]).includes(c)
      )
    : [];

  const lookingFor =
    rawLookingFor ||
    (selectedCategories.length > 0
      ? `Currently open ${selectedCategories.join(", ")} for college students in India`
      : profile
        ? "Currently open opportunities matching my profile"
        : "");

  if (!lookingFor) {
    return new Response(
      JSON.stringify({ error: "Please tell us what you are looking for." }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: RadarStreamEvent) => {
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
          );
        } catch {
          // Stream closed by client
        }
      };

      try {
        const todayIso = getTodayIso();
        const afterDate = getDateDaysAgoIso(60);

        // ============================================================
        // STEP 1 - UNDERSTAND (Gemini)
        // ============================================================
        send({
          type: "step",
          step: "understand",
          message: "Understanding your goals and profile...",
        });

        const understood = await understandStudentQuery({
          lookingFor,
          profile,
          selectedCategories,
          todayIso,
        });

        console.log("[Step 1 - Understand]", {
          categories: understood.categories,
          keywords: understood.keywords,
          level: understood.level,
          location_preference: understood.location_preference,
          search_queries: understood.search_queries,
        });

        send({ type: "understood", data: understood });

        // Determine active trusted sources
        const activeCategories = new Set(understood.categories);
        const activeSources = TRUSTED_SOURCES.filter((s) =>
          activeCategories.has(s.category)
        );
        const includeDomains = Array.from(
          new Set(activeSources.map((s) => s.domain))
        );

        // ============================================================
        // STEP 2 - GATHER (Run A and B in parallel)
        // ============================================================
        send({
          type: "step",
          step: "search",
          message: `Searching ${activeSources.length} trusted sites & open web...`,
        });

        // Prepare Branch B URLs (source listing pages + top 2 Internshala keyword pages)
        const listingUrls = activeSources.map((s) => s.url);
        const extraInternshalaUrls: string[] = [];
        if (activeCategories.has("Internships")) {
          for (const kw of understood.keywords.slice(0, 2)) {
            const slug = slugifyKeyword(kw);
            if (slug) {
              extraInternshalaUrls.push(
                `https://internshala.com/internships/${slug}-internship/`
              );
            }
          }
        }
        const branchBUrls = Array.from(
          new Set([...listingUrls, ...extraInternshalaUrls])
        );

        for (const u of branchBUrls) {
          const src = activeSources.find((s) => s.url === u);
          send({
            type: "reading_page",
            url: u,
            label: src ? src.name : getDomain(u),
            status: "reading",
          });
        }

        // Branch A: Search queries + extra open-web search
        const branchAPromise = (async () => {
          const searchTasks = understood.search_queries.map(
            (query) => async () => {
              try {
                return await tinyFishSearch({
                  query,
                  location: "IN",
                  language: "en",
                  afterDate,
                  includeDomains,
                });
              } catch (err) {
                if (
                  err instanceof Error &&
                  ["Your API key looks wrong", "Daily free limit reached", "Too many requests, wait a minute"].includes(
                    err.message
                  )
                ) {
                  throw err;
                }
                console.warn(`[Step 2A] Search failed for "${query}":`, err);
                return [] as SearchResultItem[];
              }
            }
          );

          // One extra open-web search with the best query
          const bestQuery = understood.search_queries[0] ?? lookingFor;
          searchTasks.push(async () => {
            try {
              return await tinyFishSearch({
                query: bestQuery,
                location: "IN",
                language: "en",
                afterDate,
                excludeDomains: EXCLUDE_SOCIAL_DOMAINS,
              });
            } catch (err) {
              if (
                err instanceof Error &&
                ["Your API key looks wrong", "Daily free limit reached", "Too many requests, wait a minute"].includes(
                  err.message
                )
              ) {
                throw err;
              }
              console.warn(`[Step 2A] Open-web search failed:`, err);
              return [] as SearchResultItem[];
            }
          });

          const rawLists = await mapWithConcurrency(
            searchTasks,
            4,
            (task) => task()
          );
          const merged = mergeAndCapSearchResults(rawLists, 3);
          console.log(
            `[Step 2A - Search] Queries run: ${searchTasks.length}, Merged unique results: ${merged.length}`
          );
          return { queriesRun: searchTasks.length, results: merged };
        })();

        // Branch B: Fetch listing pages
        const branchBPromise = tinyFishFetchBatch(branchBUrls);

        const [searchOutcome, branchBFetched] = await Promise.all([
          branchAPromise,
          branchBPromise,
        ]);

        // ============================================================
        // STEP 3 - TRIAGE SEARCH RESULTS (Gemini)
        // ============================================================
        const triaged = await triageSearchResults({
          results: searchOutcome.results,
          keywords: understood.keywords,
          todayIso,
        });

        console.log(
          `[Step 3 - Triage] Selected ${triaged.length} URLs:`,
          triaged.map((t) => `${t.url} -> ${t.reason}`)
        );

        // ============================================================
        // STEP 4 - FETCH TRIAGED URLS (in addition to already fetched Branch B)
        // ============================================================
        send({
          type: "step",
          step: "fetch",
          message: "Reading live opportunity pages...",
        });

        const triagedUrlsToFetch = triaged
          .map((t) => t.url)
          .filter((u) => !branchBFetched.has(u));

        for (const u of triagedUrlsToFetch) {
          send({
            type: "reading_page",
            url: u,
            label: getDomain(u),
            status: "reading",
          });
        }

        const triagedFetched =
          triagedUrlsToFetch.length > 0
            ? await tinyFishFetchBatch(triagedUrlsToFetch)
            : new Map<string, FetchedPage>();

        // Combine all fetched pages
        const allFetched = new Map<string, FetchedPage>([
          ...branchBFetched.entries(),
          ...triagedFetched.entries(),
        ]);

        // Determine source status & emit page read statuses
        const sourceStatusMap = new Map<string, SourceStatus>();
        const sourceCharsMap = new Map<string, number>();

        const classifyPage = (page: FetchedPage): "ok" | "thin" | "failed" => {
          if (page.failed) return "failed";
          return page.text.length >= 500 ? "ok" : "thin";
        };

        for (const [pageUrl, page] of allFetched.entries()) {
          const status = classifyPage(page);
          const chars = page.text.length;
          console.log(
            `[Step 4 - Fetch] ${pageUrl} | status=${status} | chars=${chars}`
          );

          const matchedSource = activeSources.find((s) => s.url === pageUrl);
          if (matchedSource) {
            sourceStatusMap.set(matchedSource.url, status);
            sourceCharsMap.set(matchedSource.url, chars);
          }

          send({
            type: "reading_page",
            url: pageUrl,
            label: matchedSource ? matchedSource.name : getDomain(pageUrl),
            status,
          });
        }

        // ============================================================
        // STEP 5 - EXTRACT AND MATCH (Gemini, max 4 parallel)
        // ============================================================
        send({
          type: "step",
          step: "match",
          message: "Extracting open opportunities & scoring fit...",
        });

        const pagesToExtract: Array<{
          page: FetchedPage;
          sourceName: string;
          sourceUrlKey?: string;
        }> = [];

        for (const [pageUrl, page] of allFetched.entries()) {
          if (page.failed || page.text.trim().length < 150) {
            continue;
          }
          const matchedSource =
            activeSources.find((s) => s.url === pageUrl) ??
            TRUSTED_SOURCES.find((s) =>
              getDomain(pageUrl).endsWith(s.domain)
            );

          pagesToExtract.push({
            page,
            sourceName: matchedSource ? matchedSource.name : getDomain(pageUrl),
            sourceUrlKey: matchedSource?.url,
          });
        }

        const extractedLists = await mapWithConcurrency(
          pagesToExtract,
          4,
          async ({ page, sourceName }) => {
            try {
              const items = await extractOpportunitiesFromPage({
                pageText: page.text,
                pageUrl: page.url,
                sourceName,
                todayIso,
                keywords: understood.keywords,
                profile,
                lookingFor,
              });
              console.log(
                `[Step 5 - Extract] ${page.url} (${sourceName}) -> ${items.length} items`
              );
              return items;
            } catch (err) {
              if (
                err instanceof Error &&
                ["Your API key looks wrong", "Daily free limit reached", "Too many requests, wait a minute"].includes(
                  err.message
                )
              ) {
                throw err;
              }
              console.warn(`[Step 5 - Extract] Error on ${page.url}:`, err);
              return [] as Opportunity[];
            }
          }
        );

        const rawExtracted = extractedLists.flat();

        // ============================================================
        // STEP 6 - VALIDATE AND RANK (in code)
        // ============================================================
        const { opportunities, droppedExpired } = validateAndRankOpportunities(
          rawExtracted,
          todayIso
        );

        console.log(
          `[Step 6 - Validate & Rank] Extracted=${rawExtracted.length}, DroppedExpired=${droppedExpired}, Final=${opportunities.length}`
        );

        // Count opportunities found per trusted source
        const oppCountBySource = new Map<string, number>();
        for (const opp of opportunities) {
          oppCountBySource.set(
            opp.source_name,
            (oppCountBySource.get(opp.source_name) ?? 0) + 1
          );
        }

        const sourcesReport: SourceReport[] = TRUSTED_SOURCES.map(
          (src: TrustedSource) => {
            const isActive = activeCategories.has(src.category);
            const status: SourceStatus = !isActive
              ? "unused"
              : sourceStatusMap.get(src.url) ?? "failed";
            return {
              name: src.name,
              url: src.url,
              domain: src.domain,
              category: src.category,
              jsHeavy: src.jsHeavy,
              status,
              opportunitiesFound: oppCountBySource.get(src.name) ?? 0,
              charsReturned: sourceCharsMap.get(src.url),
            };
          }
        );

        send({
          type: "step",
          step: "done",
          message: `Found ${opportunities.length} open opportunities`,
        });

        send({
          type: "result",
          opportunities,
          sources: sourcesReport,
          stats: {
            searchQueriesRun: searchOutcome.queriesRun,
            searchResultsFound: searchOutcome.results.length,
            triagedUrls: triaged.length,
            pagesFetched: allFetched.size,
            extractedRaw: rawExtracted.length,
            droppedExpired,
          },
        });
      } catch (err) {
        const friendly = toFriendlyError(err);
        console.error("[Radar Pipeline Error]", err);
        send({ type: "error", message: friendly });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
