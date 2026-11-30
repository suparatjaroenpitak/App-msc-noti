import type { EngineInput, EngineOutput } from "./analysis-engine";
import { GROQ_PROXY_URL } from "../../config";

const ENDPOINT = "/api/analysis/auto-signal";

type RemoteResponse = {
  ok?: boolean;
  data?: { suggestion?: EngineOutput };
  error?: { message?: string };
};

export type GroqAutoSignalInput = Pick<
  EngineInput,
  "symbol" | "assetName" | "assetType" | "currentPrice" | "recentPrices" | "dayHigh" | "dayLow" | "previousClose"
> & { signalType: "ENTRY" | "EXIT" };

/** Ask the server-side Groq proxy. A null result means the local engine should run. */
export async function analyzeAutoSignalWithGroq(input: GroqAutoSignalInput): Promise<EngineOutput | null> {
  if (!GROQ_PROXY_URL) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`${GROQ_PROXY_URL}${ENDPOINT}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      signal: controller.signal,
    });
    const payload = (await response.json().catch(() => null)) as RemoteResponse | null;
    if (!response.ok || !payload?.ok || !payload.data?.suggestion) {
      throw new Error(payload?.error?.message ?? `Groq proxy failed (${response.status})`);
    }
    return payload.data.suggestion;
  } finally {
    clearTimeout(timeout);
  }
}
