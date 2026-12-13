import "server-only";

import { AiConfigError } from "./ollama-config";

// Spec 12 Model fallback (FR-12.11–FR-12.16): which Gemini models may be called right now.
// Two sources, and Google's answer always wins:
// - local counts against the configured limits (`GEMINI_MODEL_LIMITS`, hints copied from the
//   AI Studio dashboard): requests per minute, tokens per minute, requests per day
// - a 429 from Google: its QuotaFailure / RetryInfo details say which limit was hit and for
//   how long; a project-wide limit benches every model, because they share it
// Counts live in memory (one server process), so a restart forgets them: the first call to a
// full model then gets a 429 and benches it. Daily limits reset at midnight Pacific time.

export type ModelLimits = { rpm?: number; tpm?: number; rpd?: number };

export const MINUTE_MS = 60_000;
/** When a 429 says nothing about how long to wait. */
export const DEFAULT_BENCH_MS = MINUTE_MS;
/** Gemini API daily quotas reset at midnight in this zone. */
export const DAY_TIME_ZONE = "America/Los_Angeles";

// ---------------------------------------------------------------------------------------------
// Configuration.

/** `GEMINI_FALLBACK_MODELS`: comma-separated model ids, in order. */
export function parseModelList(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function limitValue(raw: string | undefined, entry: string): number | undefined {
  const s = raw?.trim() ?? "";
  if (s === "" || s === "-") return undefined;
  const n = Number(s);
  if (!Number.isInteger(n) || n <= 0) {
    throw new AiConfigError(`GEMINI_MODEL_LIMITS: "${entry}" needs whole numbers rpm/tpm/rpd`);
  }
  return n;
}

/**
 * `GEMINI_MODEL_LIMITS`: `model=rpm/tpm/rpd` entries, comma-separated; `-` or empty leaves a
 * limit unchecked. Example: `gemini-3.8-flash=5/250000/20,gemini-3.1-flash-lite=15/-/500`.
 */
export function parseModelLimits(value: string | undefined): Map<string, ModelLimits> {
  const limits = new Map<string, ModelLimits>();
  for (const entry of parseModelList(value)) {
    const [model, spec] = entry.split("=").map((s) => s.trim());
    const parts = spec?.split("/") ?? [];
    if (!model || !spec || parts.length !== 3) {
      throw new AiConfigError(`GEMINI_MODEL_LIMITS: "${entry}" must look like model=rpm/tpm/rpd`);
    }
    limits.set(model, {
      rpm: limitValue(parts[0], entry),
      tpm: limitValue(parts[1], entry),
      rpd: limitValue(parts[2], entry),
    });
  }
  return limits;
}

// ---------------------------------------------------------------------------------------------
// Pacific-time days.

const dayFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: DAY_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function zoned(ms: number) {
  const p = Object.fromEntries(dayFormat.formatToParts(ms).map((x) => [x.type, Number(x.value)]));
  return { y: p.year!, m: p.month!, d: p.day!, h: p.hour!, mi: p.minute!, s: p.second! };
}

/** Milliseconds the zone is ahead of UTC at `ms`. */
function offsetAt(ms: number): number {
  const z = zoned(ms);
  return Date.UTC(z.y, z.m - 1, z.d, z.h, z.mi, z.s) - Math.floor(ms / 1000) * 1000;
}

/** `YYYY-MM-DD` of the quota day `ms` falls in. */
export function quotaDay(ms: number): string {
  const z = zoned(ms);
  return `${z.y}-${String(z.m).padStart(2, "0")}-${String(z.d).padStart(2, "0")}`;
}

/** The next midnight Pacific time after `ms` (handles the DST switch days). */
export function nextDailyReset(ms: number): number {
  const z = zoned(ms);
  const localMidnight = Date.UTC(z.y, z.m - 1, z.d + 1);
  const guess = localMidnight - offsetAt(ms);
  return localMidnight - offsetAt(guess);
}

// ---------------------------------------------------------------------------------------------
// Reading a 429.

export type QuotaHit = {
  /** `project`: the limit is shared by every model, so switching model won't help. */
  scope: "model" | "project";
  window: "minute" | "day" | "unknown";
  /** RetryInfo.retryDelay, when Google sent one. */
  retryAfterMs?: number;
  /** The limit is 0: this key can't use the model at all (not on this tier). */
  noAccess: boolean;
  /** Short reason for logs. */
  detail: string;
};

type Violation = {
  quotaId?: string;
  quotaMetric?: string;
  quotaValue?: string;
  quotaDimensions?: Record<string, string>;
};
type Detail = { "@type"?: string; violations?: Violation[]; retryDelay?: string };

/** `"45s"`, `"1.5s"` → milliseconds. */
function durationMs(value: string | undefined): number | undefined {
  const m = /^(\d+(?:\.\d+)?)s$/.exec(value?.trim() ?? "");
  return m ? Math.ceil(Number(m[1]) * 1000) : undefined;
}

/** The SDK's ApiError message is the JSON error body; anything else gives no details. */
function detailsOf(message: string): Detail[] {
  try {
    const body = JSON.parse(message) as { error?: { details?: Detail[] } };
    return Array.isArray(body.error?.details) ? body.error.details : [];
  } catch {
    return [];
  }
}

/** What a 429 says about which limit was hit; `null` for any other status. */
export function readQuotaError(error: { status?: unknown; message?: unknown }): QuotaHit | null {
  if (error.status !== 429) return null;
  const details = detailsOf(typeof error.message === "string" ? error.message : "");
  const violations = details.flatMap((d) => d.violations ?? []);
  const retryAfterMs = details.map((d) => durationMs(d.retryDelay)).find((n) => n !== undefined);

  const ids = violations.map((v) => `${v.quotaId ?? ""} ${v.quotaMetric ?? ""}`);
  const perModel = violations.some(
    (v) => Boolean(v.quotaDimensions?.model) || /PerModel/i.test(v.quotaId ?? ""),
  );
  let window: QuotaHit["window"] = "unknown";
  if (ids.some((id) => /PerDay/i.test(id))) window = "day";
  else if (ids.some((id) => /PerMinute/i.test(id))) window = "minute";
  return {
    // No details at all: assume it's this model's own limit and let the next one try.
    scope: violations.length === 0 || perModel ? "model" : "project",
    window,
    retryAfterMs,
    noAccess: violations.some((v) => v.quotaValue === "0"),
    detail:
      violations
        .map((v) => v.quotaId)
        .filter(Boolean)
        .join(", ") || "rate limited",
  };
}

// ---------------------------------------------------------------------------------------------
// The tracker.

type ModelState = {
  /** Times of requests in the last minute. */
  requests: number[];
  /** [time, tokens] of calls in the last minute. */
  tokens: [number, number][];
  day: string;
  dayRequests: number;
  benchedUntil: number;
  benchReason?: string;
};

export type Availability = { ok: true } | { ok: false; until: number; reason: string };

export class QuotaTracker {
  private readonly models = new Map<string, ModelState>();
  private projectUntil = 0;
  private projectReason = "";

  constructor(
    private readonly limits: () => Map<string, ModelLimits>,
    private readonly now: () => number = () => Date.now(),
  ) {}

  private state(model: string): ModelState {
    const now = this.now();
    let s = this.models.get(model);
    if (!s) {
      s = { requests: [], tokens: [], day: quotaDay(now), dayRequests: 0, benchedUntil: 0 };
      this.models.set(model, s);
    }
    const since = now - MINUTE_MS;
    s.requests = s.requests.filter((t) => t > since);
    s.tokens = s.tokens.filter(([t]) => t > since);
    const day = quotaDay(now);
    if (s.day !== day) {
      s.day = day;
      s.dayRequests = 0;
    }
    return s;
  }

  /** Whether `model` may be called now; if not, until when and why. */
  check(model: string): Availability {
    const now = this.now();
    const s = this.state(model);
    const lim = this.limits().get(model) ?? {};
    const waits: { until: number; reason: string }[] = [];

    if (this.projectUntil > now)
      waits.push({ until: this.projectUntil, reason: this.projectReason });
    if (s.benchedUntil > now) waits.push({ until: s.benchedUntil, reason: s.benchReason ?? "" });
    if (lim.rpm && s.requests.length >= lim.rpm) {
      waits.push({ until: s.requests[0]! + MINUTE_MS, reason: `${lim.rpm} requests/minute` });
    }
    const minuteTokens = s.tokens.reduce((sum, [, n]) => sum + n, 0);
    if (lim.tpm && minuteTokens >= lim.tpm) {
      waits.push({ until: s.tokens[0]![0] + MINUTE_MS, reason: `${lim.tpm} tokens/minute` });
    }
    if (lim.rpd && s.dayRequests >= lim.rpd) {
      waits.push({ until: nextDailyReset(now), reason: `${lim.rpd} requests/day` });
    }
    if (!waits.length) return { ok: true };
    const latest = waits.reduce((a, b) => (b.until > a.until ? b : a), waits[0]!);
    return { ok: false, until: latest.until, reason: latest.reason };
  }

  /** A request reached the model (counts towards RPM and RPD). */
  recordRequest(model: string): void {
    const s = this.state(model);
    s.requests.push(this.now());
    s.dayRequests++;
  }

  /** Tokens a call used (input + output, counts towards TPM). */
  recordTokens(model: string, tokens: number): void {
    if (tokens > 0) this.state(model).tokens.push([this.now(), tokens]);
  }

  /** Skip `model` until `until`. */
  bench(model: string, until: number, reason: string): void {
    const s = this.state(model);
    if (until > s.benchedUntil) {
      s.benchedUntil = until;
      s.benchReason = reason;
    }
  }

  /** Applies a 429 to `model` (or to every model, for a project-wide limit). Returns the time. */
  benchFromError(model: string, hit: QuotaHit): number {
    const now = this.now();
    const until =
      hit.noAccess || hit.window === "day"
        ? nextDailyReset(now)
        : now + (hit.retryAfterMs ?? DEFAULT_BENCH_MS);
    const reason = hit.noAccess ? `not available on this key (${hit.detail})` : hit.detail;
    if (hit.scope === "project") {
      if (until > this.projectUntil) {
        this.projectUntil = until;
        this.projectReason = `project limit: ${reason}`;
      }
    } else {
      this.bench(model, until, reason);
    }
    return until;
  }

  /** Tests only: forget everything. */
  reset(): void {
    this.models.clear();
    this.projectUntil = 0;
    this.projectReason = "";
  }
}

// One tracker per server process; limits are re-read from the environment when they change.
let cachedLimits: { raw: string | undefined; limits: Map<string, ModelLimits> } | undefined;

export function configuredLimits(): Map<string, ModelLimits> {
  const raw = process.env.GEMINI_MODEL_LIMITS;
  if (!cachedLimits || cachedLimits.raw !== raw) {
    cachedLimits = { raw, limits: parseModelLimits(raw) };
  }
  return cachedLimits.limits;
}

const globalForQuota = globalThis as unknown as { geminiQuota?: QuotaTracker };

export function quotaTracker(): QuotaTracker {
  globalForQuota.geminiQuota ??= new QuotaTracker(configuredLimits);
  return globalForQuota.geminiQuota;
}
