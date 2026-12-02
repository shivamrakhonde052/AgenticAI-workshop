import { config } from "dotenv";
import { TRUSTED_SOURCES } from "../config/sources";
import { tinyFishFetchBatch } from "../src/lib/tinyfish";

config({ path: ".env.local" });
config(); // fallback to .env if present

async function main() {
  if (!process.env.TINYFISH_API_KEY) {
    console.error("Error: TINYFISH_API_KEY is missing in .env.local");
    process.exit(1);
  }

  console.log(`Testing ${TRUSTED_SOURCES.length} trusted sources with TinyFish Fetch...\n`);

  const urls = TRUSTED_SOURCES.map((s) => s.url);
  const fetched = await tinyFishFetchBatch(urls, { bypassCache: true });

  const rows = TRUSTED_SOURCES.map((source) => {
    const page = fetched.get(source.url);
    if (!page || page.failed) {
      return {
        Name: source.name,
        Status: "failed",
        Characters: 0,
        Preview: (page?.error ?? "Fetch failed").slice(0, 120),
      };
    }

    const chars = page.text.length;
    const status = chars >= 500 ? "ok" : "thin";
    const preview = page.text.replace(/\s+/g, " ").trim().slice(0, 120);

    return {
      Name: source.name,
      Status: status,
      Characters: chars,
      Preview: preview,
    };
  });

  console.table(rows);

  const okCount = rows.filter((r) => r.Status === "ok").length;
  const thinCount = rows.filter((r) => r.Status === "thin").length;
  const failedCount = rows.filter((r) => r.Status === "failed").length;

  console.log(
    `\nSummary: ${okCount} ok, ${thinCount} thin (<500 chars), ${failedCount} failed out of ${rows.length} sources.`
  );
}

main().catch((err) => {
  console.error("test:sources failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
