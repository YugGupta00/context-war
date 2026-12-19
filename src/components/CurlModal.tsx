"use client";

import { useState, useEffect } from "react";
import { X, Copy, Check, Terminal } from "lucide-react";

interface CurlModalProps {
  isOpen: boolean;
  onClose: () => void;
  sampleQuestion: string;
  sampleDocuments: Array<Record<string, unknown>>;
  caseId?: string;
}

type TabKey = "grader" | "debug" | "health";

export function CurlModal({
  isOpen,
  onClose,
  sampleQuestion,
  sampleDocuments,
  caseId,
}: CurlModalProps) {
  const [tab, setTab] = useState<TabKey>("grader");
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("http://localhost:3000");

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const previewDocs = sampleDocuments.slice(0, 6);
  const payload = JSON.stringify(
    {
      ...(caseId ? { case_id: caseId } : {}),
      question: sampleQuestion,
      documents: previewDocs,
    },
    null,
    2
  );

  const escapedPayload = payload.replace(/'/g, "'\\''");

  const snippets: Record<TabKey, { label: string; description: string; command: string }> = {
    grader: {
      label: "POST (Strict Grader)",
      description:
        'Returns ONLY { "decision", "evidence" } with zero extra top-level keys.',
      command: `curl -X POST "${origin}/api/context-war" \\\n  -H "Content-Type: application/json" \\\n  -d '${escapedPayload}'`,
    },
    debug: {
      label: "POST (?debug=true)",
      description:
        "Returns decision, evidence, and full 4-stage audit_trace + document_classifications.",
      command: `curl -X POST "${origin}/api/context-war?debug=true" \\\n  -H "Content-Type: application/json" \\\n  -d '${escapedPayload}'`,
    },
    health: {
      label: "GET (Health Check)",
      description:
        "Health probe with permissive CORS headers for automated graders.",
      command: `curl -i "${origin}/api/context-war"`,
    },
  };

  const active = snippets[tab];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(active.command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-elevated overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Terminal className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                API Request Inspector (cURL)
              </h2>
              <p className="text-xs text-slate-500">
                Origin: <code className="font-mono text-slate-700">{origin}</code> · CORS enabled · OPTIONS supported
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 transition-colors"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 pt-4">
          <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
            {(Object.keys(snippets) as TabKey[]).map((key) => (
              <button
                key={key}
                onClick={() => {
                  setTab(key);
                  setCopied(false);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  tab === key
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {snippets[key].label}
              </button>
            ))}
          </div>

          <p className="mt-3 text-xs text-slate-600">{active.description}</p>
          {sampleDocuments.length > 6 && tab !== "health" && (
            <p className="mt-1 text-[11px] text-amber-700">
              Preview truncated to first 6 of {sampleDocuments.length} records for readability.
            </p>
          )}
        </div>

        <div className="relative m-5 mt-3 rounded-lg bg-slate-950 border border-slate-800">
          <button
            onClick={handleCopy}
            className="absolute right-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/90 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700 transition-colors"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy cURL
              </>
            )}
          </button>
          <pre className="audit-scroll max-h-80 overflow-auto p-4 pr-28 text-[12px] leading-relaxed font-mono text-slate-100">
            <code>{active.command}</code>
          </pre>
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 text-[11px] text-slate-500">
          <span>
            Accepts <code className="font-mono text-slate-700">documents</code> /{" "}
            <code className="font-mono text-slate-700">records</code> /{" "}
            <code className="font-mono text-slate-700">docs</code> (objects, map, or prefixed strings)
          </span>
          <button
            onClick={onClose}
            className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
