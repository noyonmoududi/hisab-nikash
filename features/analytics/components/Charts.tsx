"use client";

import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";

import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  type ChartConfig,
} from "@/components/ui/chart";
import { compactMoney, formatMoney, type MoneySettings } from "@/lib/domain/money";

import type { CumulativePoint } from "../view";

// Spec 07 FR-7.2–7.5, FR-7.7 › Charts: shadcn ChartContainer + Recharts. Series colours come
// from --chart-1 … --chart-5, category colours from the DB; the grid uses --border and the
// axis ticks --muted-foreground (ChartContainer), so both follow the light/dark theme.

const GRID = "var(--border)";

function Tip({ title, lines }: { title: React.ReactNode; lines: React.ReactNode[] }) {
  return (
    <div className="rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-sm">
      <p className="font-medium">{title}</p>
      {lines.map((l, i) => (
        <p key={i} className="tabular-nums">
          {l}
        </p>
      ))}
    </div>
  );
}

// ---------- FR-7.2 Monthly spending ----------

export type MonthDatum = { month: string; label: string; name: string; spent: number };

const monthlyConfig = {
  spent: { label: "Spent", color: "var(--chart-1)" },
} satisfies ChartConfig;

export function MonthlyChart({ data, money }: { data: MonthDatum[]; money: MoneySettings }) {
  return (
    <>
      <ChartContainer
        config={monthlyConfig}
        className="aspect-auto h-[240px] w-full"
        role="img"
        aria-label={`Spending by month, ${data.length} months`}
      >
        <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={6} />
          <YAxis
            width={52}
            tickLine={false}
            axisLine={false}
            tickCount={4}
            tickFormatter={(v: number) => compactMoney(v, money)}
          />
          <ChartTooltip
            cursor={false}
            content={({ active, payload }) => {
              const d = payload?.[0]?.payload as MonthDatum | undefined;
              return active && d ? (
                <Tip title={d.name} lines={[formatMoney(d.spent, money)]} />
              ) : null;
            }}
          />
          <Bar dataKey="spent" radius={4} maxBarSize={36}>
            {data.map((d, i) => (
              <Cell
                key={d.month}
                fill="var(--color-spent)"
                fillOpacity={i === data.length - 1 ? 1 : 0.5}
              />
            ))}
          </Bar>
        </BarChart>
      </ChartContainer>
      <ul className="sr-only">
        {data.map((d) => (
          <li key={d.month} data-testid="monthly-bar">
            {d.name}: {formatMoney(d.spent, money)}
          </li>
        ))}
      </ul>
    </>
  );
}

// ---------- FR-7.3 Where it went ----------

export type SliceDatum = { key: string; name: string; color: string; amount: number; pct: number };

export function CategoryDonut({ data, money }: { data: SliceDatum[]; money: MoneySettings }) {
  const empty = data.length === 0;
  return (
    <ChartContainer
      config={{}}
      className="aspect-auto h-[170px] w-full"
      role="img"
      aria-label={empty ? "No spending in this period" : "Spending by category"}
    >
      <PieChart>
        {empty ? null : (
          <ChartTooltip
            content={({ active, payload }) => {
              const d = payload?.[0]?.payload as SliceDatum | undefined;
              return active && d ? (
                <Tip title={d.name} lines={[`${formatMoney(d.amount, money)} · ${d.pct}%`]} />
              ) : null;
            }}
          />
        )}
        <Pie
          data={empty ? [{ key: "none", amount: 1 }] : data}
          dataKey="amount"
          nameKey="name"
          innerRadius="64%"
          outerRadius="100%"
          stroke="var(--card)"
          strokeWidth={2}
          isAnimationActive={!empty}
        >
          {empty ? (
            <Cell fill="var(--muted)" />
          ) : (
            data.map((d) => <Cell key={d.key} fill={d.color} data-testid="category-slice" />)
          )}
        </Pie>
      </PieChart>
    </ChartContainer>
  );
}

// ---------- FR-7.4 Cumulative spending ----------

export type CumulativeLabels = { current: string; previous: string };

export function CumulativeChart({
  data,
  labels,
  budget,
  money,
}: {
  data: CumulativePoint[];
  labels: CumulativeLabels;
  budget: number | null;
  money: MoneySettings;
}) {
  const config = {
    current: { label: labels.current, color: "var(--chart-1)" },
    previous: { label: labels.previous, color: "var(--chart-2)" },
  } satisfies ChartConfig;

  return (
    <ChartContainer
      config={config}
      className="aspect-auto h-[240px] w-full"
      role="img"
      aria-label={`Cumulative spending, ${labels.current} vs ${labels.previous}`}
    >
      <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis
          dataKey="day"
          tickLine={false}
          axisLine={false}
          tickMargin={6}
          interval="preserveStartEnd"
          minTickGap={12}
        />
        <YAxis
          width={52}
          tickLine={false}
          axisLine={false}
          tickCount={4}
          tickFormatter={(v: number) => compactMoney(v, money)}
        />
        <ChartTooltip
          content={({ active, payload, label }) =>
            active && payload?.length ? (
              <Tip
                title={`Day ${label}`}
                lines={payload
                  .filter((p) => p.value !== null && p.value !== undefined)
                  .map(
                    (p) =>
                      `${config[p.dataKey as keyof typeof config]?.label ?? p.name}: ${formatMoney(
                        Number(p.value),
                        money,
                      )}`,
                  )}
              />
            ) : null
          }
        />
        {budget !== null ? (
          <ReferenceLine
            y={budget}
            stroke="var(--chart-5)"
            strokeDasharray="2 3"
            ifOverflow="extendDomain"
            label={{
              value: `Budget ${compactMoney(budget, money)}`,
              position: "insideTopLeft",
              fill: "var(--muted-foreground)",
              fontSize: 11,
            }}
          />
        ) : null}
        <Area
          dataKey="current"
          type="monotone"
          stroke="var(--color-current)"
          strokeWidth={2.5}
          fill="var(--color-current)"
          fillOpacity={0.14}
          dot={false}
          connectNulls={false}
        />
        <Line
          dataKey="previous"
          type="monotone"
          stroke="var(--color-previous)"
          strokeWidth={1.5}
          strokeDasharray="4 4"
          dot={false}
          connectNulls={false}
        />
        <ChartLegend content={<ChartLegendContent />} />
      </ComposedChart>
    </ChartContainer>
  );
}

// ---------- FR-7.5 Payment methods ----------

export type MethodDatum = { name: string; spent: number };

const methodConfig = {
  spent: { label: "Spent", color: "var(--chart-1)" },
} satisfies ChartConfig;

export function MethodsChart({ data, money }: { data: MethodDatum[]; money: MoneySettings }) {
  if (data.length === 0)
    return (
      <p className="px-2 py-[22px] text-center text-sm text-muted-foreground">
        No expenses in this period.
      </p>
    );
  return (
    <ChartContainer
      config={methodConfig}
      className="aspect-auto w-full"
      style={{ height: Math.max(120, data.length * 30 + 30) }}
      role="img"
      aria-label="Spending by payment method"
    >
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid horizontal={false} stroke={GRID} />
        <XAxis
          type="number"
          tickLine={false}
          axisLine={false}
          tickCount={5}
          tickFormatter={(v: number) => compactMoney(v, money)}
        />
        <YAxis type="category" dataKey="name" width={88} tickLine={false} axisLine={false} />
        <ChartTooltip
          cursor={false}
          content={({ active, payload }) => {
            const d = payload?.[0]?.payload as MethodDatum | undefined;
            return active && d ? (
              <Tip title={d.name} lines={[formatMoney(d.spent, money)]} />
            ) : null;
          }}
        />
        <Bar dataKey="spent" fill="var(--color-spent)" radius={4} maxBarSize={18} />
      </BarChart>
    </ChartContainer>
  );
}
