import type { NormalizedDocument, ParsedCase } from "./types";

export class InputValidationError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "InputValidationError";
    this.status = status;
  }
}

const KNOWN_TEXT_KEYS = new Set(["text", "content", "body"]);
const KNOWN_ID_KEYS = new Set(["id", "doc_id", "record_id"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readFirstString(
  obj: Record<string, unknown>,
  keys: string[]
): string | undefined {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
    if (typeof val === "number" && Number.isFinite(val)) {
      return String(val);
    }
  }
  return undefined;
}

function extractMetadata(
  obj: Record<string, unknown>
): Record<string, unknown> {
  const metadata: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (KNOWN_ID_KEYS.has(key) || KNOWN_TEXT_KEYS.has(key)) continue;
    if (value !== undefined && value !== null && value !== "") {
      metadata[key] = value;
    }
  }
  return metadata;
}

function normalizeObjectDocument(
  obj: Record<string, unknown>,
  fallbackId: string
): NormalizedDocument {
  const id =
    readFirstString(obj, ["id", "doc_id", "record_id"]) ?? fallbackId;

  const text =
    readFirstString(obj, ["text", "content", "body"]) ??
    (typeof obj.summary === "string" ? obj.summary.trim() : "");

  if (!text) {
    throw new InputValidationError(
      `Document "${id}" is missing text content (expected one of: text, content, body).`
    );
  }

  const metadata = extractMetadata(obj);

  return {
    id,
    text,
    title: typeof obj.title === "string" ? obj.title : undefined,
    source: typeof obj.source === "string" ? obj.source : undefined,
    type: typeof obj.type === "string" ? obj.type : undefined,
    date: typeof obj.date === "string" ? obj.date : undefined,
    timestamp: typeof obj.timestamp === "string" ? obj.timestamp : undefined,
    author: typeof obj.author === "string" ? obj.author : undefined,
    metadata,
  };
}

function normalizePrefixedString(
  entry: string,
  index: number
): NormalizedDocument {
  const trimmed = entry.trim();
  if (!trimmed) {
    throw new InputValidationError(`Document at index ${index} is empty.`);
  }

  // Matches formats like: "D1: text...", "DOC_2 - text...", "R3 | text...", "D4 — text..."
  const match = trimmed.match(
    /^([A-Za-z0-9][A-Za-z0-9_.-]{0,24})\s*(?::|\s[-–—|]\s)\s*([\s\S]+)$/
  );

  if (match && match[1] && match[2]) {
    return {
      id: match[1].trim(),
      text: match[2].trim(),
      metadata: {},
    };
  }

  return {
    id: `D${index + 1}`,
    text: trimmed,
    metadata: {},
  };
}

export function parseCasePayload(body: unknown): ParsedCase {
  if (!isPlainObject(body)) {
    throw new InputValidationError(
      "Request body must be a JSON object containing a question and documents."
    );
  }

  const caseId = readFirstString(body, ["case_id", "caseId", "id"]);
  const question = readFirstString(body, ["question", "query", "prompt"]);

  if (!question) {
    throw new InputValidationError(
      'Missing required question field (accepted keys: "question", "query", "prompt").'
    );
  }

  const rawDocs = body.documents ?? body.records ?? body.docs;
  if (rawDocs === undefined || rawDocs === null) {
    throw new InputValidationError(
      'Missing required documents field (accepted keys: "documents", "records", "docs").'
    );
  }

  let documents: NormalizedDocument[] = [];

  if (Array.isArray(rawDocs)) {
    if (rawDocs.length === 0) {
      throw new InputValidationError("Documents array must not be empty.");
    }

    documents = rawDocs.map((item, idx) => {
      const fallbackId = `D${idx + 1}`;
      if (typeof item === "string") {
        return normalizePrefixedString(item, idx);
      }
      if (isPlainObject(item)) {
        return normalizeObjectDocument(item, fallbackId);
      }
      throw new InputValidationError(
        `Invalid document entry at index ${idx}. Expected an object or prefixed string.`
      );
    });
  } else if (isPlainObject(rawDocs)) {
    const entries = Object.entries(rawDocs);
    if (entries.length === 0) {
      throw new InputValidationError("Documents map must not be empty.");
    }

    documents = entries.map(([key, value]) => {
      const id = key.trim();
      if (typeof value === "string") {
        const text = value.trim();
        if (!text) {
          throw new InputValidationError(`Document "${id}" has empty text.`);
        }
        return { id, text, metadata: {} };
      }
      if (isPlainObject(value)) {
        return normalizeObjectDocument({ ...value, id }, id);
      }
      throw new InputValidationError(
        `Invalid document value for key "${id}". Expected a string or object.`
      );
    });
  } else {
    throw new InputValidationError(
      "Documents must be an array of objects, an array of prefixed strings, or a record map."
    );
  }

  // Trim and merge duplicate input IDs instead of rejecting with HTTP 400
  const mergedDocuments = mergeDuplicateDocuments(documents);

  return {
    caseId,
    question,
    documents: mergedDocuments,
  };
}

function formatEntryMetaInline(metadata: Record<string, unknown>): string {
  const parts = Object.entries(metadata).map(
    ([k, v]) => `${k}: ${formatMetaValue(v)}`
  );
  return parts.length > 0 ? ` | ${parts.join(", ")}` : "";
}

function mergeDuplicateDocuments(
  documents: NormalizedDocument[]
): NormalizedDocument[] {
  const grouped = new Map<string, NormalizedDocument[]>();

  for (const doc of documents) {
    const cleanId = doc.id.trim();
    const normalized: NormalizedDocument = { ...doc, id: cleanId };
    const existing = grouped.get(cleanId);
    if (!existing) {
      grouped.set(cleanId, [normalized]);
      continue;
    }

    // Silently skip identical duplicates (same text + same metadata)
    const isExactCopy = existing.some(
      (prev) =>
        prev.text === normalized.text &&
        JSON.stringify(prev.metadata) === JSON.stringify(normalized.metadata)
    );
    if (!isExactCopy) {
      existing.push(normalized);
    }
  }

  const merged: NormalizedDocument[] = [];
  for (const [id, entries] of Array.from(grouped.entries())) {
    if (entries.length === 1) {
      merged.push(entries[0]);
      continue;
    }

    const mergedText = entries
      .map(
        (entry, idx) =>
          `[Entry ${idx + 1}${formatEntryMetaInline(entry.metadata)}]\n${entry.text}`
      )
      .join("\n\n");

    const latest = entries[entries.length - 1];
    merged.push({
      id,
      text: mergedText,
      title: latest.title ?? entries[0].title,
      source: latest.source ?? entries[0].source,
      type: latest.type ?? entries[0].type,
      date: latest.date ?? entries[0].date,
      timestamp: latest.timestamp ?? entries[0].timestamp,
      author: latest.author ?? entries[0].author,
      metadata: {
        ...entries[0].metadata,
        ...latest.metadata,
        merged_duplicate_entries: entries.length,
        note: "Multiple distinct input records shared this ID; all entries are preserved in input order.",
      },
    });
  }

  return merged;
}

function formatMetaValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function serializeDocumentForPrompt(doc: NormalizedDocument): string {
  const lines: string[] = [`[ID: ${doc.id}]`];

  const entries = Object.entries(doc.metadata);
  if (entries.length > 0) {
    for (const [key, value] of entries) {
      lines.push(`${key}: ${formatMetaValue(value)}`);
    }
  }

  lines.push(`content: ${doc.text}`);
  return lines.join("\n");
}
