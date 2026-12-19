# Context War — Campus Placement Eligibility Audit Agent

> **Live Deployment (Vercel):** `https://context-war-puce.vercel.app/`  
> **API Endpoint:** `POST https://context-war-puce.vercel.app/api/context-war`  
> **Deployed Release Tag:** `v1.0.0` *(auto-deployed from `main` on Vercel)* · **Baseline Engine Commit:** `4e881b6`  
> **Live Benchmark Score:** **1,000 / 1,000 (10/10 — 100%)** · **Strict Keys:** PASS · **Warm LRU Cache:** `6–7 ms`

> **Pre-built Disclosure:** 100% built from scratch during the hackathon; zero pre-built starter templates or external datasets.

---

A production-ready **Next.js 15.5 (App Router, TypeScript, Tailwind CSS)** application powered by **Gemini 3.5 Flash-Lite** (`@google/genai`) with **Gemini 3.1 Flash-Lite** burst failover. Given a placement question and up to 30 short campus records, it determines eligibility (`eligible` | `ineligible` | `insufficient_info`) and cites the **smallest authoritative set of record IDs (1–5 max)** proving the answer.

---

## Pipeline Architecture

```
  Incoming POST /api/context-war
                │
                ▼
  ┌──────────────────────────────────────────────────────────┐
  │ 1. Flexible Input Normalizer (src/lib/parser.ts)         │
  │    • Accepts object arrays, record maps, prefixed strings│
  │    • Preserves ALL metadata fields for LLM context       │
  │    • Trims & merges duplicate IDs (zero 400 traps)       │
  └───────────────────────────┬──────────────────────────────┘
                              ▼
  ┌──────────────────────────────────────────────────────────┐
  │ 2. SHA-256 LRU Cache (max 200 entries · route.ts)        │
  │    • Key: SHA-256(question + canonical docs + debug)     │
  │    • HIT -> <10ms response (saves Gemini RPM quota)      │
  │    • Bypass via ?nocache=true or Cache-Control: no-cache │
  └───────────────────────────┬──────────────────────────────┘
                              ▼
  ┌──────────────────────────────────────────────────────────┐
  │ 3. 4-Stage Legal Audit Engine (src/lib/evaluator.ts)     │
  │    gemini-3.5-flash-lite <-> gemini-3.1-flash-lite       │
  │    (temp=0, strict JSON schema, propertyOrdering CoT)    │
  │                                                          │
  │    Stage 1: Authority, Supersession & Spoof Detection    │
  │    Stage 2: Target Drive & Student Isolation             │
  │    Stage 3: Criteria Eval, Boundaries & Dominance Rules  │
  │    Stage 4: Minimal Proof Set Minimizer (1–5 IDs)        │
  │    + Jittered backoff rotation: 600ms → 1400ms → 2600ms  │
  └───────────────────────────┬──────────────────────────────┘
                              ▼
  ┌──────────────────────────────────────────────────────────┐
  │ 4. Deterministic Guardrail Post-Processor                │
  │    • Case-insensitive canonical ID mapping               │
  │    • Drops unknown/hallucinated IDs & deduplicates       │
  │    • Orders Policy ID(s) first, clamps to 1–5 IDs        │
  │    • Deterministic policy-doc fallback if ever empty     │
  └───────────────────────────┬──────────────────────────────┘
                              ▼
        Strict Default JSON:  { "decision", "evidence" }
        With ?debug=true:     + { "debug": { audit_trace, ... } }
```

---

## Project Layout

```
src/
├── app/
│   ├── api/context-war/route.ts     # POST, GET health, OPTIONS CORS, LRU cache, maxDuration=60
│   ├── globals.css
│   ├── layout.tsx                   # Inter + JetBrains Mono typography
│   └── page.tsx                     # Judge Dashboard entry
├── components/
│   ├── ContextWarDashboard.tsx      # Two-column audit UI, batch /600 runner, Reversal Lab
│   ├── F1PenaltySimulator.tsx       # Interactive live citation F1 penalty calculator
│   ├── RecordInspector.tsx          # Searchable/filterable D1–D30 cards with visual tags
│   ├── AuditTracePanel.tsx          # Collapsible 4-stage legal audit chain-of-thought
│   └── CurlModal.tsx                # Dynamic window.location.origin cURL modal
└── lib/
    ├── types.ts                     # Shared TypeScript interfaces
    ├── parser.ts                    # Flexible normalizer + duplicate-ID merger + serializer
    ├── scoring.ts                   # Exact hackathon scoring calculator (40 + 60 F1)
    ├── evaluator.ts                 # 4-stage Gemini audit + burst rotation + guardrails
    └── benchmarkCases.ts            # 6 adversarial benchmark cases (up to 30 records)
scripts/
└── verify-live.mjs                  # 10-case live benchmark + strict-key + LRU cache suite
```

---

## API Contract (`POST /api/context-war`)

### Health Check, Preflight & Headers
- **`GET /api/context-war`** → `{ "status": "ok", "endpoint": "POST /api/context-war" }`
- **`OPTIONS /api/context-war`** → `204 No Content` with `Access-Control-Allow-Origin: *`
- **Cache Header:** `X-Context-War-Cache: HIT | MISS | BYPASS` (HTTP header only — never pollutes JSON body)
- **Cache Bypass:** Add `?nocache=true` or header `Cache-Control: no-cache`
- **Serverless Limit:** `export const runtime = "nodejs"`, `dynamic = "force-dynamic"`, `maxDuration = 60`

### Flexible Input Formats
- Case ID: `case_id` | `caseId` | `id` *(optional string)*
- Question: `question` | `query` | `prompt` *(required string)*
- Documents: `documents` | `records` | `docs` in **any** of these 3 formats:
  1. **Array of objects**: `[{ id | doc_id | record_id, text | content | body, title?, source?, type?, date?, timestamp?, author?, ... }]` *(all extra metadata preserved)*
  2. **Record map**: `{ "D1": "text...", "D2": { "text": "...", "date": "..." } }`
  3. **Array of prefixed strings**: `["D1: text...", "D2 - text..."]`

*(Duplicate input IDs are trimmed and merged cleanly instead of returning HTTP 400; exact copies are collapsed silently while divergent entries are preserved as `[Entry 1]`, `[Entry 2]` under that canonical ID.)*

### Strict Grader Output (Default)
Returns **strictly two top-level keys**:

```json
{
  "decision": "eligible",
  "evidence": ["D1", "D3", "D5"]
}
```

### Debug Mode (`POST /api/context-war?debug=true`)
Used by the Judge Dashboard UI. Appends `debug` with `audit_trace`, `document_classifications`, `latency_ms`, `model_used`, `fallback_used`, `raw_evidence_before_guardrail`, and `guardrail_notes`.

---

## F1 Scoring Math Analysis

$$\text{Total} = \underbrace{40 \cdot \mathbb{1}[\text{decision correct}]}_{\text{Decision (40 pts)}} + \underbrace{\frac{120 \cdot \text{matching\_IDs}}{\text{submitted\_count} + \text{expected\_count}}}_{\text{Evidence F1 (60 pts max)}}$$

Invalid evidence (`empty`, `> 5` IDs, duplicates, or unknown IDs) scores **0** for evidence.

Example penalty for over-citing on a **2-ID `ineligible`** case (`expected = ["D1", "D5"]`):
- Cite `["D1", "D5"]` (exact minimal proof): `120 × 2 / (2 + 2) = 60.00` → **100 / 100**
- Cite `["D1", "D2", "D5"]` (1 extra passed doc): `120 × 2 / (3 + 2) = 48.00` → **88 / 100** (−12 pts!)
- Cite `["D1", "D2", "D3", "D4", "D5"]` (all docs): `120 × 2 / (5 + 2) = 34.29` → **74.29 / 100** (−25.71 pts!)

Judges can test this interactively inside the dashboard using the **Live F1 Score Simulator** widget.

---

## Verified Live Benchmark Suite (1,000 / 1,000)

Run against a live `next start` server with `?nocache=true` (`gemini-3.5-flash-lite`, `fallback_used=false`):

- **Core 6 Benchmarks:** `600 / 600` (100%)
- **All 10 Suite Cases (incl. Partial Addendum, Duplicate IDs, Cleared Backlog Boundary, Conditional Branch Dominance):** `1,000 / 1,000` (100%)
- **Strict Keys (`["decision", "evidence"]`):** PASS (10/10)
- **LRU Cache Hit Latency:** `6–7 ms` (`X-Context-War-Cache: HIT`)

See [PROMPTS.md](PROMPTS.md) for the complete Iteration 1–4 engineering log and per-case latency table.

---

## Local Setup & Verification

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env.local
# Edit .env.local and add GEMINI_API_KEY
# Optional overrides: GEMINI_MODEL, GEMINI_FALLBACK_MODEL

# 3. Run typecheck + production build
npm run typecheck
npm run build

# 4. Start server & run live 10-case benchmark suite
npm run start
# In another terminal:
node scripts/verify-live.mjs
```

---

## Vercel Deployment

1. Push this repository to GitHub/GitLab/Bitbucket and tag `v1.0.0`.
2. Import into **Vercel** (auto-detected as **Next.js**).
3. Add `GEMINI_API_KEY` in **Project Settings → Environment Variables**. *(Optionally override `GEMINI_MODEL` / `GEMINI_FALLBACK_MODEL`.)*
4. Deploy. Open the live URL to use the interactive Judge Dashboard and copy production `cURL` commands automatically pre-populated with your Vercel origin.
