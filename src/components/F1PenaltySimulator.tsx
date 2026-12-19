"use client";

import { useState, useMemo, useEffect } from "react";
import { RotateCcw, SlidersHorizontal, TrendingDown, AlertCircle } from "lucide-react";
import { computeAuditScore } from "@/lib/scoring";
import type { Decision, ExpectedOutcome } from "@/lib/types";

interface F1PenaltySimulatorProps {
  decision: Decision;
  actualEvidence: string[];
  expectedOutcome: ExpectedOutcome;
  allDocs: Array<{ id: string; label?: string }>;
}

export function F1PenaltySimulator({
  decision,
  actualEvidence,
  expectedOutcome,
  allDocs,
}: F1PenaltySimulatorProps) {
  const [simulatedIds, setSimulatedIds] = useState<string[]>(actualEvidence);
  const [showAllDocs, setShowAllDocs] = useState(false);

  // Sync whenever user switches cases or re-runs audit
  useEffect(() => {
    setSimulatedIds(actualEvidence);
    setShowAllDocs(false);
  }, [actualEvidence]);

  const validDocIds = useMemo(() => allDocs.map((d) => d.id), [allDocs]);

  const actualScore = useMemo(
    () =>
      computeAuditScore(
        { decision, evidence: actualEvidence },
        expectedOutcome,
        validDocIds
      ),
    [decision, actualEvidence, expectedOutcome, validDocIds]
  );

  const simScore = useMemo(
    () =>
      computeAuditScore(
        { decision, evidence: simulatedIds },
        expectedOutcome,
        validDocIds
      ),
    [decision, simulatedIds, expectedOutcome, validDocIds]
  );

  const delta = Math.round((simScore.totalScore - actualScore.totalScore) * 100) / 100;
  const isModified =
    simulatedIds.length !== actualEvidence.length ||
    simulatedIds.some((id) => !actualEvidence.includes(id));

  const visibleDocs = useMemo(() => {
    if (showAllDocs || allDocs.length <= 10) return allDocs;
    const priority = new Set([...expectedOutcome.evidence, ...actualEvidence, ...simulatedIds]);
    const prioritized = allDocs.filter((d) => priority.has(d.id));
    const extras = allDocs.filter((d) => !priority.has(d.id)).slice(0, 5);
    return [...prioritized, ...extras];
  }, [allDocs, showAllDocs, expectedOutcome.evidence, actualEvidence, simulatedIds]);

  const hiddenCount = allDocs.length - visibleDocs.length;

  const toggleId = (id: string) => {
    setSimulatedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-panel p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-indigo-50 text-indigo-600 border border-indigo-200 mt-0.5">
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-800">
              Why Minimal Citations Matter (Live F1 Score Simulator)
            </h3>
            <p className="text-[11px] text-slate-500">
              Toggle any record ID on/off to see how over-citing or omitting proof impacts the exact score.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSimulatedIds(actualEvidence)}
          disabled={!isModified}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40"
        >
          <RotateCcw className="h-3 w-3" />
          Reset
        </button>
      </div>

      {/* Interactive Toggle Chips */}
      <div className="flex flex-wrap gap-1.5">
        {visibleDocs.map((doc) => {
          const isSelected = simulatedIds.includes(doc.id);
          const isExpected = expectedOutcome.evidence.includes(doc.id);
          return (
            <button
              key={doc.id}
              type="button"
              onClick={() => toggleId(doc.id)}
              title={
                doc.label
                  ? `${doc.id}: ${doc.label}${isExpected ? " (Required proof)" : " (Distractor/Extra)"}`
                  : doc.id
              }
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[11px] font-semibold transition-all ${
                isSelected
                  ? isExpected
                    ? "border-emerald-500 bg-emerald-600 text-white shadow-sm"
                    : "border-amber-500 bg-amber-500 text-white shadow-sm"
                  : isExpected
                  ? "border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100"
                  : "border-slate-200 bg-slate-50 text-slate-500 hover:border-slate-300 hover:text-slate-700"
              }`}
            >
              <span>{doc.id}</span>
              <span className="text-[9px] font-sans font-medium opacity-85">
                {isSelected
                  ? isExpected
                    ? "✓"
                    : "+extra"
                  : isExpected
                  ? "missed"
                  : "off"}
              </span>
            </button>
          );
        })}

        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={() => setShowAllDocs(true)}
            className="rounded-md border border-dashed border-slate-300 bg-white px-2 py-1 text-[10px] font-medium text-slate-600 hover:bg-slate-50"
          >
            +{hiddenCount} more docs
          </button>
        )}
      </div>

      {/* Live Comparison Strip */}
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5 text-[11px]">
          <div className="font-mono text-slate-700">
            Simulated: <span className="font-semibold">[{simulatedIds.join(", ")}]</span>{" "}
            <span className="text-slate-400">({simulatedIds.length}/5 max)</span>
          </div>
          <div className="font-mono text-[10.5px] text-slate-500">
            {simScore.formulaText}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="text-right">
            <div className="flex items-baseline gap-1 font-mono">
              <span
                className={`text-lg font-extrabold ${
                  simScore.totalScore === 100
                    ? "text-emerald-600"
                    : simScore.totalScore >= 60
                    ? "text-amber-600"
                    : "text-rose-600"
                }`}
              >
                {simScore.totalScore}
              </span>
              <span className="text-[11px] text-slate-400">/100</span>
            </div>
            {isModified && delta !== 0 && (
              <div
                className={`inline-flex items-center gap-0.5 font-mono text-[10px] font-bold ${
                  delta < 0 ? "text-rose-600" : "text-emerald-600"
                }`}
              >
                <TrendingDown className={`h-3 w-3 ${delta > 0 ? "rotate-180" : ""}`} />
                {delta > 0 ? `+${delta}` : delta} pts vs actual
              </div>
            )}
          </div>
        </div>
      </div>

      {!simScore.evidenceValid && (
        <div className="flex items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{simScore.invalidReason}</span>
        </div>
      )}
    </div>
  );
}
