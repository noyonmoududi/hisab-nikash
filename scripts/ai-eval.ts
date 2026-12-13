// Spec 11 Quality evaluation (T7.7): `pnpm ai:eval` runs tests/ai-eval/quick-add.cases.json
// through the configured provider (AI_PROVIDER, same .env as the app) with the real quick-add
// prompt and schema, and reports accuracy per field against the spec 11 targets.
//
// It calls the provider directly: no database, no quota, no AiRequest rows. The user's lists
// come from the cases file, so nothing personal is sent.
//
//   pnpm ai:eval                     all cases
//   pnpm ai:eval -- --case bl-04     one case (repeatable)
//   pnpm ai:eval -- --json out.json  also write every answer to a file
//
// Exit code 0 when the targets are met, 1 when not, 2 on a setup error.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";

import {
  FIELDS,
  TARGETS,
  accuracy,
  addTotals,
  emptyTotals,
  meetsTargets,
  scoreCase,
  type CaseScore,
  type ExpectedEntry,
  type RawEntry,
} from "../tests/ai-eval/score";

type CasesFile = {
  today: string;
  context: {
    categories: string[];
    methods: string[];
    defaultMethod: string;
    goals: string[];
    openDebts: { person: string; kind: "lent" | "borrowed" | "loan" }[];
  };
  cases: { id: string; lang: string; text: string; expected: ExpectedEntry[] }[];
};

const CASES_PATH = "tests/ai-eval/quick-add.cases.json";

function args() {
  const argv = process.argv.slice(2);
  const only: string[] = [];
  let json: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--case") only.push(argv[++i]!);
    else if (argv[i] === "--json") json = argv[++i] ?? null;
    else if (argv[i] !== "--") throw new Error(`Unknown argument: ${argv[i]}`);
  }
  return { only, json };
}

const pct = (n: number | null) => (n === null ? "n/a" : `${(n * 100).toFixed(1)}%`);

async function main() {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const { only, json } = args();

  // Imported after .env is loaded: the AI modules read their settings from process.env.
  const { aiProviderName, getProvider } = await import("@/lib/ai");
  const { checkOllamaHealth } = await import("@/lib/ai/ollama");
  const { ollamaConfig } = await import("@/lib/ai/ollama-config");
  const { RECORD_ENTRIES_SCHEMA, recordEntries } = await import("@/features/ai/quick-add");
  const { quickAddSystem } = await import("@/features/ai/quick-add-prompt");

  const file = JSON.parse(readFileSync(CASES_PATH, "utf8")) as CasesFile;
  const cases = only.length ? file.cases.filter((c) => only.includes(c.id)) : file.cases;
  if (!cases.length) throw new Error(`No cases match ${only.join(", ")}`);

  const providerName = aiProviderName();
  let model = providerName === "anthropic" ? "Claude (fast tier)" : providerName;
  if (providerName === "ollama") {
    const cfg = ollamaConfig();
    model = `ollama:${cfg.models.fast}`;
    const health = await checkOllamaHealth();
    if (health.state !== "ok") throw new Error(`Ollama is not ready (${health.state})`);
  }
  if (providerName === "gemini") {
    const { geminiModels } = await import("@/lib/ai/gemini");
    model = geminiModels().fast;
  }
  const ai = getProvider();

  const named = (names: string[]) => names.map((name) => ({ id: name, name }));
  const system = quickAddSystem(file.today, {
    categories: named(file.context.categories),
    methods: named(file.context.methods),
    defaultMethodId: file.context.defaultMethod,
    money: { currency: "BDT", numberFormat: "LAKH" },
    goals: file.context.goals,
    openDebts: file.context.openDebts,
  });
  const scoreCtx = { today: file.today, categories: file.context.categories };

  console.log(`AI eval: ${cases.length} quick-add cases on ${model} (today ${file.today})\n`);

  const totals = emptyTotals();
  const results: {
    id: string;
    text: string;
    ms: number;
    tokens: number;
    entries: RawEntry[] | null;
    error: string | null;
    score: CaseScore;
  }[] = [];

  for (const c of cases) {
    const started = performance.now();
    let entries: RawEntry[] | null = null;
    let error: string | null = null;
    let tokens = 0;
    try {
      const out = await ai.json({
        tier: "fast",
        system,
        user: c.text,
        name: "record_entries",
        schema: RECORD_ENTRIES_SCHEMA,
        maxTokens: 2048,
        effort: "low",
        check: (data) => {
          const r = recordEntries.safeParse(data);
          return r.success ? undefined : r.error.message;
        },
      });
      tokens = out.usage.outputTokens;
      const parsed = recordEntries.safeParse(out.data);
      if (parsed.success) entries = parsed.data.entries;
      else error = `invalid output: ${parsed.error.issues[0]?.message ?? "?"}`;
    } catch (e) {
      error = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    }
    const ms = performance.now() - started;
    const score = scoreCase(c.expected, entries ?? [], scoreCtx);
    if (error) score.problems.unshift(error);
    addTotals(totals, score.fields);
    results.push({ id: c.id, text: c.text, ms, tokens, entries, error, score });

    const mark = score.exact ? "✔" : "✖";
    const detail = score.exact ? "" : `  ${score.problems.join("; ")}`;
    console.log(
      `${mark} ${c.id.padEnd(6)} ${(ms / 1000).toFixed(1).padStart(5)}s  ${c.text}${detail}`,
    );
  }

  const exact = results.filter((r) => r.score.exact).length;
  const failed = results.filter((r) => r.error).length;
  const times = results.map((r) => r.ms).sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)]!;
  const passed = meetsTargets(totals);

  console.log(`\n| Field | Right | Accuracy | Target |`);
  console.log(`| --- | --- | --- | --- |`);
  for (const f of FIELDS) {
    const t = totals[f];
    const target = TARGETS[f];
    const ok = target === undefined ? "" : (accuracy(t) ?? 0) >= target ? " ✔" : " ✖";
    console.log(
      `| ${f} | ${t.correct}/${t.total} | ${pct(accuracy(t))} | ${target ? `≥ ${target * 100}%${ok}` : "-"} |`,
    );
  }
  console.log(
    `\nCases fully right: ${exact}/${results.length}. Errors: ${failed}. ` +
      `Median ${(median / 1000).toFixed(1)}s, slowest ${(times.at(-1)! / 1000).toFixed(1)}s.`,
  );
  console.log(passed ? "✔ Meets the spec 11 targets." : "✖ Below the spec 11 targets.");

  if (json) {
    writeFileSync(json, JSON.stringify({ model, today: file.today, totals, results }, null, 2));
    console.log(`Answers written to ${json}`);
  }
  process.exitCode = passed ? 0 : 1;
}

main().catch((error) => {
  console.error(`✖ ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
});
