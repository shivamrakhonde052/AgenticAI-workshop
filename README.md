# Opportunity Radar

**Opportunity Radar** helps Indian college students discover **currently open** internships, hackathons, competitions, scholarships, fellowships, and open-source programs tailored to their profile using live web data.

Instead of relying on stale databases, it uses **Google Gemini** (`@google/genai`) to understand your goals, **TinyFish Search & Fetch** to scan 20 trusted Indian and global student portals plus the open web in real time, and strict code-level date validation so expired opportunities are never shown.

## Setup (4 Steps)

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Add your API keys to `.env.local`**
   Copy `.env.example` to `.env.local` and fill in your two keys:
   ```bash
   cp .env.example .env.local
   ```
   ```env
   TINYFISH_API_KEY=your_tinyfish_api_key_here
   GEMINI_API_KEY=your_gemini_api_key_here
   GEMINI_MODEL=gemini-2.5-flash
   ```

3. **Test all 20 trusted sources**
   Verify your `TINYFISH_API_KEY` and see which portals return full text:
   ```bash
   npm run test:sources
   ```

4. **Start the development server**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

## How to Add or Remove Sources

All 20 trusted portals are defined in [`config/sources.ts`](./config/sources.ts). Each entry has:
```ts
{
  name: "Devfolio",
  url: "https://devfolio.co/hackathons",
  domain: "devfolio.co",
  category: "Hackathons", // Internships | Hackathons | Competitions | Scholarships | Fellowships | Open Source
  jsHeavy: false,
}
```
Add, edit, or remove objects in `TRUSTED_SOURCES`—the search queries, domain filters, listing fetches, and the UI's collapsible **Sources** panel update automatically.

> **Note on `jsHeavy` sources:** Portals marked `jsHeavy: true` (such as Unstop, Hack2skill, DoraHacks, Kaggle, and Buddy4Study) render much of their listings client-side with JavaScript and may return thin text (`< 500` characters) with TinyFish Fetch. These are prime candidates for upgrading to the **TinyFish Agent API** in a future version.
