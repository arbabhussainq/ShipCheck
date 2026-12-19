import type { Logger } from '../core/logger.js';

/**
 * Text generation with Google Gemini and an ordered model fallback chain (adapted from Skinetic).
 *
 * - Discovery: list the provider's models at startup and every GEMINI_MODEL_REFRESH_HOURS; configured ids that
 *   aren't listed are skipped (logged once). If discovery itself fails, every configured id is tried.
 * - 404 / not found → model unavailable for GEMINI_UNAVAILABLE_TTL_HOURS, next model at once.
 * - 429 → cool-down (Retry-After, else exponential backoff), next model.
 * - 5xx / timeout / network → one retry on the same model, then the next.
 * - Output that fails validation → one repair retry with the error, then the next model.
 * - Budget: per-attempt timeout, total budget, max attempts. When exhausted the caller uses static guidance.
 * Only JSON text is sent and returned; never images.
 */

export interface ChainConfig {
  apiKey: string;
  models: string[];
  attemptTimeoutMs: number;
  totalBudgetMs: number;
  maxAttempts: number;
  refreshHours: number;
  unavailableTtlHours: number;
  /** Output token cap per call; explanation batches in two languages need more than the default. */
  maxOutputTokens?: number;
}

export interface Prompt {
  system: string;
  user: string;
}

export type Validate<T> = (raw: unknown) => { ok: true; value: T } | { ok: false; error: string };

export interface ChainResult<T> {
  value: T;
  model: string;
  attempts: number;
  fallbackReasons: string[];
}

export interface TextChain {
  generateJson<T>(prompt: Prompt, validate: Validate<T>): Promise<(ChainResult<T> & { ok: true }) | { ok: false; attempts: number; fallbackReasons: string[] }>;
  status(): ChainStatus;
}

export interface ChainStatus {
  configured: string[];
  discovered: string[] | null;
  lastDiscoveryAt: string | null;
  models: Array<{ id: string; state: 'ready' | 'unlisted' | 'unavailable' | 'cooling'; until: string | null; lastError: string | null }>;
}

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

type Outcome =
  | { kind: 'ok'; text: string }
  | { kind: 'not_found'; detail: string }
  | { kind: 'rate_limited'; retryAfterMs: number | null; detail: string }
  | { kind: 'transient'; detail: string };

export class GeminiChain implements TextChain {
  private discovered: Set<string> | null = null;
  private lastDiscovery = 0;
  private discovering: Promise<void> | null = null;
  private readonly unavailableUntil = new Map<string, number>();
  private readonly coolUntil = new Map<string, number>();
  private readonly backoffLevel = new Map<string, number>();
  private readonly lastError = new Map<string, string>();
  private readonly warnedUnlisted = new Set<string>();

  constructor(
    private readonly cfg: ChainConfig,
    private readonly logger: Logger,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  get enabled() {
    return !!this.cfg.apiKey && this.cfg.models.length > 0;
  }

  /** Lists available models; never throws. */
  async discover(): Promise<void> {
    if (!this.enabled) return;
    this.discovering ??= (async () => {
      try {
        const res = await this.fetchImpl(`${BASE}/models?pageSize=1000`, {
          headers: { 'x-goog-api-key': this.cfg.apiKey },
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) throw new Error(`list models ${res.status}`);
        const body = (await res.json()) as { models?: Array<{ name?: string }> };
        this.discovered = new Set((body.models ?? []).map((m) => String(m.name ?? '').replace(/^models\//, '')).filter(Boolean));
        for (const id of this.cfg.models) {
          if (!this.discovered.has(id) && !this.warnedUnlisted.has(id)) {
            this.warnedUnlisted.add(id);
            this.logger.info({ model: id }, 'configured text model not offered by the provider; skipping it');
          }
        }
      } catch (err) {
        this.discovered = null; // unknown: try every configured id
        this.logger.warn({ err: String(err) }, 'text model discovery failed; trying configured models in order');
      } finally {
        this.lastDiscovery = this.now();
        this.discovering = null;
      }
    })();
    await this.discovering;
  }

  private candidates(): string[] {
    const t = this.now();
    return this.cfg.models.filter(
      (id) => (!this.discovered || this.discovered.has(id)) && (this.unavailableUntil.get(id) ?? 0) <= t && (this.coolUntil.get(id) ?? 0) <= t,
    );
  }

  private async call(model: string, prompt: Prompt, repair: string | null, timeoutMs: number): Promise<Outcome> {
    const contents = [{ role: 'user', parts: [{ text: prompt.user }] }];
    if (repair) {
      contents.push({ role: 'user', parts: [{ text: `Your previous answer was not valid: ${repair}\nReturn only corrected JSON that matches the format exactly.` }] });
    }
    try {
      const res = await this.fetchImpl(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.cfg.apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: prompt.system }] },
          contents,
          generationConfig: { temperature: 0.4, responseMimeType: 'application/json', maxOutputTokens: this.cfg.maxOutputTokens ?? 2048 },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 404) return { kind: 'not_found', detail: '404' };
      if (res.status === 429) {
        const ra = Number(res.headers.get('retry-after'));
        return { kind: 'rate_limited', retryAfterMs: Number.isFinite(ra) && ra > 0 ? ra * 1000 : null, detail: '429' };
      }
      if (res.status >= 500) return { kind: 'transient', detail: String(res.status) };
      if (!res.ok) {
        // 400 "model not supported" and similar mean this id can't serve us: treat like not found.
        return { kind: 'not_found', detail: String(res.status) };
      }
      const body = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
      const text = (body.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('');
      return { kind: 'ok', text };
    } catch (err) {
      const name = (err as { name?: string })?.name;
      return { kind: 'transient', detail: name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network' };
    }
  }

  async generateJson<T>(prompt: Prompt, validate: Validate<T>) {
    const reasons: string[] = [];
    if (!this.enabled) return { ok: false as const, attempts: 0, fallbackReasons: ['not configured'] };
    if (this.now() - this.lastDiscovery > this.cfg.refreshHours * 3600_000) await this.discover();

    const started = this.now();
    let attempts = 0;
    const budgetLeft = () => this.cfg.totalBudgetMs - (this.now() - started);

    for (const model of this.candidates()) {
      let retried = false;
      let repair: string | null = null;
      for (;;) {
        if (attempts >= this.cfg.maxAttempts || budgetLeft() <= 500) {
          reasons.push('budget exhausted');
          return { ok: false as const, attempts, fallbackReasons: reasons };
        }
        attempts++;
        const out = await this.call(model, prompt, repair, Math.min(this.cfg.attemptTimeoutMs, budgetLeft()));
        if (out.kind === 'not_found') {
          this.unavailableUntil.set(model, this.now() + this.cfg.unavailableTtlHours * 3600_000);
          this.lastError.set(model, out.detail);
          reasons.push(`${model}: unavailable (${out.detail})`);
          break;
        }
        if (out.kind === 'rate_limited') {
          const level = (this.backoffLevel.get(model) ?? 0) + 1;
          this.backoffLevel.set(model, level);
          const wait = out.retryAfterMs ?? Math.min(10 * 60_000, 15_000 * 2 ** (level - 1));
          this.coolUntil.set(model, this.now() + wait);
          this.lastError.set(model, out.detail);
          reasons.push(`${model}: rate limited`);
          break;
        }
        if (out.kind === 'transient') {
          this.lastError.set(model, out.detail);
          if (!retried) {
            retried = true;
            continue;
          }
          reasons.push(`${model}: ${out.detail}`);
          break;
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(out.text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
        } catch {
          parsed = undefined;
        }
        const v = parsed === undefined ? ({ ok: false, error: 'the answer was not JSON' } as const) : validate(parsed);
        if (v.ok) {
          this.backoffLevel.delete(model);
          this.lastError.delete(model);
          return { ok: true as const, value: v.value, model, attempts, fallbackReasons: reasons };
        }
        this.lastError.set(model, `invalid output: ${v.error.slice(0, 120)}`);
        if (repair === null) {
          repair = v.error.slice(0, 600);
          continue;
        }
        reasons.push(`${model}: invalid output`);
        break;
      }
    }
    if (reasons.length === 0) reasons.push('no model available');
    return { ok: false as const, attempts, fallbackReasons: reasons };
  }

  status(): ChainStatus {
    const t = this.now();
    return {
      configured: this.cfg.models,
      discovered: this.discovered ? [...this.discovered].filter((id) => this.cfg.models.includes(id)) : null,
      lastDiscoveryAt: this.lastDiscovery ? new Date(this.lastDiscovery).toISOString() : null,
      models: this.cfg.models.map((id) => {
        const un = this.unavailableUntil.get(id) ?? 0;
        const cool = this.coolUntil.get(id) ?? 0;
        const state = this.discovered && !this.discovered.has(id) ? 'unlisted' : un > t ? 'unavailable' : cool > t ? 'cooling' : 'ready';
        const until = un > t ? un : cool > t ? cool : 0;
        return { id, state, until: until ? new Date(until).toISOString() : null, lastError: this.lastError.get(id) ?? null };
      }),
    };
  }
}
