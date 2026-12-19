"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import {
  Play,
  Terminal,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Loader2,
  Copy,
  Check,
  Sparkles,
  Scale,
  Code2,
  FileJson,
  Zap,
  RotateCcw,
  Layers,
  Award,
} from "lucide-react";
import { BENCHMARK_CASES } from "@/lib/benchmarkCases";
import { computeAuditScore } from "@/lib/scoring";
import { parseCasePayload } from "@/lib/parser";
import type {
  Decision,
  EvaluationResponse,
  ExpectedOutcome,
  ScoreBreakdown,
} from "@/lib/types";
import { CurlModal } from "./CurlModal";
import { RecordInspector, type DisplayDocument } from "./RecordInspector";
import { AuditTracePanel } from "./AuditTracePanel";
import { F1PenaltySimulator } from "./F1PenaltySimulator";

const DEFAULT_CUSTOM_JSON = JSON.stringify(
  {
    case_id: "custom-01",
    question: "Is Maya eligible for the Stratos AI campus placement drive?",
    documents: {
      D1: {
        title: "Stratos AI Final Policy",
        source: "TPO Official Portal",
        date: "2025-10-15",
        text: "OFFICIAL FINAL POLICY — Minimum CGPA 7.5, 0 active backlogs, Branch CSE or IT.",
      },
      D2: {
        title: "Stratos AI Draft Policy",
        source: "TPO Internal Draft",
        date: "2025-10-01",
        text: "DRAFT ONLY — Minimum CGPA 8.0, CSE only.",
      },
      D3: "Official Registrar Transcript (2025-10-10): Maya (22IT018), Branch IT, CGPA 7.72.",
      D4: "Controller of Examinations Notice (2025-10-10): Maya (22IT018) has 0 active backlogs.",
      D5: "WhatsApp Rumor: Heard Stratos rejected everyone below 8.5 CGPA.",
    },
  },
  null,
  2
);

interface BatchCaseResult {
  caseId: string;
  title: string;
  response: EvaluationResponse | null;
  score: ScoreBreakdown | null;
  error?: string;
}

type OutputTab = "trace" | "strict_json" | "debug_json";

function getVerdictTheme(decision: Decision) {
  switch (decision) {
    case "eligible":
      return {
        label: "ELIGIBLE",
        container: "border-emerald-300 bg-emerald-50/80",
        badge: "bg-emerald-600 text-white",
        text: "text-emerald-950",
        sub: "text-emerald-800/80",
        chip: "bg-emerald-600 text-white hover:bg-emerald-700",
        icon: <CheckCircle2 className="h-6 w-6 text-emerald-600 shrink-0" />,
      };
    case "ineligible":
      return {
        label: "INELIGIBLE",
        container: "border-rose-300 bg-rose-50/80",
        badge: "bg-rose-600 text-white",
        text: "text-rose-950",
        sub: "text-rose-800/80",
        chip: "bg-rose-600 text-white hover:bg-rose-700",
        icon: <XCircle className="h-6 w-6 text-rose-600 shrink-0" />,
      };
    case "insufficient_info":
      return {
        label: "INSUFFICIENT_INFO",
        container: "border-amber-300 bg-amber-50/80",
        badge: "bg-amber-600 text-white",
        text: "text-amber-950",
        sub: "text-amber-800/80",
        chip: "bg-amber-600 text-white hover:bg-amber-700",
        icon: <AlertTriangle className="h-6 w-6 text-amber-600 shrink-0" />,
      };
  }
}

export function ContextWarDashboard() {
  const [activeCaseId, setActiveCaseId] = useState<string>(BENCHMARK_CASES[0].id);
  const [isCustomMode, setIsCustomMode] = useState(false);
  const [includeD14, setIncludeD14] = useState(false);
  const [customJsonText, setCustomJsonText] = useState(DEFAULT_CUSTOM_JSON);

  const [resultsByKey, setResultsByKey] = useState<Record<string, EvaluationResponse>>({});
  const [errorByKey, setErrorByKey] = useState<Record<string, string>>({});
  const [isEvaluating, setIsEvaluating] = useState(false);

  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState(0);
  const [batchResults, setBatchResults] = useState<BatchCaseResult[] | null>(null);
  const [showBatchPanel, setShowBatchPanel] = useState(false);

  const [apiHealth, setApiHealth] = useState<"checking" | "ok" | "error">("checking");
  const [curlOpen, setCurlOpen] = useState(false);
  const [outputTab, setOutputTab] = useState<OutputTab>("trace");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [highlightedDocId, setHighlightedDocId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/context-war")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Bad status"))))
      .then((data) => {
        if (active && data?.status === "ok") setApiHealth("ok");
        else if (active) setApiHealth("error");
      })
      .catch(() => {
        if (active) setApiHealth("error");
      });
    return () => {
      active = false;
    };
  }, []);

  const activeBenchmark = useMemo(
    () => BENCHMARK_CASES.find((c) => c.id === activeCaseId) ?? BENCHMARK_CASES[0],
    [activeCaseId]
  );

  // Unique cache key so toggling D14 keeps separate audited results
  const stateKey = isCustomMode
    ? "custom"
    : activeBenchmark.toggleVariant
    ? `${activeBenchmark.id}:${includeD14 ? "with" : "without"}`
    : activeBenchmark.id;

  // Derive active payload, documents, and expected outcome
  const customParseState = useMemo(() => {
    if (!isCustomMode) return { parsed: null, error: null };
    try {
      const raw = JSON.parse(customJsonText);
      const parsed = parseCasePayload(raw);
      return { parsed, error: null };
    } catch (err) {
      return {
        parsed: null,
        error: err instanceof Error ? err.message : "Invalid JSON payload.",
      };
    }
  }, [isCustomMode, customJsonText]);

  const activePayload = useMemo(() => {
    if (isCustomMode && customParseState.parsed) {
      return {
        case_id: customParseState.parsed.caseId,
        question: customParseState.parsed.question,
        documents: customParseState.parsed.documents.map((doc) => ({
          id: doc.id,
          ...doc.metadata,
          text: doc.text,
        })),
      };
    }

    const docs = activeBenchmark.toggleVariant && !includeD14
      ? activeBenchmark.documents.filter((d) => d.id !== activeBenchmark.toggleVariant?.docId)
      : activeBenchmark.documents;

    return {
      case_id: activeBenchmark.id,
      question: activeBenchmark.question,
      documents: docs,
    };
  }, [isCustomMode, customParseState.parsed, activeBenchmark, includeD14]);

  const displayDocuments: DisplayDocument[] = useMemo(() => {
    if (isCustomMode) {
      if (!customParseState.parsed) return [];
      return customParseState.parsed.documents.map((d) => ({
        id: d.id,
        text: d.text,
        metadata: d.metadata,
      }));
    }
    return activePayload.documents.map((doc) => {
      const { id, text, ...rest } = doc as Record<string, unknown> & {
        id: string;
        text: string;
      };
      return { id, text, metadata: rest };
    });
  }, [isCustomMode, customParseState.parsed, activePayload.documents]);

  const expectedOutcome: ExpectedOutcome | null = useMemo(() => {
    if (isCustomMode) return null;
    if (activeBenchmark.toggleVariant) {
      return includeD14
        ? activeBenchmark.toggleVariant.expectedWith
        : activeBenchmark.toggleVariant.expectedWithout;
    }
    return activeBenchmark.expected;
  }, [isCustomMode, activeBenchmark, includeD14]);

  const activeResult = resultsByKey[stateKey] ?? null;
  const activeError = errorByKey[stateKey] ?? null;

  const activeScore: ScoreBreakdown | null = useMemo(() => {
    if (!activeResult || !expectedOutcome) return null;
    return computeAuditScore(
      { decision: activeResult.decision, evidence: activeResult.evidence },
      expectedOutcome,
      displayDocuments.map((d) => d.id)
    );
  }, [activeResult, expectedOutcome, displayDocuments]);

  const callAuditApi = useCallback(
    async (payload: {
      case_id?: string;
      question: string;
      documents: Array<Record<string, unknown>>;
    }): Promise<EvaluationResponse> => {
      const res = await fetch("/api/context-war?debug=true", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error ?? `HTTP ${res.status} error`);
      }
      return data as EvaluationResponse;
    },
    []
  );

  const handleRunSingle = useCallback(async () => {
    if (isCustomMode && customParseState.error) {
      setErrorByKey((prev) => ({
        ...prev,
        [stateKey]: customParseState.error ?? "Invalid JSON",
      }));
      return;
    }

    setIsEvaluating(true);
    setErrorByKey((prev) => {
      const next = { ...prev };
      delete next[stateKey];
      return next;
    });

    try {
      const bodyToSend = isCustomMode
        ? JSON.parse(customJsonText)
        : activePayload;
      const result = await callAuditApi(bodyToSend);
      setResultsByKey((prev) => ({ ...prev, [stateKey]: result }));
      setOutputTab("trace");
    } catch (err) {
      setErrorByKey((prev) => ({
        ...prev,
        [stateKey]:
          err instanceof Error ? err.message : "Failed to run evaluation.",
      }));
    } finally {
      setIsEvaluating(false);
    }
  }, [
    isCustomMode,
    customParseState.error,
    customJsonText,
    activePayload,
    stateKey,
    callAuditApi,
  ]);

  const handleRunAllBenchmarks = useCallback(async () => {
    setIsBatchRunning(true);
    setBatchProgress(0);
    setShowBatchPanel(true);

    const collected: BatchCaseResult[] = [];
    for (let i = 0; i < BENCHMARK_CASES.length; i++) {
      const bc = BENCHMARK_CASES[i];
      // For Case 6 in batch run, use its full (D14 included) version
      const payload = {
        case_id: bc.id,
        question: bc.question,
        documents: bc.documents,
      };
      const cacheKey = bc.toggleVariant ? `${bc.id}:with` : bc.id;
      const expected = bc.toggleVariant ? bc.toggleVariant.expectedWith : bc.expected;

      try {
        const res = await callAuditApi(payload);
        const score = computeAuditScore(
          { decision: res.decision, evidence: res.evidence },
          expected,
          bc.documents.map((d) => d.id)
        );
        setResultsByKey((prev) => ({ ...prev, [cacheKey]: res }));
        setErrorByKey((prev) => {
          const next = { ...prev };
          delete next[cacheKey];
          return next;
        });
        collected.push({
          caseId: bc.id,
          title: bc.shortTitle,
          response: res,
          score,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Request failed";
        setErrorByKey((prev) => ({ ...prev, [cacheKey]: msg }));
        collected.push({
          caseId: bc.id,
          title: bc.shortTitle,
          response: null,
          score: null,
          error: msg,
        });
      }

      setBatchProgress(i + 1);
      setBatchResults([...collected]);
    }

    setIsBatchRunning(false);
  }, [callAuditApi]);

  const batchTotalScore = useMemo(() => {
    if (!batchResults) return 0;
    const sum = batchResults.reduce(
      (acc, item) => acc + (item.score?.totalScore ?? 0),
      0
    );
    return Math.round(sum * 100) / 100;
  }, [batchResults]);

  const batchPercent = Math.round((batchTotalScore / 600) * 1000) / 10;

  const focusDocument = useCallback((docId: string) => {
    if (!docId || docId === "—") return;
    setHighlightedDocId(docId);
    const el = document.getElementById(`record-card-${docId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    setTimeout(() => {
      setHighlightedDocId((curr) => (curr === docId ? null : curr));
    }, 1500);
  }, []);

  const copyJson = async (key: string, value: unknown) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(value, null, 2));
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // ignore
    }
  };

  const verdictTheme = activeResult
    ? getVerdictTheme(activeResult.decision)
    : null;

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/85">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white shadow-sm">
              <Scale className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 truncate">
                  Context War
                </h1>
                <span className="hidden sm:inline-flex items-center rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-600">
                  Gemini 3.5 Flash-Lite
                </span>
              </div>
              <p className="text-[11px] text-slate-500 truncate">
                TPO Placement Eligibility Audit Engine
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Live endpoint badge */}
            <div
              className="hidden lg:inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-mono text-slate-700"
              title="Live API Endpoint Health"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  apiHealth === "ok"
                    ? "bg-emerald-500"
                    : apiHealth === "checking"
                    ? "bg-amber-400 animate-pulse"
                    : "bg-rose-500"
                }`}
              />
              <span className="font-semibold text-slate-900">POST</span>
              <span>/api/context-war</span>
            </div>

            {/* cURL modal button */}
            <button
              type="button"
              onClick={() => setCurlOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors"
            >
              <Terminal className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">cURL</span>
            </button>

            {/* Batch Evaluator button */}
            <button
              type="button"
              onClick={handleRunAllBenchmarks}
              disabled={isBatchRunning}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition-colors shadow-sm"
            >
              {isBatchRunning ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>
                    Running {batchProgress}/6…
                  </span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="hidden sm:inline">Run All 6 Benchmark Cases</span>
                  <span className="sm:hidden">Run All 6</span>
                  {batchResults && !isBatchRunning && (
                    <span className="ml-0.5 rounded bg-emerald-500/20 border border-emerald-400/30 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                      {batchTotalScore}/600
                    </span>
                  )}
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Expandable Batch Scorecard Banner */}
      {showBatchPanel && batchResults && (
        <div className="border-b border-slate-200 bg-slate-900 text-white">
          <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div className="flex items-center gap-2.5">
                <Award className="h-4 w-4 text-emerald-400" />
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                  Live Batch Benchmark Scorecard
                </span>
                <span className="rounded-full bg-emerald-500/20 border border-emerald-400/30 px-2.5 py-0.5 font-mono text-xs font-bold text-emerald-300">
                  {batchTotalScore} / 600 ({batchPercent}%)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowBatchPanel(false)}
                className="text-[11px] text-slate-400 hover:text-white transition-colors"
              >
                Hide scorecard
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {BENCHMARK_CASES.map((bc) => {
                const entry = batchResults.find((r) => r.caseId === bc.id);
                const score = entry?.score?.totalScore;
                const isPerfect = score === 100;
                return (
                  <button
                    key={bc.id}
                    type="button"
                    onClick={() => {
                      setIsCustomMode(false);
                      setActiveCaseId(bc.id);
                      if (bc.toggleVariant) setIncludeD14(true);
                    }}
                    className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                      entry?.error
                        ? "border-rose-500/40 bg-rose-950/40"
                        : isPerfect
                        ? "border-emerald-500/40 bg-emerald-950/40 hover:bg-emerald-950/60"
                        : entry
                        ? "border-amber-500/40 bg-amber-950/30 hover:bg-amber-950/50"
                        : "border-slate-700 bg-slate-800/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-[10px] text-slate-400">
                        #{bc.number}
                      </span>
                      {entry?.response ? (
                        <span
                          className={`font-mono text-[11px] font-bold ${
                            isPerfect ? "text-emerald-300" : "text-amber-300"
                          }`}
                        >
                          {score}/100
                        </span>
                      ) : entry?.error ? (
                        <span className="text-[10px] font-semibold text-rose-300">
                          ERR
                        </span>
                      ) : (
                        <Loader2 className="h-3 w-3 animate-spin text-slate-400" />
                      )}
                    </div>
                    <div className="mt-1 text-[11px] font-medium text-white truncate">
                      {bc.shortTitle}
                    </div>
                    {entry?.response && (
                      <div className="mt-0.5 font-mono text-[9px] text-slate-400 truncate">
                        {entry.response.decision} · [{entry.response.evidence.join(", ")}]
                      </div>
                    )}
                    {entry?.error && (
                      <div className="mt-0.5 text-[9px] text-rose-300 truncate">
                        {entry.error}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Main Two-Column Audit Workspace */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 sm:px-6 py-5">
        {/* Benchmark Tabs Strip */}
        <div className="mb-4 flex items-center gap-1.5 overflow-x-auto pb-1 audit-scroll">
          {BENCHMARK_CASES.map((bc) => {
            const isActive = !isCustomMode && activeCaseId === bc.id;
            const bcKey = bc.toggleVariant ? `${bc.id}:${includeD14 ? "with" : "without"}` : bc.id;
            const res = resultsByKey[bcKey];
            const exp = bc.toggleVariant
              ? includeD14
                ? bc.toggleVariant.expectedWith
                : bc.toggleVariant.expectedWithout
              : bc.expected;
            const sc = res
              ? computeAuditScore(
                  { decision: res.decision, evidence: res.evidence },
                  exp,
                  bc.documents.map((d) => d.id)
                )
              : null;

            return (
              <button
                key={bc.id}
                type="button"
                onClick={() => {
                  setIsCustomMode(false);
                  setActiveCaseId(bc.id);
                }}
                className={`shrink-0 inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-all ${
                  isActive
                    ? "border-slate-900 bg-slate-900 text-white shadow-sm"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                <span
                  className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded ${
                    isActive
                      ? "bg-white/15 text-white"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {bc.number}
                </span>
                <span>{bc.shortTitle}</span>
                {sc && (
                  <span
                    className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                      sc.totalScore === 100
                        ? isActive
                          ? "bg-emerald-500/25 text-emerald-200"
                          : "bg-emerald-100 text-emerald-800"
                        : isActive
                        ? "bg-amber-500/25 text-amber-200"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {sc.totalScore}
                  </span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setIsCustomMode(true)}
            className={`shrink-0 inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-all ${
              isCustomMode
                ? "border-indigo-600 bg-indigo-600 text-white shadow-sm"
                : "border-dashed border-slate-300 bg-white text-slate-700 hover:border-indigo-400 hover:text-indigo-700"
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            Custom JSON
          </button>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* LEFT COLUMN: Case Setup, Toggle / Custom Editor, Record Inspector */}
          <section className="xl:col-span-6 space-y-4">
            {isCustomMode ? (
              <div className="rounded-xl border border-slate-200 bg-white shadow-panel overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 bg-slate-50/70">
                  <div>
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                      Custom JSON Payload Editor
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Supports object arrays, record maps, or prefixed strings
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCustomJsonText(DEFAULT_CUSTOM_JSON)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset Sample
                  </button>
                </div>
                <div className="p-3">
                  <textarea
                    value={customJsonText}
                    onChange={(e) => setCustomJsonText(e.target.value)}
                    spellCheck={false}
                    className="audit-scroll w-full h-64 rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-[11.5px] leading-relaxed text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                  {customParseState.error ? (
                    <div className="mt-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
                      <strong>Parse Error:</strong> {customParseState.error}
                    </div>
                  ) : (
                    <div className="mt-2 flex items-center justify-between text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-1.5">
                      <span>
                        Valid payload parsed ({displayDocuments.length} record
                        {displayDocuments.length === 1 ? "" : "s"}).
                      </span>
                      <span className="font-mono text-[10px] text-emerald-800">
                        Ready to audit
                      </span>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white shadow-panel p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-600">
                        <Layers className="h-3 w-3" />
                        {activeBenchmark.category}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {displayDocuments.length} docs
                      </span>
                    </div>
                    <h2 className="text-sm font-bold text-slate-900">
                      {activeBenchmark.title}
                    </h2>
                  </div>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">
                  {activeBenchmark.description}
                </p>

                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-0.5">
                    Audit Question
                  </div>
                  <p className="text-sm font-semibold text-slate-900">
                    “{activeBenchmark.question}”
                  </p>
                </div>

                {/* Single-Fact Reversal Toggle (Case 6) */}
                {activeBenchmark.toggleVariant && (
                  <div
                    className={`rounded-lg border p-3.5 transition-colors ${
                      includeD14
                        ? "border-emerald-300 bg-emerald-50/70"
                        : "border-indigo-200 bg-indigo-50/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Zap
                            className={`h-3.5 w-3.5 ${
                              includeD14 ? "text-emerald-600" : "text-indigo-600"
                            }`}
                          />
                          <span className="text-xs font-bold text-slate-900">
                            {activeBenchmark.toggleVariant.label}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          {activeBenchmark.toggleVariant.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={includeD14}
                        onClick={() => setIncludeD14((v) => !v)}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                          includeD14 ? "bg-emerald-600" : "bg-slate-300"
                        }`}
                      >
                        <span
                          className={`inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow transition-transform ${
                            includeD14 ? "translate-x-[22px]" : "translate-x-[3px]"
                          }`}
                        />
                      </button>
                    </div>
                    <div className="mt-2 pt-2 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-600">
                        Active expectation:{" "}
                        <strong
                          className={
                            includeD14 ? "text-emerald-700" : "text-rose-700"
                          }
                        >
                          {expectedOutcome?.decision.toUpperCase()}
                        </strong>{" "}
                        with{" "}
                        <code className="font-mono font-semibold text-slate-800">
                          [{expectedOutcome?.evidence.join(", ")}]
                        </code>
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">
                        D14 is {includeD14 ? "INCLUDED" : "EXCLUDED"}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Record Packet Inspector */}
            <RecordInspector
              documents={displayDocuments}
              citedIds={activeResult?.evidence ?? []}
              classifications={activeResult?.debug?.document_classifications ?? []}
              highlightedDocId={highlightedDocId}
              hasEvaluated={Boolean(activeResult)}
              toggleDocId={
                !isCustomMode ? activeBenchmark.toggleVariant?.docId : undefined
              }
            />
          </section>

          {/* RIGHT COLUMN: Run CTA, Verdict Banner, Score Calculator, Audit Trace */}
          <section className="xl:col-span-6 space-y-4">
            {/* Run Action Bar */}
            <div className="rounded-xl border border-slate-200 bg-white shadow-panel p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-slate-900">
                  {isCustomMode
                    ? "Evaluate Custom Packet"
                    : `Audit Case #${activeBenchmark.number}: ${activeBenchmark.shortTitle}`}
                </div>
                <p className="text-[11px] text-slate-500">
                  Calls <code className="font-mono">POST /api/context-war?debug=true</code> with temperature 0
                </p>
              </div>
              <button
                type="button"
                onClick={handleRunSingle}
                disabled={isEvaluating || (isCustomMode && Boolean(customParseState.error))}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition-colors shadow-sm"
              >
                {isEvaluating ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Auditing Packet…
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" />
                    {activeResult ? "Re-run Audit" : "Run Eligibility Audit"}
                  </>
                )}
              </button>
            </div>

            {/* Error State */}
            {activeError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
                <div className="font-semibold flex items-center gap-1.5 mb-1">
                  <XCircle className="h-4 w-4 text-rose-600" />
                  Evaluation Failed
                </div>
                <p className="leading-relaxed">{activeError}</p>
                {activeError.includes("GEMINI_API_KEY") && (
                  <p className="mt-2 font-mono text-[11px] text-rose-700 bg-white/70 border border-rose-200 rounded px-2.5 py-1.5">
                    Add GEMINI_API_KEY=your_key to .env.local and restart the dev server.
                  </p>
                )}
              </div>
            )}

            {/* Evaluated Verdict & Trace */}
            {activeResult && verdictTheme ? (
              <>
                {/* Verdict Banner */}
                <div
                  className={`rounded-xl border p-4 shadow-panel ${verdictTheme.container}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      {verdictTheme.icon}
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-md px-2 py-0.5 font-mono text-xs font-bold tracking-wider ${verdictTheme.badge}`}
                          >
                            {verdictTheme.label}
                          </span>
                          {activeResult.debug?.model_used && (
                            <span className="rounded-full bg-white/80 border border-slate-200 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-700">
                              {activeResult.debug.model_used}
                              {activeResult.debug.fallback_used ? " (fallback)" : ""}
                            </span>
                          )}
                          {typeof activeResult.debug?.latency_ms === "number" && (
                            <span className="rounded-full bg-white/80 border border-slate-200 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-700">
                              {activeResult.debug.latency_ms} ms
                            </span>
                          )}
                        </div>
                        <p className={`mt-1.5 text-xs ${verdictTheme.sub}`}>
                          Minimal authoritative proof set selected — click any cited ID to locate it in the packet.
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Cited Evidence Chips */}
                  <div className="mt-3 pt-3 border-t border-black/10 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-600 mr-1">
                        Cited Proof:
                      </span>
                      {activeResult.evidence.map((id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => focusDocument(id)}
                          className={`font-mono text-xs font-bold px-2.5 py-1 rounded-md transition-colors shadow-sm ${verdictTheme.chip}`}
                        >
                          {id}
                        </button>
                      ))}
                    </div>
                    <span className="font-mono text-[11px] font-semibold text-slate-700 bg-white/80 border border-slate-200 rounded-md px-2 py-0.5">
                      {activeResult.evidence.length} / 5 max
                    </span>
                  </div>
                </div>

                {/* Live Hackathon Score Calculator */}
                {activeScore && expectedOutcome && (
                  <div className="rounded-xl border border-slate-200 bg-white shadow-panel p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                          Live Hackathon Score Calculator
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          Decision (40 pts) + Evidence F1 (60 pts max)
                        </p>
                      </div>
                      <div className="text-right">
                        <span
                          className={`font-mono text-2xl font-extrabold tracking-tight ${
                            activeScore.totalScore === 100
                              ? "text-emerald-600"
                              : activeScore.totalScore >= 60
                              ? "text-amber-600"
                              : "text-rose-600"
                          }`}
                        >
                          {activeScore.totalScore}
                        </span>
                        <span className="font-mono text-xs text-slate-400">
                          {" "}
                          / 100
                        </span>
                      </div>
                    </div>

                    {/* Visual Score Bars */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
                        <div className="flex items-center justify-between text-[11px] mb-1.5">
                          <span className="font-medium text-slate-600">
                            Decision Accuracy
                          </span>
                          <span
                            className={`font-mono font-bold ${
                              activeScore.decisionCorrect
                                ? "text-emerald-700"
                                : "text-rose-700"
                            }`}
                          >
                            {activeScore.decisionScore} / 40
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              activeScore.decisionCorrect
                                ? "bg-emerald-500 w-full"
                                : "bg-rose-500 w-0"
                            }`}
                          />
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
                        <div className="flex items-center justify-between text-[11px] mb-1.5">
                          <span className="font-medium text-slate-600">
                            Evidence F1 Score
                          </span>
                          <span
                            className={`font-mono font-bold ${
                              activeScore.evidenceScore === 60
                                ? "text-emerald-700"
                                : "text-amber-700"
                            }`}
                          >
                            {activeScore.evidenceScore} / 60
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              activeScore.evidenceScore === 60
                                ? "bg-emerald-500"
                                : "bg-amber-500"
                            }`}
                            style={{
                              width: `${Math.min(
                                100,
                                (activeScore.evidenceScore / 60) * 100
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="rounded-md bg-slate-50 border border-slate-200/80 px-3 py-2 text-[11px] font-mono text-slate-700 flex flex-wrap items-center justify-between gap-2">
                      <span>Formula: {activeScore.formulaText}</span>
                      <span className="text-slate-500">
                        Expected: [{expectedOutcome.evidence.join(", ")}]
                      </span>
                    </div>

                    {(activeScore.extraIds.length > 0 ||
                      activeScore.missedIds.length > 0) && (
                      <div className="flex flex-wrap gap-2 text-[11px]">
                        {activeScore.matchingIds.length > 0 && (
                          <span className="rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-emerald-700 font-mono">
                            Matched: {activeScore.matchingIds.join(", ")}
                          </span>
                        )}
                        {activeScore.extraIds.length > 0 && (
                          <span className="rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-amber-800 font-mono">
                            Extra (penalizes F1): {activeScore.extraIds.join(", ")}
                          </span>
                        )}
                        {activeScore.missedIds.length > 0 && (
                          <span className="rounded bg-rose-50 border border-rose-200 px-2 py-0.5 text-rose-700 font-mono">
                            Missed: {activeScore.missedIds.join(", ")}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Interactive F1 Citation Penalty Simulator */}
                {expectedOutcome && (
                  <F1PenaltySimulator
                    decision={activeResult.decision}
                    actualEvidence={activeResult.evidence}
                    expectedOutcome={expectedOutcome}
                    allDocs={displayDocuments.map((d) => ({
                      id: d.id,
                      label:
                        typeof d.metadata.title === "string"
                          ? d.metadata.title
                          : undefined,
                    }))}
                  />
                )}

                {/* Output Inspector Tabs */}
                <div className="rounded-xl border border-slate-200 bg-white shadow-panel overflow-hidden">
                  <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2 bg-slate-50/70">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setOutputTab("trace")}
                        className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                          outputTab === "trace"
                            ? "bg-slate-900 text-white"
                            : "text-slate-600 hover:bg-slate-200/70"
                        }`}
                      >
                        4-Stage Audit Trace
                      </button>
                      <button
                        type="button"
                        onClick={() => setOutputTab("strict_json")}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                          outputTab === "strict_json"
                            ? "bg-slate-900 text-white"
                            : "text-slate-600 hover:bg-slate-200/70"
                        }`}
                      >
                        <FileJson className="h-3.5 w-3.5" />
                        Strict Grader JSON
                      </button>
                      <button
                        type="button"
                        onClick={() => setOutputTab("debug_json")}
                        className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                          outputTab === "debug_json"
                            ? "bg-slate-900 text-white"
                            : "text-slate-600 hover:bg-slate-200/70"
                        }`}
                      >
                        Debug JSON
                      </button>
                    </div>
                  </div>

                  <div className="p-4">
                    {outputTab === "trace" && activeResult.debug?.audit_trace && (
                      <AuditTracePanel
                        trace={activeResult.debug.audit_trace}
                        guardrailNotes={activeResult.debug.guardrail_notes}
                        onSelectDocId={focusDocument}
                      />
                    )}

                    {outputTab === "strict_json" && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-[11px] text-slate-600">
                          <span>
                            Default response from{" "}
                            <code className="font-mono font-semibold">
                              POST /api/context-war
                            </code>{" "}
                            (zero extra top-level keys)
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              copyJson("strict", {
                                decision: activeResult.decision,
                                evidence: activeResult.evidence,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                          >
                            {copiedKey === "strict" ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-600" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                Copy
                              </>
                            )}
                          </button>
                        </div>
                        <pre className="rounded-lg bg-slate-950 p-4 font-mono text-xs leading-relaxed text-emerald-300 overflow-x-auto">
                          {JSON.stringify(
                            {
                              decision: activeResult.decision,
                              evidence: activeResult.evidence,
                            },
                            null,
                            2
                          )}
                        </pre>
                      </div>
                    )}

                    {outputTab === "debug_json" && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-[11px] text-slate-600">
                          <span>
                            Full response with{" "}
                            <code className="font-mono font-semibold">
                              ?debug=true
                            </code>
                          </span>
                          <button
                            type="button"
                            onClick={() => copyJson("debug", activeResult)}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                          >
                            {copiedKey === "debug" ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-600" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                Copy
                              </>
                            )}
                          </button>
                        </div>
                        <pre className="audit-scroll max-h-[420px] rounded-lg bg-slate-950 p-4 font-mono text-[11.5px] leading-relaxed text-slate-100 overflow-auto">
                          {JSON.stringify(activeResult, null, 2)}
                        </pre>
                      </div>
                    )}
                  </div>
                </div>
              </>
            ) : (
              /* Pre-Evaluation Empty State */
              <div className="rounded-xl border border-dashed border-slate-300 bg-white/80 p-8 text-center space-y-3">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-600 border border-slate-200">
                  <Scale className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Ready to Audit Record Packet
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                    Click <strong>Run Eligibility Audit</strong> to execute the 4-stage legal audit with Gemini, inspect superseded drafts and discarded rumors, and verify the F1 score.
                  </p>
                </div>
                {expectedOutcome && (
                  <div className="mx-auto max-w-lg rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-left text-[11px] text-slate-600 space-y-1">
                    <div className="font-semibold text-slate-800 uppercase tracking-wider text-[10px]">
                      Benchmark Ground Truth (for live scoring)
                    </div>
                    <p>
                      Expected Decision:{" "}
                      <code className="font-mono font-bold text-slate-900">
                        {expectedOutcome.decision}
                      </code>{" "}
                      · Minimal IDs:{" "}
                      <code className="font-mono font-bold text-slate-900">
                        [{expectedOutcome.evidence.join(", ")}]
                      </code>
                    </p>
                    <p className="text-slate-500 leading-relaxed">
                      {expectedOutcome.explanation}
                    </p>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white py-3 px-4 sm:px-6">
        <div className="mx-auto max-w-[1440px] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            Context War · Campus Placement Eligibility Audit Agent
          </span>
          <span className="font-mono">
            Scoring: 40 decision + 120 × match / (sub + exp) · Max 5 citations
          </span>
        </div>
      </footer>

      <CurlModal
        isOpen={curlOpen}
        onClose={() => setCurlOpen(false)}
        sampleQuestion={activePayload.question}
        sampleDocuments={activePayload.documents}
        caseId={activePayload.case_id}
      />
    </div>
  );
}
