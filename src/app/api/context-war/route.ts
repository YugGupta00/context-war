import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { evaluateCase, MissingApiKeyError } from "@/lib/evaluator";
import { InputValidationError, parseCasePayload } from "@/lib/parser";
import type { EvaluationResponse, ParsedCase } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_CACHE_ENTRIES = 200;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-Requested-With, Cache-Control",
  "Access-Control-Expose-Headers": "X-Context-War-Cache",
};

// Lightweight in-memory LRU cache (persists across warm serverless invocations)
const responseCache = new Map<string, EvaluationResponse>();

function computeCacheKey(parsedCase: ParsedCase, includeDebug: boolean): string {
  const canonical = {
    q: parsedCase.question.trim().replace(/\s+/g, " "),
    d: parsedCase.documents.map((doc) => ({
      id: doc.id,
      text: doc.text,
      meta: Object.keys(doc.metadata)
        .sort()
        .reduce<Record<string, unknown>>((acc, key) => {
          acc[key] = doc.metadata[key];
          return acc;
        }, {}),
    })),
    debug: includeDebug,
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

function lruGet(key: string): EvaluationResponse | undefined {
  const hit = responseCache.get(key);
  if (!hit) return undefined;
  // Move to most-recently-used position
  responseCache.delete(key);
  responseCache.set(key, hit);
  return hit;
}

function lruSet(key: string, value: EvaluationResponse): void {
  if (responseCache.has(key)) {
    responseCache.delete(key);
  } else if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey !== undefined) {
      responseCache.delete(oldestKey);
    }
  }
  responseCache.set(key, value);
}

function jsonWithCors(
  data: unknown,
  init?: { status?: number; cacheHeader?: "HIT" | "MISS" | "BYPASS" }
) {
  const headers: Record<string, string> = { ...CORS_HEADERS };
  if (init?.cacheHeader) {
    headers["X-Context-War-Cache"] = init.cacheHeader;
  }
  return NextResponse.json(data, {
    status: init?.status ?? 200,
    headers,
  });
}

function formatResponse(result: EvaluationResponse, includeDebug: boolean) {
  if (includeDebug) {
    return {
      decision: result.decision,
      evidence: result.evidence,
      debug: result.debug,
    };
  }
  // STRICT GRADER RESPONSE: ONLY { decision, evidence }
  return {
    decision: result.decision,
    evidence: result.evidence,
  };
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
}

export async function GET() {
  return jsonWithCors({
    status: "ok",
    endpoint: "POST /api/context-war",
  });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonWithCors({ error: "Invalid JSON body." }, { status: 400 });
  }

  let parsedCase;
  try {
    parsedCase = parseCasePayload(body);
  } catch (err) {
    if (err instanceof InputValidationError) {
      return jsonWithCors({ error: err.message }, { status: err.status });
    }
    return jsonWithCors(
      { error: "Failed to parse request payload." },
      { status: 400 }
    );
  }

  const includeDebug = request.nextUrl.searchParams.get("debug") === "true";
  const nocacheParam = request.nextUrl.searchParams.get("nocache") === "true";
  const cacheControl = request.headers.get("cache-control")?.toLowerCase() ?? "";
  const bypassCache = nocacheParam || cacheControl.includes("no-cache");

  const cacheKey = computeCacheKey(parsedCase, includeDebug);

  if (!bypassCache) {
    const cached = lruGet(cacheKey);
    if (cached) {
      return jsonWithCors(formatResponse(cached, includeDebug), {
        cacheHeader: "HIT",
      });
    }
  }

  try {
    const result = await evaluateCase(parsedCase);
    lruSet(cacheKey, result);

    return jsonWithCors(formatResponse(result, includeDebug), {
      cacheHeader: bypassCache ? "BYPASS" : "MISS",
    });
  } catch (err) {
    if (err instanceof MissingApiKeyError) {
      return jsonWithCors({ error: err.message }, { status: err.status });
    }

    const message =
      err instanceof Error ? err.message : "Unexpected evaluation error.";
    console.error("[context-war] Evaluation error:", err);

    return jsonWithCors({ error: message }, { status: 500 });
  }
}
