# Alumnx AI Labs — WhatsApp-Style Chat Agent

A Next.js (App Router, TypeScript) chat assistant powered by the Groq API (`openai/gpt-oss-120b` & `openai/gpt-oss-20b`), Supabase, and the Alumnx Jobs MCP server.

## Features

### Chat & Knowledge Base (Phases 1–2)
- **Private per-browser history:** Each browser receives a signed, `httpOnly` user ID cookie (`alumnx_uid`). Every conversation, message, and feedback query is filtered by `owner_id`.
- **Server-only Supabase access with RLS:** `SUPABASE_SERVICE_ROLE_KEY` is used strictly in server routes (`src/lib/supabase.ts` with `server-only`). Row Level Security is enabled on all tables with explicit `service_role` grants and no public client policies.
- **Knowledge-base grounding:** Answers strictly from `knowledge-base.md` (included in deployed server bundles via `outputFileTracingIncludes`). Large files are automatically split by Markdown heading so only the most relevant sections are sent.
- **Bounded context:** Only the last 6 messages are sent to the model per request (configurable in `src/config/ai.ts`).
- **Usage & cost logging:** Every model call writes one row to `query_logs` with `conversation_id`, `message_id`, `stage` (`answer`, `classify`, `resume_extract`, `job_rank`), `model`, `input_tokens`, `cached_input_tokens`, `output_tokens`, `estimated_cost_usd`, and `status`.
- **In-UI usage & cost display:** Token usage and estimated USD cost appear under each assistant reply and as a conversation total in the header with an expandable breakdown by stage.
- **Soft deletes:** Deleting a chat sets `deleted_at` on `conversations` while keeping `messages` and `query_logs` intact for analytics.
- **Graceful rate-limit handling:** On a Groq `429`, the user's message stays saved and visible, and the UI shows a countdown (from `Retry-After`) with a **Retry** button that avoids duplicating the user message.

### Resume Upload & Job Matching (Phase 3)
- **Validated in-memory parsing:** Accepts PDF (`unpdf`) and DOCX (`mammoth`) up to 4 MB, verifying size, extension, MIME type, and magic bytes on the server. Original files are never stored. Scanned/image-only PDFs return a clear `422` error.
- **Non-PII skill extraction (`resume_extract`):** Uses `openai/gpt-oss-20b` to extract only skills, search keywords, qualifications, and years of experience (no raw resume text, names, or contact details are saved or logged).
- **Strict MCP allowlist:** Connects to `ALUMNX_MCP_URL` over Streamable HTTP and allows **only** `search_jobs_by_keyword` and `search_jobs_by_resume`. All other tools are blocked in code. The MCP URL is never logged.
- **Job ranking (`job_rank`) & fallbacks:** Deduplicates up to 10 candidates, trims descriptions to 400 chars, and re-ranks the top 5 with `openai/gpt-oss-120b` using the portal's own links. On a `429` during ranking, **Retry Ranking** (`/api/resume/rank`) retries without redoing extraction. On other ranking failures, returns unranked MCP results labeled **Unranked**.
- **Follow-up context:** Subsequent chat messages can ask follow-up questions about the extracted skills and recommended jobs via `conversations.resume_context`.
- **Privacy notice:** Displayed under the chat composer explaining that resumes are processed by Groq and Alumnx Jobs search.

### Feedback & Analytics Dashboard (Phase 4)
- **Human feedback buttons:** **Happy / Neutral / Not happy** under every assistant reply, stored in `message_feedback` and verified against `owner_id`.
- **Automatic batched classification (`classify`):** On dashboard load (with a **Classify Pending** backup button), unclassified replies are batched (up to 10 per call, 300-char excerpt cap) with `openai/gpt-oss-20b` to infer topic (`programs_courses`, `admission_cohorts`, `job_opportunities`, `career_guidance`, `about_company`, `other`), a separate `out_of_scope` boolean flag, and sentiment from the question, reply, and user's next message when no human feedback exists.
- **Password-protected `/dashboard`:** Verified server-side against `DASHBOARD_PASSWORD` using SHA-256 + `crypto.timingSafeEqual` and stored in a signed `httpOnly` cookie (`alumnx_dash`).
- **Separate Human vs AI metrics & zero resume data:** Charts always show **Human Provided** vs **AI Evaluated** separately (if human feedback arrives later, only the human rating counts). Includes question topics, tokens/cost by stage, recent queries, and per-conversation analytics. Resume text, filenames, and `resume_context` are never shown on the dashboard.

---

## Setup

### 1. Install dependencies
```bash
npm install
```

### 2. Configure Supabase
1. Create a new Supabase project.
2. Open the **SQL Editor** and run [`supabase/schema.sql`](./supabase/schema.sql).
   - Creates `conversations`, `messages`, `query_logs`, `message_feedback`, and `message_classifications`.
   - Enables **Row Level Security (RLS)** on all tables and grants privileges only to `service_role`.
3. If upgrading an existing database created before Phase 3/4, run [`supabase/migrations/phase3.sql`](./supabase/migrations/phase3.sql) and [`supabase/migrations/phase4.sql`](./supabase/migrations/phase4.sql).

### 3. Configure environment variables
Copy `.env.local.example` to `.env.local` (which is gitignored):

```bash
cp .env.local.example .env.local
```

Generate a random `COOKIE_SECRET`:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Fill in `.env.local`:
```env
GROQ_API_KEY=your_groq_api_key
SUPABASE_URL=https://your-project-id.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_supabase_secret_or_service_role_key
COOKIE_SECRET=your_64_hex_char_secret
ALUMNX_MCP_URL=your_alumnx_mcp_url
DASHBOARD_PASSWORD=your_strong_dashboard_password
```

> **Important:**
> - Use the base Supabase URL **without** `/rest/v1/`.
> - On newer Supabase projects, use your `sb_secret_...` key for `SUPABASE_SERVICE_ROLE_KEY` (never `sb_publishable_...`).
> - Never commit `.env.local` and never prefix any of these variables with `NEXT_PUBLIC_`.

### 4. Add your knowledge base
Edit [`knowledge-base.md`](./knowledge-base.md) with Alumnx AI Labs' documentation. Organize content under Markdown headings (`#`, `##`, `###`) so large files can be split by heading and matched by relevance.

### 5. Run locally
```bash
npm run dev
```
- Chat UI: http://localhost:3000
- Analytics Dashboard: http://localhost:3000/dashboard

---

## Configuration
Edit [`src/config/ai.ts`](./src/config/ai.ts) to adjust:
- `models` (`answer` & `jobRank`: `openai/gpt-oss-120b`; `resumeExtract` & `classify`: `openai/gpt-oss-20b`)
- `stages` (`answer`, `classify`, `resume_extract`, `job_rank`)
- `pricingByModel` (USD per 1M tokens for input, cached input, output)
- `maxCompletionTokens` (includes reasoning tokens for `gpt-oss` models)
- `maxHistoryMessages` (default: `6`)
- `resume` limits (`maxFileSizeBytes`: 4 MB, `maxResumeChars`: 8000, `maxCandidatesForRanking`: 10, `maxJobDescriptionChars`: 400)
- `classify` limits (`batchSize`: 10, `maxExcerptChars`: 300, `questionTypes`)

---

## Deployment (Vercel)
1. Deploy via CLI (`npx vercel` then `npx vercel --prod`) or by connecting a private GitHub repository (`vercel.json` is configured with `"framework": "nextjs"`).
2. In **Project Settings → Environment Variables**, add these **server-side** variables for Production (and Preview if needed):
   - `GROQ_API_KEY` — Your Groq API key
   - `SUPABASE_URL` — Base Supabase project URL (`https://<project-ref>.supabase.co`, no `/rest/v1/`)
   - `SUPABASE_SERVICE_ROLE_KEY` — Your Supabase secret (`sb_secret_...`) or legacy `service_role` key
   - `COOKIE_SECRET` — A random 64-hex-character secret
   - `ALUMNX_MCP_URL` — Your Alumnx Jobs MCP endpoint URL
   - `DASHBOARD_PASSWORD` — Password for `/dashboard`
3. `next.config.ts` includes `outputFileTracingIncludes` so `knowledge-base.md` is bundled with `/api/chat` on Vercel. Route timeouts are set to `30s` (`/api/chat`, `/api/resume/rank`, `/api/dashboard/classify`) and `60s` (`/api/resume`).
4. Vercel serves deployments over HTTPS automatically, matching the `secure: process.env.NODE_ENV === "production"` session cookie setting.

## Scripts
- `npm run dev` — Start development server
- `npm run build` — Production build
- `npm run start` — Start production server
- `npm run typecheck` — TypeScript check
- `node scripts/inspect-mcp-tools.mjs` — Inspect allowlisted MCP tool schemas (never prints `ALUMNX_MCP_URL`)
# Alumnx-AI-Labs-Agent
