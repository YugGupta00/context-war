export type Decision = "eligible" | "ineligible" | "insufficient_info";

export type DocumentRole =
  | "authoritative_policy"
  | "superseded_draft"
  | "official_correction"
  | "authoritative_student_record"
  | "superseded_student_record"
  | "conflicting_official_record"
  | "unofficial_rumor"
  | "unrelated_distractor";

export interface NormalizedDocument {
  id: string;
  text: string;
  title?: string;
  source?: string;
  type?: string;
  date?: string;
  timestamp?: string;
  author?: string;
  metadata: Record<string, unknown>;
}

export interface ParsedCase {
  caseId?: string;
  question: string;
  documents: NormalizedDocument[];
}

export interface CriteriaEvaluationItem {
  criterion: string;
  policy_ref: string;
  student_evidence_ref: string;
  status: "passed" | "failed" | "missing" | "conflicting";
  notes: string;
}

export interface AuditTrace {
  stage1_authority_supersession: string[];
  stage2_drive_student_isolation: string;
  stage3_criteria_evaluation: CriteriaEvaluationItem[];
  stage4_minimizer_reasoning: string;
}

export interface DocumentClassification {
  id: string;
  role: DocumentRole;
  label: string;
  reason: string;
}

export interface DebugPayload {
  audit_trace: AuditTrace;
  document_classifications: DocumentClassification[];
  latency_ms: number;
  model_used: string;
  raw_evidence_before_guardrail?: string[];
  guardrail_notes?: string[];
  fallback_used?: boolean;
}

export interface EvaluationResult {
  decision: Decision;
  evidence: string[];
}

export interface EvaluationResponse extends EvaluationResult {
  debug?: DebugPayload;
}

export interface ExpectedOutcome {
  decision: Decision;
  evidence: string[];
  explanation: string;
}

export interface BenchmarkDocument {
  id: string;
  text: string;
  title?: string;
  source?: string;
  type?: string;
  date?: string;
  timestamp?: string;
  author?: string;
  [key: string]: unknown;
}

export interface BenchmarkCase {
  id: string;
  number: number;
  title: string;
  shortTitle: string;
  category: string;
  description: string;
  question: string;
  documents: BenchmarkDocument[];
  expected: ExpectedOutcome;
  toggleVariant?: {
    label: string;
    description: string;
    docId: string;
    expectedWithout: ExpectedOutcome;
    expectedWith: ExpectedOutcome;
  };
}

export interface ScoreBreakdown {
  decisionCorrect: boolean;
  decisionScore: number;
  evidenceValid: boolean;
  invalidReason?: string;
  matchingIds: string[];
  missedIds: string[];
  extraIds: string[];
  submittedCount: number;
  expectedCount: number;
  evidenceScore: number;
  totalScore: number;
  formulaText: string;
}
