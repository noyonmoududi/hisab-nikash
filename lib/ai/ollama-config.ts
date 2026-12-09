import "server-only";

import type { AiTier } from "./provider";

// Spec 11 Configuration and BR-11.2: the Ollama settings, checked once per read. The server
// refuses any OLLAMA_BASE_URL that would send financial data somewhere it shouldn't:
// - plain HTTP is fine to this machine (localhost, 127.x, ::1);
// - plain HTTP to a private LAN address only with OLLAMA_ALLOW_LAN=true, and never in production;
// - anything else must be HTTPS with OLLAMA_API_KEY (Ollama behind an auth proxy).

export type OllamaConfig = {
  /** Without a trailing slash. */
  baseUrl: string;
  apiKey?: string;
  models: Record<AiTier, string>;
  keepAlive: string;
  /** Context window in tokens (`num_ctx`); Ollama's own default of 4096 is too small. */
  numCtx: number;
};

/** A setting the server refuses to start with. */
export class AiConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiConfigError";
  }
}

export const DEFAULT_OLLAMA_URL = "http://localhost:11434";
export const DEFAULT_KEEP_ALIVE = "10m";
export const DEFAULT_NUM_CTX = 16_384;

type Env = Record<string, string | undefined>;

const value = (env: Env, key: string) => env[key]?.trim() || undefined;

function ipv4(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  return nums.every((n) => n >= 0 && n <= 255) ? nums : null;
}

/** localhost, 127.0.0.0/8 or ::1. */
export function isLoopbackHost(host: string): boolean {
  const h = host.toLowerCase();
  if (h === "localhost" || h === "[::1]" || h === "::1") return true;
  return ipv4(h)?.[0] === 127;
}

/** 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16. */
export function isPrivateLanHost(host: string): boolean {
  const ip = ipv4(host);
  if (!ip) return false;
  const [a, b] = ip as [number, number, number, number];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** Checks `OLLAMA_BASE_URL` against BR-11.2. Throws `AiConfigError` with what to change. */
export function checkOllamaUrl(env: Env = process.env): string {
  const raw = value(env, "OLLAMA_BASE_URL") ?? DEFAULT_OLLAMA_URL;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AiConfigError(`OLLAMA_BASE_URL is not a URL: "${raw}"`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new AiConfigError(`OLLAMA_BASE_URL must start with http:// or https:// (got "${raw}")`);
  }
  if (url.username || url.password) {
    throw new AiConfigError("OLLAMA_BASE_URL must not contain a user name or password");
  }
  const base = `${url.origin}${url.pathname}`.replace(/\/+$/, "");
  const host = url.hostname;

  if (isLoopbackHost(host)) return base;

  if (url.protocol === "https:") {
    if (!value(env, "OLLAMA_API_KEY")) {
      throw new AiConfigError(
        `OLLAMA_BASE_URL ${base} is not on this machine, so Ollama must sit behind an auth proxy: set OLLAMA_API_KEY`,
      );
    }
    return base;
  }

  // Plain HTTP to another machine.
  if (isPrivateLanHost(host)) {
    if (env.NODE_ENV === "production") {
      throw new AiConfigError(
        `OLLAMA_BASE_URL ${base} is plain HTTP on the LAN, which is for development only. In production use HTTPS with OLLAMA_API_KEY`,
      );
    }
    if (value(env, "OLLAMA_ALLOW_LAN") !== "true") {
      throw new AiConfigError(
        `OLLAMA_BASE_URL ${base} is another PC on your network. Set OLLAMA_ALLOW_LAN=true to allow it in development`,
      );
    }
    return base;
  }
  throw new AiConfigError(
    `OLLAMA_BASE_URL ${base} is plain HTTP to a public or unknown host. Use http://localhost, a private LAN IP with OLLAMA_ALLOW_LAN=true (development only), or HTTPS with OLLAMA_API_KEY`,
  );
}

/** `OLLAMA_NUM_CTX`: a whole number of tokens, 2048–262144. Default 16384. */
function numCtx(env: Env): number {
  const raw = value(env, "OLLAMA_NUM_CTX");
  if (!raw) return DEFAULT_NUM_CTX;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 2048 || n > 262_144) {
    throw new AiConfigError(
      `OLLAMA_NUM_CTX must be a whole number from 2048 to 262144 (got "${raw}")`,
    );
  }
  return n;
}

/** All Ollama settings. `OLLAMA_MODEL_MAIN` is required; the fast tier falls back to it. */
export function ollamaConfig(env: Env = process.env): OllamaConfig {
  const baseUrl = checkOllamaUrl(env);
  const main = value(env, "OLLAMA_MODEL_MAIN");
  if (!main) {
    throw new AiConfigError(
      "AI_PROVIDER=ollama needs OLLAMA_MODEL_MAIN (and usually OLLAMA_MODEL_FAST): a pulled model tag",
    );
  }
  return {
    baseUrl,
    apiKey: value(env, "OLLAMA_API_KEY"),
    models: { fast: value(env, "OLLAMA_MODEL_FAST") ?? main, main },
    keepAlive: value(env, "OLLAMA_KEEP_ALIVE") ?? DEFAULT_KEEP_ALIVE,
    numCtx: numCtx(env),
  };
}
