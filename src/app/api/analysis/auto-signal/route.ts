import { ensureRateLimit } from "@/lib/api/handler";
import { ok, fail, toErrorResponse } from "@/lib/api/response";
import { analyze } from "@/lib/analysis/engine";
import { analyzeWithGroq, GROQ_MODEL } from "@/lib/analysis/groq";
import { z } from "zod";

const schema = z.object({
  symbol: z.string().trim().toUpperCase().min(1).max(10),
  assetName: z.string().trim().min(1).max(200),
  assetType: z.enum(["STOCK", "ETF"]),
  signalType: z.enum(["ENTRY", "EXIT"]),
  currentPrice: z.number().finite().positive(),
  dayHigh: z.number().finite().positive().nullable().optional(),
  dayLow: z.number().finite().positive().nullable().optional(),
  previousClose: z.number().finite().positive().nullable().optional(),
  recentPrices: z.array(z.number().finite().positive()).max(120),
});

export async function POST(req: Request) {
  try {
    // This proxy is intentionally DB-free so the mobile app can use it even when
    // the optional SQLite-backed web API is not configured on a serverless host.
    ensureRateLimit(req, "analysis-groq-auto", 360, 3600);
    if (!process.env.GROQ_API_KEY?.trim()) {
      return fail(503, "INTERNAL_ERROR", "ยังไม่ได้ตั้งค่า GROQ_API_KEY บนเซิร์ฟเวอร์");
    }

    const input = schema.parse(await req.json());
    const baseline = analyze({ ...input, currency: "USD" });
    const ai = await analyzeWithGroq(input);

    return ok({
      suggestion: {
        ...baseline,
        ...ai,
        engine: `groq:${GROQ_MODEL}`,
        indicators: baseline.indicators,
        durationMs: baseline.durationMs,
      },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
