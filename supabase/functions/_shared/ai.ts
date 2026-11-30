// Gemini models get "high demand" (503) errors at busy times, so try a short list of
// models in turn.
const RETRYABLE = new Set([429, 500, 502, 503, 504]);

export const FALLBACK_MODELS = ["gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.5-flash"];

export function modelList(envVar: string): string[] {
  const preferred = Deno.env.get(envVar);
  return preferred ? [preferred, ...FALLBACK_MODELS.filter((m) => m !== preferred)] : FALLBACK_MODELS;
}

// Each attempt gets its own timeout; no new attempt starts unless enough of the
// overall budget is left (edge functions are stopped at 150 s).
export async function callWithFallback(
  models: string[],
  request: (model: string, signal: AbortSignal) => Promise<Response>,
  { budgetMs = 120_000, attemptMs = 55_000, minAttemptMs = 25_000 } = {},
): Promise<{ res: Response; model: string }> {
  const started = Date.now();
  let last: { res: Response; model: string } | null = null;
  for (const model of models) {
    const remaining = budgetMs - (Date.now() - started);
    if (last && remaining < minAttemptMs) break;
    try {
      const res = await request(model, AbortSignal.timeout(Math.min(attemptMs, remaining)));
      last = { res, model };
      if (!RETRYABLE.has(res.status)) return last;
      await res.body?.cancel();
    } catch (e) {
      // Timed out or network error: try the next model.
      console.warn(`AI call to ${model} failed:`, e instanceof Error ? e.message : e);
      last = { res: new Response(null, { status: 504 }), model };
    }
  }
  return last ?? { res: new Response(null, { status: 503 }), model: models[0] };
}

export const AI_BUSY_MESSAGE =
  "The AI service is busy right now. Please try again in a minute.";
