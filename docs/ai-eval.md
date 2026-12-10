# Local model evaluation (spec 11, Quality evaluation)

`pnpm ai:eval` runs `tests/ai-eval/quick-add.cases.json` (39 phrases: 20 English, 12 Banglish,
7 Bangla, including multi-entry, "kal"/yesterday dates, lending, repayments, savings and one income
phrase that must be refused) through the configured provider, using the real quick-add prompt and schema.
It does not touch the database or the quota.

Accept a local model for daily use when **kind and amount ≥ 95%** and **category ≥ 85%**, within
the FR-11.7 JSON timeout of 60 s.

```bash
pnpm ai:eval                      # all cases
pnpm ai:eval -- --case bl-04      # one case
pnpm ai:eval -- --json out.json   # keep every answer
```

## Results

| Date | Model tag | Host | kind | amount | category | date | person | Fully right | Timeouts | Median | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-10 | `qwen3.5:4b` (Q4_K_M) | LAN PC | 52.2% | 52.2% | 50.0% | 52.2% | 60.0% | 21/39 | 17 | 46.9 s | ✖ Not accepted |

### 2026-12-10: `qwen3.5:4b`

- **Speed is what failed.** 17 of 39 cases hit the 60 s timeout (`AiUnreachableError`), including
  every Banglish case. Answered cases took 35–60 s each, with a median of about 93 output tokens.
  `think: false` was already set, so the time went to inference on the host, not to reasoning.
- **The answers that came back were good.** 21 of the 22 answered cases were fully right, including
  all 7 Bangla cases. The one miss was `en-07` "flexiload 100", which went to Utilities.
- The targets are not met, so quick add stays on Claude (`AI_PROVIDER=anthropic`) for daily use.

Next to try: the same tag on a host with a GPU, or a smaller or faster tag, then re-run and add a row.
