import { mapWithConcurrency, sleep } from "./concurrency";
import { FriendlyError, mapHttpStatusToFriendlyMessage } from "./errors";
import type { SearchResultItem } from "./types";

const SEARCH_ENDPOINT = "https://api.search.tinyfish.ai";
const FETCH_ENDPOINT = "https://api.fetch.tinyfish.ai";

const MAX_PARALLEL_TINYFISH = 4;
const SEARCH_TIMEOUT_MS = 30_000;
const FETCH_TIMEOUT_MS = 150_000;
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

export interface FetchedPage {
  url: string;
  title: string;
  text: string;
  failed: boolean;
  error?: string;
}

interface CacheEntry {
  page: FetchedPage;
  expiresAt: number;
}

const pageCache = new Map<string, CacheEntry>();
let hasLoggedFirstSearch = false;

// Simple semaphore to ensure max 4 concurrent TinyFish HTTP calls across the process
let activeCalls = 0;
const waitQueue: Array<() => void> = [];

async function withTinyFishSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeCalls >= MAX_PARALLEL_TINYFISH) {
    await new Promise<void>((resolve) => waitQueue.push(resolve));
  }
  activeCalls++;
  try {
    return await fn();
  } finally {
    activeCalls--;
    const next = waitQueue.shift();
    if (next) next();
  }
}

function getApiKey(): string {
  const key = process.env.TINYFISH_API_KEY?.trim();
  if (!key) {
    throw new FriendlyError("Your API key looks wrong", 401);
  }
  return key;
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const execute = async (): Promise<Response> => {
    try {
      return await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      console.error("[TinyFish] Network/timeout error:", err);
      throw new FriendlyError("Couldn't reach TinyFish");
    }
  };

  return withTinyFishSlot(async () => {
    let res = await execute();
    if (res.status === 429) {
      console.warn("[TinyFish] Hit 429 rate limit, retrying once after 3s...");
      await sleep(3000);
      res = await execute();
    }
    if (!res.ok) {
      throw new FriendlyError(
        mapHttpStatusToFriendlyMessage(res.status, "TinyFish"),
        res.status
      );
    }
    return res;
  });
}

export interface SearchParams {
  query: string;
  location?: string;
  language?: string;
  afterDate?: string;
  includeDomains?: string[];
  excludeDomains?: string[];
}

export async function tinyFishSearch(
  params: SearchParams
): Promise<SearchResultItem[]> {
  const apiKey = getApiKey();
  const url = new URL(SEARCH_ENDPOINT);
  url.searchParams.set("query", params.query);
  url.searchParams.set("location", params.location ?? "IN");
  url.searchParams.set("language", params.language ?? "en");

  if (params.afterDate) {
    url.searchParams.set("after_date", params.afterDate);
  }
  if (params.includeDomains && params.includeDomains.length > 0) {
    url.searchParams.set("include_domains", params.includeDomains.join(","));
  }
  if (params.excludeDomains && params.excludeDomains.length > 0) {
    url.searchParams.set("exclude_domains", params.excludeDomains.join(","));
  }

  const res = await fetchWithRetry(
    url.toString(),
    {
      method: "GET",
      headers: {
        "X-API-Key": apiKey,
        Accept: "application/json",
      },
    },
    SEARCH_TIMEOUT_MS
  );

  const data = (await res.json()) as {
    results?: SearchResultItem[];
  };

  if (!hasLoggedFirstSearch) {
    hasLoggedFirstSearch = true;
    console.log(
      "[TinyFish Search] Raw response of first call:",
      JSON.stringify(data).slice(0, 1500)
    );
  }

  return Array.isArray(data.results) ? data.results : [];
}

interface RawFetchPage {
  url?: string;
  title?: string;
  text?: string;
  content?: string;
  markdown?: string;
}

interface RawFetchError {
  url?: string;
  error?: string;
  message?: string;
}

export async function tinyFishFetchBatch(
  urls: string[],
  options: { bypassCache?: boolean } = {}
): Promise<Map<string, FetchedPage>> {
  const uniqueUrls = Array.from(new Set(urls.filter(Boolean)));
  const resultMap = new Map<string, FetchedPage>();
  const urlsToFetch: string[] = [];
  const now = Date.now();

  for (const u of uniqueUrls) {
    if (!options.bypassCache) {
      const cached = pageCache.get(u);
      if (cached && cached.expiresAt > now) {
        resultMap.set(u, cached.page);
        continue;
      }
    }
    urlsToFetch.push(u);
  }

  if (urlsToFetch.length === 0) {
    return resultMap;
  }

  const apiKey = getApiKey();

  // Split into batches of max 10 URLs per call
  const batches: string[][] = [];
  for (let i = 0; i < urlsToFetch.length; i += 10) {
    batches.push(urlsToFetch.slice(i, i + 10));
  }

  await mapWithConcurrency(batches, MAX_PARALLEL_TINYFISH, async (batch) => {
    try {
      const res = await fetchWithRetry(
        FETCH_ENDPOINT,
        {
          method: "POST",
          headers: {
            "X-API-Key": apiKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({ urls: batch }),
        },
        FETCH_TIMEOUT_MS
      );

      const data = (await res.json()) as {
        results?: RawFetchPage[];
        pages?: RawFetchPage[];
        data?: RawFetchPage[];
        errors?: RawFetchError[];
      };

      const rawPages: RawFetchPage[] = Array.isArray(data)
        ? data
        : data.results ?? data.pages ?? data.data ?? [];

      const rawErrors: RawFetchError[] = Array.isArray(data.errors)
        ? data.errors
        : [];

      const errorByUrl = new Map<string, string>();
      for (const err of rawErrors) {
        if (err.url) {
          errorByUrl.set(err.url, err.error ?? err.message ?? "Fetch failed");
        }
      }

      for (const item of rawPages) {
        const pageUrl = item.url;
        if (!pageUrl) continue;
        const text = item.text ?? item.markdown ?? item.content ?? "";
        const page: FetchedPage = {
          url: pageUrl,
          title: item.title ?? "",
          text,
          failed: false,
        };
        resultMap.set(pageUrl, page);
        pageCache.set(pageUrl, {
          page,
          expiresAt: Date.now() + CACHE_TTL_MS,
        });
      }

      // Mark any URLs in batch that were in errors or missing from response
      for (const requestedUrl of batch) {
        if (!resultMap.has(requestedUrl)) {
          const errMsg = errorByUrl.get(requestedUrl) ?? "No content returned";
          const failedPage: FetchedPage = {
            url: requestedUrl,
            title: "",
            text: "",
            failed: true,
            error: errMsg,
          };
          resultMap.set(requestedUrl, failedPage);
        }
      }
    } catch (err) {
      // Re-throw auth/rate/limit errors so the user gets the friendly message
      if (err instanceof FriendlyError && err.statusCode && [401, 402, 403, 429].includes(err.statusCode)) {
        throw err;
      }
      // Otherwise mark batch URLs as failed without crashing
      const msg = err instanceof Error ? err.message : "Fetch failed";
      for (const requestedUrl of batch) {
        resultMap.set(requestedUrl, {
          url: requestedUrl,
          title: "",
          text: "",
          failed: true,
          error: msg,
        });
      }
    }
  });

  return resultMap;
}
