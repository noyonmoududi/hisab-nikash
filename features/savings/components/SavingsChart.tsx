"use client";

import { Bar, BarChart, Cell, ReferenceLine, XAxis, YAxis } from "recharts";

import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { formatMoney, type MoneySettings } from "@/lib/domain/money";

// Spec 04 FR-4.8 (T4.3): one goal's net saved per month for the last 6 months, as a mini bar
// graph on its card. Months that added money use the goal's stripe colour, months that took
// money out the "money out" colour. No Y axis or grid: a zero line, month initials, and the
// tooltip gives each month's amount.

export type ChartMonth = { label: string; net: number };

const config = {
  net: { label: "Saved", color: "var(--positive)" },
} satisfies ChartConfig;

type Props = {
  data: ChartMonth[];
  money: MoneySettings;
  /** The goal's stripe colour, for positive months. */
  color?: string;
  /** For the image's accessible name, e.g. "New phone". */
  name?: string;
  height?: number;
};

export function SavingsChart({ data, money, color = "var(--positive)", name, height = 56 }: Props) {
  return (
    <ChartContainer
      config={config}
      className="aspect-auto w-full text-[10.5px]"
      style={{ height }}
      role="img"
      aria-label={`${name ? `${name}: net` : "Net"} saved per month: ${data
        .map((d) => `${d.label} ${formatMoney(d.net, money)}`)
        .join(", ")}`}
    >
      <BarChart data={data} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tickMargin={2}
          height={14}
          interval={0}
        />
        {/* Hidden, but keeps 0 in range so negative months hang below the zero line. */}
        <YAxis
          hide
          domain={[(min: number) => Math.min(0, min), (max: number) => Math.max(0, max)]}
        />
        <ReferenceLine y={0} stroke="var(--border)" />
        <ChartTooltip
          cursor={false}
          content={({ active, payload, label }) =>
            active && payload?.length ? (
              <div className="rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-sm">
                <p className="font-medium">{label}</p>
                <p className="tabular-nums">{formatMoney(Number(payload[0]!.value), money)}</p>
              </div>
            ) : null
          }
        />
        <Bar dataKey="net" radius={3} maxBarSize={16}>
          {data.map((d) => (
            <Cell key={d.label} fill={d.net >= 0 ? color : "var(--money-out)"} />
          ))}
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}
