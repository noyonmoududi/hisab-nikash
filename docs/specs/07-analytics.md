# 07 Analytics

Analytics breaks spending down by period, category, day and payment method. It counts expenses and loan interest only, never lending or savings movements.

## Periods

| Option | From | To | Compared with |
| --- | --- | --- | --- |
| This month (no param, default) | 1st of this month | Today | The whole previous month |
| A past month (`?month=YYYY-MM`, back to 2000-01; never a future month) | Its 1st | Its last day | The month before |
| 3 months (`3`) | 1st of the month 2 months ago | Today | The 3 months before |
| 6 months (`6`) | 1st of the month 5 months ago | Today | The 6 months before |
| 12 months (`12`) | 1st of the month 11 months ago | Today | The 12 months before |

## Functional requirements

| ID | Requirement |
| --- | --- |
| FR-7.1 | Tiles: Total spent (n expenses), vs previous period (±%, red up, green down; "was ৳X"), Biggest single expense, Average per day (period days), Top category (amount, %) |
| FR-7.2 | Monthly spending: one bar per month, at least the 6 months ending with the period's last month; latest bar full accent |
| FR-7.3 | Where it went: donut of category totals with legend (colour, name, %, amount), sorted by amount |
| FR-7.4 | Cumulative spending: the focus month (filled area, up to today for the current month) vs the month before (dashed), the focus month's ALL budget as a reference line when set; x = day 1–31. The focus month is the picked month; for 3/6/12 months it is this month |
| FR-7.5 | Payment methods: horizontal bars of expense totals per method ("Unspecified" when null) |
| FR-7.6 | Biggest expenses: top 5 of the period with edit/delete |
| FR-7.7 | Charts use theme tokens and work in light and dark mode |

## Formulas

| Value | Formula |
| --- | --- |
| Period spent | Expenses in [from, to] + loan interest of payments in [from, to] |
| Average per day | spent ÷ inclusive days |
| vs previous | (spent − previous) ÷ previous × 100, rounded; "—" when previous = 0 |
| Category colour | `Category.color`; Loan interest #a33b5c; unknown grey |

## UI, data & API

| Item | Details |
| --- | --- |
| Route | `/analytics` (this month), `/analytics?month=YYYY-MM`, `/analytics?period=3\|6\|12`. Top right: a month stepper `‹ December 2026 ›` (next off at the current month) and range `Tabs` for 3/6/12 months, both bound to the URL. Old `?period=m0\|m1` links still open this month / last month |
| Charts | shadcn `ChartContainer` + Recharts: `BarChart` (monthly), `PieChart` with inner radius (categories), `AreaChart` + `Line` + `ReferenceLine` (cumulative), horizontal `BarChart` (methods) |
| Colours | Category colours from DB; series colours from `--chart-1` … `--chart-5` |
| Query | `getAnalytics(userId, period)`: totals + previous, `GROUP BY` month/category/method, cumulative daily sums via `SUM() OVER (ORDER BY day)`, top 5, loan interest via `lib/domain` |
| Rendering | Data on the server; chart components are client components with array props |

## Edge cases

- No expenses: empty legend and list read "No expenses in this period."; donut blank.
- "This month" vs a full previous month reads low early in the month; labelled "previous period" by design.
- Month lengths differ: cumulative chart leaves gaps.

## Acceptance tests

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AT-7.1 | Example data | Choose 6 months | 6 bars; tiles recompute |
| AT-7.2 | Loan payments this month | This month | "Loan interest" in legend |
| AT-7.3 | Category colour changed | Open | Donut and legend use new colour |
| AT-7.4 | Dark theme | Open | Axes and grid use dark tokens |
