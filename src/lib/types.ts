import type { OpportunityCategory } from "@config/sources";

export type OpportunityType =
  | "Internship"
  | "Hackathon"
  | "Competition"
  | "Scholarship"
  | "Fellowship"
  | "Open Source";

export type OpportunityMode =
  | "Online"
  | "In-person"
  | "Hybrid"
  | "Remote"
  | "Unknown";

export interface UnderstandResult {
  categories: OpportunityCategory[];
  keywords: string[];
  skills: string[];
  level: string;
  location_preference: string;
  search_queries: string[];
}

export interface SearchResultItem {
  position?: number;
  title: string;
  snippet: string;
  url: string;
  site_name?: string;
  date?: string;
}

export interface TriageItem {
  url: string;
  reason: string;
}

export type SourceStatus = "ok" | "thin" | "failed" | "unused";

export interface SourceReport {
  name: string;
  url: string;
  domain: string;
  category: OpportunityCategory;
  jsHeavy: boolean;
  status: SourceStatus;
  opportunitiesFound: number;
  charsReturned?: number;
}

export interface Opportunity {
  title: string;
  organization: string;
  type: OpportunityType;
  mode: OpportunityMode;
  location: string;
  deadline_text: string;
  deadline_iso: string | null;
  eligibility: string;
  stipend_or_prize: string | null;
  link: string;
  evidence: string;
  keyword_matches: string[];
  fit_score: number;
  why_it_fits: string;
  source_name: string;
}

export type PipelineStepId =
  | "understand"
  | "search"
  | "fetch"
  | "match"
  | "done";

export type RadarStreamEvent =
  | {
      type: "step";
      step: PipelineStepId;
      message: string;
    }
  | {
      type: "understood";
      data: UnderstandResult;
    }
  | {
      type: "reading_page";
      url: string;
      label: string;
      status: "reading" | "ok" | "thin" | "failed";
    }
  | {
      type: "result";
      opportunities: Opportunity[];
      sources: SourceReport[];
      stats: {
        searchQueriesRun: number;
        searchResultsFound: number;
        triagedUrls: number;
        pagesFetched: number;
        extractedRaw: number;
        droppedExpired: number;
      };
    }
  | {
      type: "error";
      message: string;
    };
