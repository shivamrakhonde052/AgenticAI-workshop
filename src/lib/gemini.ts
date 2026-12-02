import { GoogleGenAI } from "@google/genai";
import { ALL_CATEGORIES, type OpportunityCategory } from "@config/sources";
import { sleep } from "./concurrency";
import { FriendlyError, mapHttpStatusToFriendlyMessage } from "./errors";
import type {
  Opportunity,
  SearchResultItem,
  TriageItem,
  UnderstandResult,
} from "./types";

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const DEFAULT_OPENROUTER_MODEL = "openrouter/free";
const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";

function extractJsonText(raw: string): string {
  const stripped = raw
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  // If the model wrapped JSON in prose, slice to the outermost {...} or [...]
  const firstObj = stripped.indexOf("{");
  const firstArr = stripped.indexOf("[");
  let start = -1;
  let endChar = "}";

  if (firstArr !== -1 && (firstObj === -1 || firstArr < firstObj)) {
    start = firstArr;
    endChar = "]";
  } else if (firstObj !== -1) {
    start = firstObj;
    endChar = "}";
  }

  if (start === -1) return stripped;
  const end = stripped.lastIndexOf(endChar);
  return end > start ? stripped.slice(start, end + 1) : stripped;
}

async function generateJsonWithOpenRouter<T>(
  prompt: string,
  apiKey: string
): Promise<T> {
  const model = process.env.OPENROUTER_MODEL?.trim() || DEFAULT_OPENROUTER_MODEL;

  const callOpenRouter = async () => {
    try {
      return await fetch(OPENROUTER_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "http://localhost:3000",
          "X-Title": "Opportunity Radar",
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          messages: [
            {
              role: "system",
              content:
                "You are a strict JSON-only API. Output ONLY valid JSON matching the user's schema with no markdown code fences, no commentary, and no extra text.",
            },
            {
              role: "user",
              content: prompt,
            },
          ],
        }),
        signal: AbortSignal.timeout(120_000),
      });
    } catch (err) {
      console.error("[OpenRouter] Network/timeout error:", err);
      throw new FriendlyError(
        "AI model timed out or couldn't be reached. Please try again."
      );
    }
  };

  let res = await callOpenRouter();
  if (res.status === 429) {
    console.warn("[OpenRouter] Hit 429 rate limit, retrying once after 3s...");
    await sleep(3000);
    res = await callOpenRouter();
  }

  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    console.error(`[OpenRouter] HTTP ${res.status}:`, errBody.slice(0, 300));
    throw new FriendlyError(
      mapHttpStatusToFriendlyMessage(res.status, "Gemini"),
      res.status
    );
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  const raw = data.choices?.[0]?.message?.content ?? "";
  const cleaned = extractJsonText(raw);
  return JSON.parse(cleaned) as T;
}

async function generateJsonWithGemini<T>(
  prompt: string,
  apiKey: string
): Promise<T> {
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const ai = new GoogleGenAI({ apiKey });

  try {
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        temperature: 0.2,
      },
    });

    const raw = response.text?.trim() ?? "";
    const cleaned = extractJsonText(raw);
    return JSON.parse(cleaned) as T;
  } catch (err) {
    if (err instanceof FriendlyError) throw err;
    const msg = err instanceof Error ? err.message.toLowerCase() : "";
    if (
      msg.includes("401") ||
      msg.includes("403") ||
      msg.includes("api key") ||
      msg.includes("api_key_invalid")
    ) {
      throw new FriendlyError("Your API key looks wrong", 401);
    }
    if (
      msg.includes("429") ||
      msg.includes("resource_exhausted") ||
      msg.includes("quota")
    ) {
      throw new FriendlyError("Too many requests, wait a minute", 429);
    }
    throw err;
  }
}

async function generateJson<T>(prompt: string): Promise<T> {
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  if (openRouterKey) {
    return generateJsonWithOpenRouter<T>(prompt, openRouterKey);
  }

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    return generateJsonWithGemini<T>(prompt, geminiKey);
  }

  throw new FriendlyError("Your API key looks wrong", 401);
}

export async function understandStudentQuery(params: {
  lookingFor: string;
  profile: string;
  selectedCategories: OpportunityCategory[];
  todayIso: string;
}): Promise<UnderstandResult> {
  const { lookingFor, profile, selectedCategories, todayIso } = params;
  const categoryConstraint =
    selectedCategories.length > 0 && selectedCategories.length < ALL_CATEGORIES.length
      ? `The user explicitly selected these categories: ${selectedCategories.join(", ")}. Prefer these in "categories".`
      : `Choose the most relevant categories from: ${ALL_CATEGORIES.join(", ")}.`;

  const prompt = `You are an expert career and opportunity advisor for Indian college students.
Today's date is ${todayIso}.

Student's goal ("What are you looking for?"):
${lookingFor}

Student's profile ("About you"):
${profile || "Not specified (assume Indian college student)"}

${categoryConstraint}

Return a single JSON object with this exact schema:
{
  "categories": ["one or more from: Internships, Hackathons, Competitions, Scholarships, Fellowships, Open Source"],
  "keywords": ["5 to 8 specific keywords, e.g. machine learning, NLP, Python, stipend, remote"],
  "skills": ["extracted technical or domain skills"],
  "level": "one of: 1st year | 2nd year | 3rd year | final year | graduate",
  "location_preference": "remote | <city> | any",
  "search_queries": ["5 short, specific search queries combining keywords with opportunity words like 'internship apply', 'hackathon registration open', 'scholarship 2026-27 last date', 'fellowship 2027 apply'"]
}`;

  const parsed = await generateJson<Partial<UnderstandResult>>(prompt);

  const validCategories = (parsed.categories ?? []).filter((c): c is OpportunityCategory =>
    (ALL_CATEGORIES as string[]).includes(c)
  );

  return {
    categories:
      selectedCategories.length > 0 && selectedCategories.length < ALL_CATEGORIES.length
        ? selectedCategories
        : validCategories.length > 0
          ? validCategories
          : ALL_CATEGORIES,
    keywords: Array.isArray(parsed.keywords) ? parsed.keywords.slice(0, 8) : [],
    skills: Array.isArray(parsed.skills) ? parsed.skills : [],
    level: parsed.level || "3rd year",
    location_preference: parsed.location_preference || "any",
    search_queries: Array.isArray(parsed.search_queries)
      ? parsed.search_queries.slice(0, 5)
      : [lookingFor],
  };
}

export async function triageSearchResults(params: {
  results: SearchResultItem[];
  keywords: string[];
  todayIso: string;
}): Promise<TriageItem[]> {
  if (params.results.length === 0) return [];

  const compactResults = params.results.map((r, i) => ({
    index: i,
    title: r.title,
    snippet: r.snippet,
    url: r.url,
    date: r.date ?? null,
  }));

  const prompt = `You are triaging web search results for Indian college students looking for CURRENTLY OPEN opportunities.
Today's date is ${params.todayIso}.
Target keywords: ${params.keywords.join(", ")}

Search results:
${JSON.stringify(compactResults, null, 2)}

Pick the 8 most promising URLs that look like a SPECIFIC opportunity page or a live listing page.
Reject listicles ("top 10", "best", "how to", "tips"), news recaps, winners/results pages, and anything clearly past its date.
Return a JSON array of up to 8 objects:
[{ "url": "...", "reason": "short reason why this looks like a live opportunity or listing" }]`;

  const parsed = await generateJson<TriageItem[]>(prompt);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((item) => item && typeof item.url === "string").slice(0, 8);
}

export async function extractOpportunitiesFromPage(params: {
  pageText: string;
  pageUrl: string;
  sourceName: string;
  todayIso: string;
  keywords: string[];
  profile: string;
  lookingFor: string;
}): Promise<Opportunity[]> {
  const truncatedText = params.pageText.slice(0, 20_000);

  const prompt = `Today's date: ${params.todayIso}
Page URL: ${params.pageUrl}
Source Name: ${params.sourceName}
Student goal: ${params.lookingFor}
Student profile: ${params.profile || "Indian college student"}
Keywords: ${params.keywords.join(", ")}

Extract ONLY real, specific opportunities that are currently open or upcoming as of today. Ignore ads, navigation, and expired items. If the page only shows past dates or the program is between cycles, return an empty array. NEVER invent or guess deadlines. Return a JSON array, max 10 items:
[{
  "title": "string",
  "organization": "string",
  "type": "Internship|Hackathon|Competition|Scholarship|Fellowship|Open Source",
  "mode": "Online|In-person|Hybrid|Remote|Unknown",
  "location": "string",
  "deadline_text": "string",
  "deadline_iso": "YYYY-MM-DD or null",
  "eligibility": "one line",
  "stipend_or_prize": "string or null",
  "link": "the specific opportunity URL if present in the page, otherwise the page URL",
  "evidence": "short quote from the page showing the deadline or open status",
  "keyword_matches": ["which user keywords it matches"],
  "fit_score": 1,
  "why_it_fits": "one sentence written directly to the student"
}]

Note: fit_score must be an integer from 1 to 10 based on keywords, skills, level, and location.

PAGE TEXT:
${truncatedText}`;

  const parsed = await generateJson<Array<Partial<Opportunity>>>(prompt);
  if (!Array.isArray(parsed)) return [];

  return parsed
    .filter((item) => item && item.title && item.organization)
    .slice(0, 10)
    .map((item) => ({
      title: String(item.title ?? "").trim(),
      organization: String(item.organization ?? "").trim(),
      type: normalizeType(item.type),
      mode: normalizeMode(item.mode),
      location: String(item.location ?? "India / Online").trim(),
      deadline_text: String(item.deadline_text ?? "Not specified").trim(),
      deadline_iso: normalizeIsoDate(item.deadline_iso),
      eligibility: String(item.eligibility ?? "Check official link").trim(),
      stipend_or_prize: item.stipend_or_prize ? String(item.stipend_or_prize).trim() : null,
      link: sanitizeUrl(item.link, params.pageUrl),
      evidence: String(item.evidence ?? "").trim(),
      keyword_matches: Array.isArray(item.keyword_matches)
        ? item.keyword_matches.map(String)
        : [],
      fit_score: clampScore(item.fit_score),
      why_it_fits: String(item.why_it_fits ?? "").trim(),
      source_name: params.sourceName,
    }));
}

function normalizeType(val: unknown): Opportunity["type"] {
  const valid: Opportunity["type"][] = [
    "Internship",
    "Hackathon",
    "Competition",
    "Scholarship",
    "Fellowship",
    "Open Source",
  ];
  if (typeof val === "string") {
    const match = valid.find((v) => v.toLowerCase() === val.trim().toLowerCase());
    if (match) return match;
  }
  return "Internship";
}

function normalizeMode(val: unknown): Opportunity["mode"] {
  const valid: Opportunity["mode"][] = [
    "Online",
    "In-person",
    "Hybrid",
    "Remote",
    "Unknown",
  ];
  if (typeof val === "string") {
    const match = valid.find((v) => v.toLowerCase() === val.trim().toLowerCase());
    if (match) return match;
  }
  return "Unknown";
}

function normalizeIsoDate(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const d = new Date(trimmed + "T00:00:00Z");
  return Number.isNaN(d.getTime()) ? null : trimmed;
}

function sanitizeUrl(candidate: unknown, fallback: string): string {
  if (typeof candidate === "string" && /^https?:\/\//i.test(candidate.trim())) {
    return candidate.trim();
  }
  return fallback;
}

function clampScore(val: unknown): number {
  const n = typeof val === "number" ? val : Number(val);
  if (Number.isNaN(n)) return 5;
  return Math.max(1, Math.min(10, Math.round(n)));
}
