import type { EvaluationResult, ExpectedOutcome, ScoreBreakdown } from "./types";

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeAuditScore(
  submitted: EvaluationResult,
  expected: ExpectedOutcome,
  validDocIds: string[]
): ScoreBreakdown {
  const validSet = new Set(validDocIds);
  const decisionCorrect = submitted.decision === expected.decision;
  const decisionScore = decisionCorrect ? 40 : 0;

  const submittedIds = submitted.evidence;
  const expectedIds = expected.evidence;

  const hasDuplicates = new Set(submittedIds).size !== submittedIds.length;
  const unknownIds = submittedIds.filter((id) => !validSet.has(id));

  let evidenceValid = true;
  let invalidReason: string | undefined;

  if (submittedIds.length === 0) {
    evidenceValid = false;
    invalidReason = "Evidence array is empty (0 pts).";
  } else if (submittedIds.length > 5) {
    evidenceValid = false;
    invalidReason = `Submitted ${submittedIds.length} IDs (exceeds max 5; 0 pts).`;
  } else if (hasDuplicates) {
    evidenceValid = false;
    invalidReason = "Duplicate evidence IDs detected (0 pts).";
  } else if (unknownIds.length > 0) {
    evidenceValid = false;
    invalidReason = `Unknown ID(s): ${unknownIds.join(", ")} (0 pts).`;
  }

  const expectedSet = new Set(expectedIds);
  const submittedSet = new Set(submittedIds);

  const matchingIds = submittedIds.filter((id) => expectedSet.has(id));
  const extraIds = submittedIds.filter((id) => !expectedSet.has(id));
  const missedIds = expectedIds.filter((id) => !submittedSet.has(id));

  const denominator = submittedIds.length + expectedIds.length;
  const rawEvidenceScore =
    evidenceValid && denominator > 0
      ? (120 * matchingIds.length) / denominator
      : 0;

  const evidenceScore = round2(rawEvidenceScore);
  const totalScore = round2(decisionScore + evidenceScore);

  const formulaText = evidenceValid
    ? `120 × ${matchingIds.length} / (${submittedIds.length} + ${expectedIds.length}) = ${evidenceScore}`
    : invalidReason ?? "0";

  return {
    decisionCorrect,
    decisionScore,
    evidenceValid,
    invalidReason,
    matchingIds,
    missedIds,
    extraIds,
    submittedCount: submittedIds.length,
    expectedCount: expectedIds.length,
    evidenceScore,
    totalScore,
    formulaText,
  };
}
