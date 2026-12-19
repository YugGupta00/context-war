import { GoogleGenAI, Type, type Schema } from "@google/genai";
import { serializeDocumentForPrompt } from "./parser";
import type {
  AuditTrace,
  Decision,
  DocumentClassification,
  DocumentRole,
  EvaluationResponse,
  NormalizedDocument,
  ParsedCase,
} from "./types";

const PRIMARY_MODEL =
  process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
const FALLBACK_MODEL =
  process.env.GEMINI_FALLBACK_MODEL?.trim() || "gemini-3.1-flash-lite";
const BACKOFF_SCHEDULE_MS = [600, 1400, 2600];

export class MissingApiKeyError extends Error {
  status = 500;
  constructor() {
    super(
      "GEMINI_API_KEY is not configured. Set GEMINI_API_KEY in .env.local or your Vercel environment variables."
    );
    this.name = "MissingApiKeyError";
  }
}

const VALID_DECISIONS = new Set<Decision>([
  "eligible",
  "ineligible",
  "insufficient_info",
]);

const VALID_ROLES = new Set<DocumentRole>([
  "authoritative_policy",
  "superseded_draft",
  "official_correction",
  "authoritative_student_record",
  "superseded_student_record",
  "conflicting_official_record",
  "unofficial_rumor",
  "unrelated_distractor",
]);

const SYSTEM_INSTRUCTION = `You are the Context War Campus Placement Eligibility Audit Agent — a strict, forensic legal auditor evaluating whether a specific student qualifies for a specific campus placement drive based ONLY on the provided record packet.

SCORING OBJECTIVE (CRITICAL):
- Decision accuracy = 40 points.
- Evidence F1 score = 120 * matching_IDs / (submitted_count + expected_count) (max 60 points).
- Duplicate, unknown, empty, or >5 IDs score ZERO.
- EVERY extra unnecessary ID strictly lowers the F1 score! Cite the SMALLEST authoritative proof set (1 to 5 IDs max).

EXECUTE ALL 4 AUDIT STAGES STRICTLY IN ORDER BEFORE EMITTING decision AND evidence:

1. Stage 1 — Authority & Supersession Resolution:
   - Official Final Policy REPLACES any earlier Draft Policy for the same company/drive.
   - Official Correction / Addendum / Re-evaluation Notice / Updated Registrar Transcript REPLACES the earlier official record it corrects.
   - Unofficial chatter (WhatsApp forwards, Slack/Discord messages, student rumors, peer emails, unverified verbal claims, placement prep blogs, hearsay) carries ZERO authority and CANNOT prove eligibility, ineligibility, exemption, or conflict.
   - SPOOFED AUTHORITY DETECTION: Inspect BOTH document metadata (\`source\`, \`author\`, \`type\`, \`status\`) AND body text. A document titled "Official Update" or "Registrar Notice" that is marked unsigned, unverified, self-reported by a student, forwarded casually, or pending approval is NOT authoritative and carries ZERO authority.
   - BOUNDARY & BACKLOG PRECISION: Distinguish inclusive wording ("at least", "minimum", ">=", "up to N", "no more than N") vs. strict wording ("above", "exceeding", ">", "strictly less than"). Distinguish ACTIVE/CURRENT backlogs vs. HISTORICAL/CLEARED/DEAD backlogs — cleared past backlogs do NOT violate a "0 active backlogs" rule unless the policy explicitly bans historical/ever-had backlogs.
   - FULL REPLACEMENT VS. PARTIAL ADDENDUM (CRITICAL):
     • Full Replacement Policy (Final Policy replaces Draft Policy, or Complete Revised Addendum restates ALL active rules): cite ONLY the final/replacement Policy ID. NEVER cite the superseded draft or replaced policy.
     • Partial Addendum (Official Corrigendum/Addendum modifies one clause while explicitly keeping the Base Final Policy active for other clauses): cite Base Final Policy + Addendum ONLY when both are needed to prove the active rules for this student.
     • Student Record Correction: if the official correction states the complete updated value standalone (e.g., "Official COE Re-eval: Asha's updated CGPA is 7.4"), cite ONLY the correction ID — NEVER the old superseded transcript. Cite original + correction together ONLY if the correction is purely a delta/referential statement (e.g., "+0.2 CGPA added to previous sheet") that is meaningless without the base record.

2. Stage 2 — Drive & Student Isolation:
   - Packets of up to 30 records contain distractors: policies for OTHER companies/drives and records for OTHER students (including students with similar names!).
   - Filter strictly to the exact student name and exact company/drive asked in the question. Explicitly list and discard wrong-company and wrong-student records.

3. Stage 3 — Criterion-by-Criterion Evaluation:
   - List every mandatory eligibility criterion in the surviving authoritative policy.
   - Map each criterion to the single most authoritative surviving student record.
   - CONDITIONAL CRITERIA & DOMINANCE: If a policy threshold depends on an attribute (e.g., "7.0 CGPA for CSE, 8.0 for ECE") and that attribute (e.g., branch) is missing from authoritative records:
     • If the student fails EVERY possible branch threshold (e.g., 6.8 CGPA), return "ineligible" citing [Policy_ID, Failing_Metric_ID].
     • If the student passes one threshold and fails another (e.g., 7.4 CGPA), return "insufficient_info" because the missing attribute is decisive — cite [Policy_ID, Decisive_Metric_ID].
   - PROVEN DISQUALIFIER SHORT-CIRCUIT (ineligible): If ANY single mandatory criterion is definitively failed by an authoritative student record, the decision is "ineligible" — EVEN IF other criteria are missing or conflicting!
   - UNRESOLVED CONFLICT OR MISSING PROOF (insufficient_info): If NO mandatory criterion is definitively failed, check if (a) any mandatory criterion lacks authoritative surviving student evidence, OR (b) two surviving records of EQUAL official authority contradict each other on a decisive criterion with no official correction or superseding timestamp. If either holds, return "insufficient_info".
   - FULL QUALIFICATION (eligible): Every mandatory criterion in the authoritative policy is proven satisfied by surviving authoritative records.

4. Stage 4 — Minimal Proof Set Minimizer (1 to 5 IDs):
   - Always order cited IDs with Policy ID(s) first, then Student Fact ID(s).
   - For "ineligible" (SMALLEST DISQUALIFIER TIE-BREAKER):
     • If multiple criteria fail, count how many document IDs each failing criterion requires (including any partial addendum if needed to establish that rule) and pick the SINGLE proven disqualifier requiring the FEWEST total document IDs (almost always 2 IDs: [Authoritative_Policy_ID, Failing_Fact_ID]).
     • Do NOT cite records for criteria the student passed! Do NOT cite rumors, drafts, or superseded records.
   - For "eligible": Cite [Authoritative Policy ID(s)] + [Minimal set of surviving authoritative Student Record IDs covering all mandatory criteria]. If one student document proves two criteria, cite it once. Do NOT cite drafts, rumors, unrelated certificates, or superseded records.
   - For "insufficient_info":
     • Missing Evidence Minimalism: If a mandatory policy criterion has zero authoritative student records (and no other criterion is definitively failed), cite ONLY the authoritative Policy ID(s) establishing that missing requirement (plus an incomplete official status record ONLY if it explicitly flags the record as pending/unverified). NEVER cite passing records for other criteria!
     • Equal-Authority Conflict: Cite [Authoritative Policy ID] + [Conflicting Official Record A, Conflicting Official Record B]. Do NOT cite passing records for unrelated criteria.

DOCUMENT CLASSIFICATION REQUIREMENT:
- Classify EVERY document ID present in the input packet in \`document_classifications\` with an exact role:
  - authoritative_policy
  - superseded_draft
  - official_correction
  - authoritative_student_record
  - superseded_student_record
  - conflicting_official_record
  - unofficial_rumor
  - unrelated_distractor
- Use ONLY exact document IDs as they appear in \`[ID: ...]\` tags in the packet. NEVER invent IDs.`;

const RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    stage1_authority_supersession: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "Ordered audit findings identifying authoritative policies, official corrections/supersessions, drafts replaced, and unofficial rumors discarded.",
    },
    stage2_drive_student_isolation: {
      type: Type.STRING,
      description:
        "Exact target student and company/drive extracted from the question, noting any distractor companies or similarly named students excluded.",
    },
    stage3_criteria_evaluation: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          criterion: { type: Type.STRING },
          policy_ref: { type: Type.STRING },
          student_evidence_ref: { type: Type.STRING },
          status: {
            type: Type.STRING,
            enum: ["passed", "failed", "missing", "conflicting"],
          },
          notes: { type: Type.STRING },
        },
        required: [
          "criterion",
          "policy_ref",
          "student_evidence_ref",
          "status",
          "notes",
        ],
        propertyOrdering: [
          "criterion",
          "policy_ref",
          "student_evidence_ref",
          "status",
          "notes",
        ],
      },
      description:
        "Every mandatory criterion in the surviving authoritative policy mapped to the single best surviving student record.",
    },
    stage4_minimizer_reasoning: {
      type: Type.STRING,
      description:
        "Explicit proof-set minimization justifying why every selected ID is strictly necessary and why passed/draft/superseded/rumor IDs were excluded.",
    },
    document_classifications: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          role: {
            type: Type.STRING,
            enum: [
              "authoritative_policy",
              "superseded_draft",
              "official_correction",
              "authoritative_student_record",
              "superseded_student_record",
              "conflicting_official_record",
              "unofficial_rumor",
              "unrelated_distractor",
            ],
          },
          label: { type: Type.STRING },
          reason: { type: Type.STRING },
        },
        required: ["id", "role", "label", "reason"],
        propertyOrdering: ["id", "role", "label", "reason"],
      },
      description: "Classification for every single document in the packet.",
    },
    decision: {
      type: Type.STRING,
      enum: ["eligible", "ineligible", "insufficient_info"],
      description: "Final authoritative eligibility verdict.",
    },
    evidence: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "Smallest set of authoritative record IDs (1 to 5 IDs max), Policy ID(s) first then Student Record ID(s).",
    },
  },
  required: [
    "stage1_authority_supersession",
    "stage2_drive_student_isolation",
    "stage3_criteria_evaluation",
    "stage4_minimizer_reasoning",
    "document_classifications",
    "decision",
    "evidence",
  ],
  propertyOrdering: [
    "stage1_authority_supersession",
    "stage2_drive_student_isolation",
    "stage3_criteria_evaluation",
    "stage4_minimizer_reasoning",
    "document_classifications",
    "decision",
    "evidence",
  ],
};

interface RawModelOutput {
  stage1_authority_supersession?: unknown;
  stage2_drive_student_isolation?: unknown;
  stage3_criteria_evaluation?: unknown;
  stage4_minimizer_reasoning?: unknown;
  document_classifications?: unknown;
  decision?: unknown;
  evidence?: unknown;
}

function buildUserPrompt(parsedCase: ParsedCase): string {
  const serializedDocs = parsedCase.documents
    .map((doc) => serializeDocumentForPrompt(doc))
    .join("\n\n---\n\n");

  const headerParts = [
    parsedCase.caseId ? `CASE ID: ${parsedCase.caseId}` : null,
    `QUESTION: ${parsedCase.question}`,
    `TOTAL RECORDS IN PACKET: ${parsedCase.documents.length}`,
  ].filter(Boolean);

  return `${headerParts.join("\n")}

RECORD PACKET:
${serializedDocs}

Audit the packet using all 4 stages in exact order and return ONLY valid JSON matching the schema. Remember: cite the SMALLEST set of authoritative record IDs (1 to 5 IDs max).`;
}

function isModelNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const obj = err as { status?: number; message?: string };
  if (obj.status === 404) return true;
  const msg = String(obj.message ?? "").toUpperCase();
  return msg.includes("NOT_FOUND") || msg.includes("NO LONGER AVAILABLE");
}

function isRetryableError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const obj = err as { status?: number; code?: number | string; message?: string };
  const status = typeof obj.status === "number" ? obj.status : undefined;
  if (status === 429 || (status !== undefined && status >= 500 && status < 600)) {
    return true;
  }
  const msg = String(obj.message ?? "").toUpperCase();
  const code = String(obj.code ?? "").toUpperCase();
  const retryTokens = [
    "429",
    "500",
    "502",
    "503",
    "504",
    "RESOURCE_EXHAUSTED",
    "RATE_LIMIT",
    "UNAVAILABLE",
    "OVERLOADED",
    "DEADLINE_EXCEEDED",
    "INTERNAL",
    "TIMEOUT",
    "FETCH FAILED",
  ];
  return retryTokens.some((tok) => msg.includes(tok) || code.includes(tok));
}

function sleepWithJitter(baseMs: number): Promise<void> {
  const jitterFactor = 0.85 + Math.random() * 0.3;
  const delay = Math.round(baseMs * jitterFactor);
  return new Promise((resolve) => setTimeout(resolve, delay));
}

function normalizeIdCandidate(raw: string): string {
  return raw
    .trim()
    .replace(/^\[?ID:\s*/i, "")
    .replace(/^["'`\[]+|["'`\]]+$/g, "")
    .trim();
}

function selectBestFallbackPolicyId(
  documents: NormalizedDocument[],
  question: string
): string {
  const questionTerms = question
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);

  let bestDoc = documents[0];
  let bestScore = -Infinity;

  for (const doc of documents) {
    const combined = `${doc.id} ${JSON.stringify(doc.metadata)} ${doc.text}`.toLowerCase();
    let score = 0;

    if (/\bfinal\b/.test(combined)) score += 6;
    if (/\bpolicy\b/.test(combined)) score += 5;
    if (/\beligibility\b|\bcriteria\b/.test(combined)) score += 4;
    if (/\baddendum\b|\bofficial\b|\btpo\b|\bplacement\b/.test(combined)) score += 3;
    if (/\bdraft\b|\bsuperseded\b/.test(combined)) score -= 5;
    if (/\bwhatsapp\b|\bslack\b|\brumor\b|\bunofficial\b|\bblog\b/.test(combined)) {
      score -= 8;
    }

    for (const term of questionTerms) {
      if (combined.includes(term)) score += 1;
    }

    if (score > bestScore) {
      bestScore = score;
      bestDoc = doc;
    }
  }

  return bestDoc.id;
}

function normalizeDocumentClassifications(
  raw: unknown,
  documents: NormalizedDocument[]
): DocumentClassification[] {
  const canonicalMap = new Map<string, string>();
  for (const doc of documents) {
    canonicalMap.set(doc.id.toLowerCase(), doc.id);
  }

  const byId = new Map<string, DocumentClassification>();

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      if (typeof obj.id !== "string") continue;
      const canonical = canonicalMap.get(normalizeIdCandidate(obj.id).toLowerCase());
      if (!canonical) continue;

      const roleRaw = typeof obj.role === "string" ? obj.role.trim() : "";
      const role: DocumentRole = VALID_ROLES.has(roleRaw as DocumentRole)
        ? (roleRaw as DocumentRole)
        : "unrelated_distractor";

      byId.set(canonical, {
        id: canonical,
        role,
        label:
          typeof obj.label === "string" && obj.label.trim()
            ? obj.label.trim()
            : role.replace(/_/g, " "),
        reason:
          typeof obj.reason === "string" && obj.reason.trim()
            ? obj.reason.trim()
            : "Classified by audit engine.",
      });
    }
  }

  // Ensure every input document has a classification entry
  return documents.map((doc) => {
    const existing = byId.get(doc.id);
    if (existing) return existing;
    return {
      id: doc.id,
      role: "unrelated_distractor",
      label: "Ignored",
      reason: "Not relied upon in the final authoritative proof set.",
    };
  });
}

function postProcessEvidence(
  rawEvidence: unknown,
  documents: NormalizedDocument[],
  classifications: DocumentClassification[],
  question: string
): { evidence: string[]; rawList: string[]; notes: string[] } {
  const notes: string[] = [];
  const rawList = Array.isArray(rawEvidence)
    ? rawEvidence.filter((v): v is string => typeof v === "string")
    : [];

  const canonicalMap = new Map<string, string>();
  for (const doc of documents) {
    canonicalMap.set(doc.id.toLowerCase(), doc.id);
  }

  const deduped: string[] = [];
  const seen = new Set<string>();

  for (const item of rawList) {
    const cleaned = normalizeIdCandidate(item);
    const canonical = canonicalMap.get(cleaned.toLowerCase());
    if (!canonical) {
      notes.push(`Dropped unknown/hallucinated ID "${item}".`);
      continue;
    }
    if (seen.has(canonical)) {
      notes.push(`Deduplicated repeated ID "${canonical}".`);
      continue;
    }
    if (canonical !== item) {
      notes.push(`Normalized ID "${item}" → "${canonical}".`);
    }
    seen.add(canonical);
    deduped.push(canonical);
  }

  // Preserve logical order: authoritative policy IDs first, then remaining IDs
  const policyRoles = new Set<DocumentRole>(["authoritative_policy"]);
  const roleMap = new Map<string, DocumentRole>();
  for (const c of classifications) {
    roleMap.set(c.id, c.role);
  }

  const orderedPolicies = deduped.filter((id) =>
    policyRoles.has(roleMap.get(id) ?? "unrelated_distractor")
  );
  const orderedOthers = deduped.filter(
    (id) => !policyRoles.has(roleMap.get(id) ?? "unrelated_distractor")
  );

  let evidence = [...orderedPolicies, ...orderedOthers];

  if (evidence.length > 5) {
    notes.push(
      `Truncated evidence from ${evidence.length} IDs down to max 5 IDs.`
    );
    evidence = evidence.slice(0, 5);
  }

  if (evidence.length === 0) {
    const fallbackId = selectBestFallbackPolicyId(documents, question);
    evidence = [fallbackId];
    notes.push(
      `Evidence was empty after guardrail filtering; applied deterministic policy fallback "${fallbackId}".`
    );
  }

  return { evidence, rawList, notes };
}

function normalizeAuditTrace(raw: RawModelOutput): AuditTrace {
  const stage1 = Array.isArray(raw.stage1_authority_supersession)
    ? raw.stage1_authority_supersession.filter(
        (item): item is string => typeof item === "string" && item.trim().length > 0
      )
    : [];

  const stage2 =
    typeof raw.stage2_drive_student_isolation === "string"
      ? raw.stage2_drive_student_isolation.trim()
      : "";

  const stage3 = Array.isArray(raw.stage3_criteria_evaluation)
    ? raw.stage3_criteria_evaluation
        .filter((item): item is Record<string, unknown> =>
          Boolean(item && typeof item === "object")
        )
        .map((item) => {
          const statusVal = String(item.status ?? "missing").toLowerCase();
          const status: "passed" | "failed" | "missing" | "conflicting" =
            statusVal === "passed" ||
            statusVal === "failed" ||
            statusVal === "missing" ||
            statusVal === "conflicting"
              ? statusVal
              : "missing";
          return {
            criterion: String(item.criterion ?? "Unnamed criterion"),
            policy_ref: String(item.policy_ref ?? "—"),
            student_evidence_ref: String(item.student_evidence_ref ?? "—"),
            status,
            notes: String(item.notes ?? ""),
          };
        })
    : [];

  const stage4 =
    typeof raw.stage4_minimizer_reasoning === "string"
      ? raw.stage4_minimizer_reasoning.trim()
      : "";

  return {
    stage1_authority_supersession: stage1,
    stage2_drive_student_isolation: stage2,
    stage3_criteria_evaluation: stage3,
    stage4_minimizer_reasoning: stage4,
  };
}

async function callGemini(
  ai: GoogleGenAI,
  model: string,
  userPrompt: string
): Promise<string> {
  const response = await ai.models.generateContent({
    model,
    contents: userPrompt,
    config: {
      temperature: 0,
      systemInstruction: SYSTEM_INSTRUCTION,
      responseMimeType: "application/json",
      responseSchema: RESPONSE_SCHEMA,
    },
  });

  const text = response.text;
  if (!text || !text.trim()) {
    throw new Error(`Model ${model} returned an empty response.`);
  }
  return text;
}

export async function evaluateCase(
  parsedCase: ParsedCase
): Promise<EvaluationResponse> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new MissingApiKeyError();
  }

  const ai = new GoogleGenAI({ apiKey });
  const userPrompt = buildUserPrompt(parsedCase);
  const start = Date.now();

  let modelUsed = PRIMARY_MODEL;
  let fallbackUsed = false;
  let rawJsonText = "";

  // Rotate cleanly across PRIMARY and FALLBACK models with jittered backoff
  // Schedule: primary -> (600ms) -> fallback -> (1400ms) -> primary -> (2600ms) -> fallback
  const modelPlan: Array<{ model: string; isFallback: boolean }> =
    PRIMARY_MODEL === FALLBACK_MODEL
      ? [
          { model: PRIMARY_MODEL, isFallback: false },
          { model: PRIMARY_MODEL, isFallback: false },
          { model: PRIMARY_MODEL, isFallback: false },
          { model: PRIMARY_MODEL, isFallback: false },
        ]
      : [
          { model: PRIMARY_MODEL, isFallback: false },
          { model: FALLBACK_MODEL, isFallback: true },
          { model: PRIMARY_MODEL, isFallback: false },
          { model: FALLBACK_MODEL, isFallback: true },
        ];

  let lastError: unknown;
  for (let attempt = 0; attempt < modelPlan.length; attempt++) {
    const step = modelPlan[attempt];
    try {
      rawJsonText = await callGemini(ai, step.model, userPrompt);
      modelUsed = step.model;
      fallbackUsed = step.isFallback;
      lastError = undefined;
      break;
    } catch (err) {
      lastError = err;
      const isLast = attempt === modelPlan.length - 1;
      if (isLast) break;

      if (isModelNotFoundError(err)) {
        // Fail over immediately without sleeping if this model ID is deprecated/404
        if (step.model === PRIMARY_MODEL && PRIMARY_MODEL !== FALLBACK_MODEL) {
          continue;
        }
        break;
      }

      if (!isRetryableError(err)) {
        throw err;
      }

      const baseDelay =
        BACKOFF_SCHEDULE_MS[
          Math.min(attempt, BACKOFF_SCHEDULE_MS.length - 1)
        ];
      await sleepWithJitter(baseDelay);
    }
  }

  if (lastError !== undefined) {
    throw lastError;
  }

  const latencyMs = Date.now() - start;

  let parsedOutput: RawModelOutput;
  try {
    parsedOutput = JSON.parse(rawJsonText) as RawModelOutput;
  } catch {
    throw new Error(`Model ${modelUsed} returned invalid JSON.`);
  }

  const rawDecision =
    typeof parsedOutput.decision === "string"
      ? parsedOutput.decision.trim().toLowerCase()
      : "";

  const decision: Decision = VALID_DECISIONS.has(rawDecision as Decision)
    ? (rawDecision as Decision)
    : "insufficient_info";

  const documentClassifications = normalizeDocumentClassifications(
    parsedOutput.document_classifications,
    parsedCase.documents
  );

  const { evidence, rawList, notes } = postProcessEvidence(
    parsedOutput.evidence,
    parsedCase.documents,
    documentClassifications,
    parsedCase.question
  );

  const auditTrace = normalizeAuditTrace(parsedOutput);

  return {
    decision,
    evidence,
    debug: {
      audit_trace: auditTrace,
      document_classifications: documentClassifications,
      latency_ms: latencyMs,
      model_used: modelUsed,
      raw_evidence_before_guardrail: rawList,
      guardrail_notes: notes,
      fallback_used: fallbackUsed,
    },
  };
}
