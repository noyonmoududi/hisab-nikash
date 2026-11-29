"use client";

import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from "recharts";

import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { compactMoney, formatMoney, type MoneySettings } from "@/lib/domain/money";

// Spec 06 FR-6.4: daily spending for the last 30 days; today's bar in full accent, the others
// at 50% opacity.

export type ChartDay = { date: string; label: string; spent: number };

const config = {
  spent: { label: "Spent", color: "var(--primary)" },
} satisfies ChartConfig;

type Props = { data: ChartDay[]; today: string; money: MoneySettings };

export function DailySpendingChart({ data, today, money }: Props) {
  return (
    <ChartContainer
      config={config}
      className="aspect-auto h-[170px] w-full"
      role="img"
      aria-label={`Daily spending, last ${data.length} days. Today ${formatMoney(
        data.at(-1)?.spent ?? 0,
        money,
      )}.`}
    >
      <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tickMargin={6}
          interval="preserveStartEnd"
          minTickGap={16}
        />
        <YAxis
          width={52}
          tickLine={false}
          axisLine={false}
          tickCount={4}
          tickFormatter={(v: number) => compactMoney(v, money)}
        />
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
        <Bar dataKey="spent" radius={4} maxBarSize={18}>
          {data.map((d) => (
            <Cell key={d.date} fill="var(--color-spent)" fillOpacity={d.date === today ? 1 : 0.5} />
          ))}
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}
