import type { EngineInput } from "./engine";

export const GROQ_MODEL = "openai/gpt-oss-20b";
export type GroqSignalType = "ENTRY" | "EXIT";

export type GroqAnalysisInput = Pick<
  EngineInput,
  "symbol" | "assetName" | "assetType" | "currentPrice" | "recentPrices" | "dayHigh" | "dayLow" | "previousClose"
> & {
  signalType: GroqSignalType;
};

export type GroqAnalysisOutput = {
  verdict: "BUY" | "WAIT" | "AVOID";
  suggestedEntryPrice: number;
  suggestedStopPrice: number | null;
  suggestedTargetPrice: number | null;
  confidence: number;
  horizonDays: number;
  rationale: string;
};

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

function finiteNumber(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function positiveOrNull(value: unknown): number | null {
  const n = finiteNumber(value);
  return n !== null && n > 0 ? n : null;
}

function parseJsonContent(content: unknown): Record<string, unknown> {
  if (typeof content !== "string") throw new Error("Groq returned an empty response");
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
  try {
    const parsed = JSON.parse(cleaned);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    return parsed as Record<string, unknown>;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start < 0 || end <= start) throw new Error("Groq returned invalid JSON");
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    return parsed as Record<string, unknown>;
  }
}

function buildPrompt(input: GroqAnalysisInput): string {
  const signalInstruction =
    input.signalType === "ENTRY"
      ? 'For ENTRY, use verdict "BUY" only when the evidence supports a good entry; otherwise use "WAIT".'
      : 'For EXIT, use verdict "AVOID" only when the evidence supports an exit/weakness or overbought signal; otherwise use "WAIT".';

  return [
    "Analyze a stock or ETF conservatively from the supplied market numbers.",
    signalInstruction,
    'The only allowed verdict values are "BUY", "WAIT", and "AVOID".',
    "Do not invent news, fundamentals, or prices that are not supplied.",
    "Return JSON only with exactly these keys: verdict, suggestedEntryPrice, suggestedStopPrice, suggestedTargetPrice, confidence, horizonDays, rationale.",
    "Prices must be positive numbers. Stop/target may be null when the data is insufficient. confidence must be 0..1. Keep rationale concise and in Thai.",
    "This is an automated alert signal, not investment advice.",
    `Signal type: ${input.signalType}`,
    JSON.stringify({
      symbol: input.symbol,
      assetName: input.assetName,
      assetType: input.assetType,
      currentPrice: input.currentPrice,
      dayHigh: input.dayHigh ?? null,
      dayLow: input.dayLow ?? null,
      previousClose: input.previousClose ?? null,
      recentPrices: input.recentPrices.filter((n) => Number.isFinite(n) && n > 0).slice(-120),
    }),
  ].join("\n");
}

/** Call Groq from the server. The API key never enters the mobile bundle. */
export async function analyzeWithGroq(input: GroqAnalysisInput): Promise<GroqAnalysisOutput> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) throw new Error("GROQ_API_KEY is not configured");

  const response = await fetch(GROQ_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      temperature: 0.1,
      reasoning_effort: "low",
      max_completion_tokens: 500,
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "stock_alert_signal",
          strict: true,
          schema: {
            type: "object",
            properties: {
              verdict: { type: "string", enum: ["BUY", "WAIT", "AVOID"] },
              suggestedEntryPrice: { type: "number" },
              suggestedStopPrice: { type: ["number", "null"] },
              suggestedTargetPrice: { type: ["number", "null"] },
              confidence: { type: "number" },
              horizonDays: { type: "integer" },
              rationale: { type: "string" },
            },
            required: [
              "verdict",
              "suggestedEntryPrice",
              "suggestedStopPrice",
              "suggestedTargetPrice",
              "confidence",
              "horizonDays",
              "rationale",
            ],
            additionalProperties: false,
          },
        },
      },
      messages: [
        { role: "system", content: "You are a cautious market-signal JSON engine." },
        { role: "user", content: buildPrompt(input) },
      ],
    }),
    signal: AbortSignal.timeout(15_000),
  });

  const payload = (await response.json().catch(() => null)) as
    | { error?: { message?: string }; choices?: Array<{ message?: { content?: unknown } }> }
    | null;
  if (!response.ok) {
    throw new Error(`Groq request failed (${response.status}): ${payload?.error?.message ?? "unknown error"}`);
  }

  const raw = parseJsonContent(payload?.choices?.[0]?.message?.content);
  const verdict = raw.verdict;
  if (verdict !== "BUY" && verdict !== "WAIT" && verdict !== "AVOID") {
    throw new Error("Groq returned an invalid verdict");
  }

  const entry = positiveOrNull(raw.suggestedEntryPrice);
  if (entry === null) throw new Error("Groq returned an invalid entry price");

  const stop = positiveOrNull(raw.suggestedStopPrice);
  const target = positiveOrNull(raw.suggestedTargetPrice);
  const confidenceRaw = finiteNumber(raw.confidence);
  const horizonRaw = finiteNumber(raw.horizonDays);

  return {
    verdict,
    suggestedEntryPrice: entry,
    suggestedStopPrice: stop,
    suggestedTargetPrice: target,
    confidence: Math.min(1, Math.max(0, confidenceRaw ?? 0.25)),
    horizonDays: Math.min(365, Math.max(1, Math.round(horizonRaw ?? 7))),
    rationale: typeof raw.rationale === "string" && raw.rationale.trim() ? raw.rationale.trim().slice(0, 500) : "Groq วิเคราะห์จากข้อมูลราคาที่ได้รับ",
  };
}
