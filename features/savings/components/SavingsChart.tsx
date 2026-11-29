"use client";

import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from "recharts";

import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { compactMoney, formatMoney, type MoneySettings } from "@/lib/domain/money";

// Spec 04 FR-4.8: net saved into goals per month for the last 6 months; positive months in
// green, negative in the "money out" colour (the design palette has no red).

export type ChartMonth = { label: string; net: number };

const config = {
  net: { label: "Saved", color: "var(--positive)" },
} satisfies ChartConfig;

type Props = { data: ChartMonth[]; money: MoneySettings };

export function SavingsChart({ data, money }: Props) {
  return (
    <ChartContainer
      config={config}
      className="aspect-auto h-[170px] w-full"
      role="img"
      aria-label={`Net saved per month: ${data
        .map((d) => `${d.label} ${formatMoney(d.net, money)}`)
        .join(", ")}`}
    >
      <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={6} />
        <YAxis
          width={52}
          tickLine={false}
          axisLine={false}
          tickCount={5}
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
        <Bar dataKey="net" radius={5} maxBarSize={40}>
          {data.map((d) => (
            <Cell key={d.label} fill={d.net >= 0 ? "var(--positive)" : "var(--money-out)"} />
          ))}
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}
