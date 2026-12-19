"use client";

import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Scale,
  Filter,
  ClipboardCheck,
  Minimize2,
  ShieldAlert,
} from "lucide-react";
import type { AuditTrace } from "@/lib/types";

interface AuditTracePanelProps {
  trace: AuditTrace;
  guardrailNotes?: string[];
  onSelectDocId?: (docId: string) => void;
}

const STATUS_STYLES: Record<string, string> = {
  passed: "bg-emerald-50 text-emerald-700 border-emerald-200",
  failed: "bg-rose-50 text-rose-700 border-rose-200",
  missing: "bg-amber-50 text-amber-700 border-amber-200",
  conflicting: "bg-orange-50 text-orange-700 border-orange-200",
};

function StageSection({
  index,
  title,
  subtitle,
  icon,
  defaultOpen = true,
  children,
}: {
  index: string;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50/80 transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-700 border border-slate-200">
            {icon}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Stage {index}
              </span>
              <h4 className="text-xs font-semibold text-slate-900 truncate">
                {title}
              </h4>
            </div>
            <p className="text-[11px] text-slate-500 truncate">{subtitle}</p>
          </div>
        </div>
        {open ? (
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
        ) : (
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
        )}
      </button>
      {open && (
        <div className="border-t border-slate-100 px-4 py-3 text-xs text-slate-700 bg-slate-50/40">
          {children}
        </div>
      )}
    </div>
  );
}

export function AuditTracePanel({
  trace,
  guardrailNotes,
  onSelectDocId,
}: AuditTracePanelProps) {
  return (
    <div className="space-y-2.5">
      <StageSection
        index="1"
        title="Authority & Supersession Resolution"
        subtitle="Final policies replace drafts; official corrections replace originals; rumors discarded"
        icon={<Scale className="h-3.5 w-3.5" />}
        defaultOpen={true}
      >
        {trace.stage1_authority_supersession.length > 0 ? (
          <ul className="space-y-1.5 list-disc pl-4">
            {trace.stage1_authority_supersession.map((item, idx) => (
              <li key={idx} className="leading-relaxed text-slate-700">
                {item}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-slate-500 italic">No supersession notes returned.</p>
        )}
      </StageSection>

      <StageSection
        index="2"
        title="Drive & Student Isolation"
        subtitle="Filtered strictly to target student and company drive"
        icon={<Filter className="h-3.5 w-3.5" />}
        defaultOpen={false}
      >
        <p className="leading-relaxed text-slate-700">
          {trace.stage2_drive_student_isolation || "No isolation notes returned."}
        </p>
      </StageSection>

      <StageSection
        index="3"
        title="Criterion-by-Criterion Evaluation"
        subtitle={`${trace.stage3_criteria_evaluation.length} mandatory rule(s) audited`}
        icon={<ClipboardCheck className="h-3.5 w-3.5" />}
        defaultOpen={true}
      >
        {trace.stage3_criteria_evaluation.length > 0 ? (
          <div className="overflow-x-auto -mx-1 px-1">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-1.5 pr-2 font-medium">Criterion</th>
                  <th className="py-1.5 px-2 font-medium">Policy</th>
                  <th className="py-1.5 px-2 font-medium">Evidence</th>
                  <th className="py-1.5 px-2 font-medium">Status</th>
                  <th className="py-1.5 pl-2 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {trace.stage3_criteria_evaluation.map((row, idx) => (
                  <tr key={idx} className="align-top">
                    <td className="py-2 pr-2 font-medium text-slate-900">
                      {row.criterion}
                    </td>
                    <td className="py-2 px-2">
                      <button
                        type="button"
                        onClick={() => onSelectDocId?.(row.policy_ref)}
                        className="font-mono text-[10px] rounded bg-slate-100 px-1.5 py-0.5 text-slate-700 hover:bg-slate-200"
                      >
                        {row.policy_ref}
                      </button>
                    </td>
                    <td className="py-2 px-2">
                      <button
                        type="button"
                        onClick={() => onSelectDocId?.(row.student_evidence_ref)}
                        className="font-mono text-[10px] rounded bg-slate-100 px-1.5 py-0.5 text-slate-700 hover:bg-slate-200"
                      >
                        {row.student_evidence_ref}
                      </button>
                    </td>
                    <td className="py-2 px-2">
                      <span
                        className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                          STATUS_STYLES[row.status] ?? STATUS_STYLES.missing
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="py-2 pl-2 text-slate-600 leading-relaxed">
                      {row.notes}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-slate-500 italic">No criteria table returned.</p>
        )}
      </StageSection>

      <StageSection
        index="4"
        title="Minimal Proof Set Minimizer"
        subtitle="F1 precision optimization — smallest authoritative set (1–5 IDs)"
        icon={<Minimize2 className="h-3.5 w-3.5" />}
        defaultOpen={true}
      >
        <p className="leading-relaxed text-slate-700">
          {trace.stage4_minimizer_reasoning || "No minimization notes returned."}
        </p>
      </StageSection>

      {guardrailNotes && guardrailNotes.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-[11px] text-amber-900">
          <div className="flex items-center gap-1.5 font-semibold mb-1">
            <ShieldAlert className="h-3.5 w-3.5" />
            Deterministic Guardrail Adjustments
          </div>
          <ul className="list-disc pl-4 space-y-0.5">
            {guardrailNotes.map((note, idx) => (
              <li key={idx}>{note}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
