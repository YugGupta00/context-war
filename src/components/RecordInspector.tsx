"use client";

import { useState, useMemo } from "react";
import { Search, ChevronDown, ChevronUp, ShieldCheck, Ban, EyeOff } from "lucide-react";
import type { DocumentClassification } from "@/lib/types";

export interface DisplayDocument {
  id: string;
  text: string;
  metadata: Record<string, unknown>;
}

interface RecordInspectorProps {
  documents: DisplayDocument[];
  citedIds: string[];
  classifications: DocumentClassification[];
  highlightedDocId: string | null;
  hasEvaluated: boolean;
  toggleDocId?: string;
}

type FilterMode = "all" | "cited" | "superseded" | "ignored";

type VisualBucket = "cited" | "superseded" | "ignored" | "neutral";

function getBucket(
  docId: string,
  citedSet: Set<string>,
  roleMap: Map<string, DocumentClassification["role"]>,
  hasEvaluated: boolean
): VisualBucket {
  if (!hasEvaluated) return "neutral";
  if (citedSet.has(docId)) return "cited";
  const role = roleMap.get(docId);
  if (role === "superseded_draft" || role === "superseded_student_record") {
    return "superseded";
  }
  return "ignored";
}

export function RecordInspector({
  documents,
  citedIds,
  classifications,
  highlightedDocId,
  hasEvaluated,
  toggleDocId,
}: RecordInspectorProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterMode>("all");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const citedSet = useMemo(() => new Set(citedIds), [citedIds]);
  const classificationMap = useMemo(() => {
    const map = new Map<string, DocumentClassification>();
    for (const c of classifications) {
      map.set(c.id, c);
    }
    return map;
  }, [classifications]);

  const roleMap = useMemo(() => {
    const map = new Map<string, DocumentClassification["role"]>();
    for (const c of classifications) {
      map.set(c.id, c.role);
    }
    return map;
  }, [classifications]);

  const counts = useMemo(() => {
    let cited = 0;
    let superseded = 0;
    let ignored = 0;
    for (const doc of documents) {
      const bucket = getBucket(doc.id, citedSet, roleMap, hasEvaluated);
      if (bucket === "cited") cited += 1;
      else if (bucket === "superseded") superseded += 1;
      else if (bucket === "ignored") ignored += 1;
    }
    return { all: documents.length, cited, superseded, ignored };
  }, [documents, citedSet, roleMap, hasEvaluated]);

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((doc) => {
      const bucket = getBucket(doc.id, citedSet, roleMap, hasEvaluated);
      if (filter !== "all" && bucket !== filter) return false;
      if (!q) return true;
      const metaText = JSON.stringify(doc.metadata).toLowerCase();
      return (
        doc.id.toLowerCase().includes(q) ||
        doc.text.toLowerCase().includes(q) ||
        metaText.includes(q)
      );
    });
  }, [documents, search, filter, citedSet, roleMap, hasEvaluated]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-panel overflow-hidden">
      <div className="border-b border-slate-200 px-4 py-3 bg-slate-50/70">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
              Record Packet Inspector
            </h3>
            <p className="text-[11px] text-slate-500">
              {documents.length} record{documents.length === 1 ? "" : "s"} in active audit packet
            </p>
          </div>
          <div className="relative w-44">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter ID or text…"
              className="w-full rounded-md border border-slate-200 bg-white pl-8 pr-2.5 py-1 text-xs text-slate-800 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
            />
          </div>
        </div>

        {hasEvaluated && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: "all", label: `All (${counts.all})` },
                { key: "cited", label: `Cited (${counts.cited})` },
                { key: "superseded", label: `Superseded (${counts.superseded})` },
                { key: "ignored", label: `Ignored (${counts.ignored})` },
              ] as Array<{ key: FilterMode; label: string }>
            ).map((pill) => (
              <button
                key={pill.key}
                type="button"
                onClick={() => setFilter(pill.key)}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors border ${
                  filter === pill.key
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="audit-scroll max-h-[540px] overflow-y-auto p-3 space-y-2">
        {filteredDocs.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            No records match your current filter.
          </div>
        ) : (
          filteredDocs.map((doc) => {
            const bucket = getBucket(doc.id, citedSet, roleMap, hasEvaluated);
            const cls = classificationMap.get(doc.id);
            const isHighlighted = highlightedDocId === doc.id;
            const isExpanded = Boolean(expandedIds[doc.id]);
            const isToggleTarget = toggleDocId === doc.id;

            const title =
              typeof doc.metadata.title === "string" ? doc.metadata.title : undefined;
            const source =
              typeof doc.metadata.source === "string" ? doc.metadata.source : undefined;
            const date =
              typeof doc.metadata.date === "string"
                ? doc.metadata.date
                : typeof doc.metadata.timestamp === "string"
                ? doc.metadata.timestamp
                : undefined;

            const metaEntries = Object.entries(doc.metadata).filter(
              ([k]) => k !== "title" && k !== "source" && k !== "date"
            );

            let cardStyle =
              "border-slate-200 bg-white hover:border-slate-300";
            if (bucket === "cited") {
              cardStyle =
                "border-emerald-500 bg-emerald-50/40 ring-1 ring-emerald-500/20";
            } else if (bucket === "superseded") {
              cardStyle =
                "border-slate-200 bg-slate-50 opacity-75";
            } else if (bucket === "ignored") {
              cardStyle =
                "border-slate-200/80 bg-slate-50/50 opacity-60 hover:opacity-85";
            }

            return (
              <div
                key={doc.id}
                id={`record-card-${doc.id}`}
                className={`rounded-lg border p-3 transition-all ${cardStyle} ${
                  isHighlighted ? "highlight-pulse ring-2 ring-emerald-500" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span
                      className={`font-mono text-[11px] font-bold px-1.5 py-0.5 rounded ${
                        bucket === "cited"
                          ? "bg-emerald-600 text-white"
                          : bucket === "superseded"
                          ? "bg-slate-200 text-slate-500 line-through"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {doc.id}
                    </span>

                    {bucket === "cited" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-800">
                        <ShieldCheck className="h-3 w-3" />
                        CITED PROOF
                      </span>
                    )}

                    {bucket === "superseded" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 border border-slate-300 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 line-through">
                        <Ban className="h-3 w-3" />
                        SUPERSEDED
                      </span>
                    )}

                    {bucket === "ignored" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        <EyeOff className="h-3 w-3" />
                        IGNORED
                      </span>
                    )}

                    {isToggleTarget && (
                      <span className="inline-flex items-center rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                        Reversal Fact
                      </span>
                    )}

                    {title && (
                      <span
                        className={`text-xs font-medium truncate ${
                          bucket === "superseded"
                            ? "line-through text-slate-500"
                            : "text-slate-900"
                        }`}
                      >
                        {title}
                      </span>
                    )}
                  </div>

                  {metaEntries.length > 0 || cls ? (
                    <button
                      type="button"
                      onClick={() => toggleExpand(doc.id)}
                      className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                      title="Toggle metadata & classification"
                    >
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  ) : null}
                </div>

                {(source || date) && (
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500">
                    {source && <span>{source}</span>}
                    {source && date && <span>·</span>}
                    {date && <span className="font-mono">{date}</span>}
                  </div>
                )}

                <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                  {doc.text}
                </p>

                {hasEvaluated && cls && (
                  <div className="mt-2 pt-1.5 border-t border-slate-200/70 flex items-center justify-between gap-2 text-[10px] text-slate-500">
                    <span className="font-medium text-slate-600">
                      {cls.label}
                    </span>
                    <span className="truncate max-w-[65%]" title={cls.reason}>
                      {cls.reason}
                    </span>
                  </div>
                )}

                {isExpanded && (
                  <div className="mt-2 rounded-md bg-slate-100/80 border border-slate-200/80 p-2 text-[10px] space-y-1">
                    {cls && (
                      <div className="text-slate-700">
                        <span className="font-semibold">Audit Role:</span>{" "}
                        <code className="font-mono">{cls.role}</code> — {cls.reason}
                      </div>
                    )}
                    {metaEntries.map(([k, v]) => (
                      <div key={k} className="text-slate-600">
                        <span className="font-mono font-semibold text-slate-700">
                          {k}:
                        </span>{" "}
                        {typeof v === "string" ? v : JSON.stringify(v)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
