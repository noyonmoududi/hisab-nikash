import type { Metadata } from "next";

import { PageHeader } from "@/components/shell/PageHeader";
import { CategoriesCard } from "@/features/settings/components/CategoriesCard";
import { DataCard } from "@/features/settings/components/DataCard";
import { GeneralSettingsForm } from "@/features/settings/components/GeneralSettingsForm";
import { MethodsCard } from "@/features/settings/components/MethodsCard";
import { PeopleCard } from "@/features/settings/components/PeopleCard";
import { SettingsPanel } from "@/features/settings/components/SettingsPanel";
import { getOptionLists, getSettings, hasDemoData } from "@/features/settings/queries";
import { aiModelLabel } from "@/lib/ai";
import { requireUser } from "@/lib/auth/require-user";

export const metadata: Metadata = { title: "Settings · HisabNikash" };

// Spec 09; tasks T3.1 (General) and T3.2 (option lists). Spec 10 / T8.1: the Data card
// (backup, restore, example data, delete all) is a full-width third row.
// Spec 11 FR-11.10: a read-only "AI model" line under General says where AI requests go.
// Layout from the design prototype: two `.grid.two` rows of panels,
// General | Payment methods, then Expense categories | People & lenders.

const ROW = "grid grid-cols-1 gap-3.5 min-[901px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]";

export default async function SettingsPage() {
  const user = await requireUser();
  const [settings, lists, hasDemo] = await Promise.all([
    getSettings(user.id),
    getOptionLists(user.id),
    hasDemoData(user.id),
  ]);
  const methods = lists.methods.map(({ id, name }) => ({ id, name }));
  const aiModel = aiModelLabel();

  return (
    <div className="flex flex-col gap-[18px]">
      <PageHeader
        title="Settings"
        description="Set your preferences and edit the lists that appear in every form: categories, payment methods and people."
      />

      <div className={ROW}>
        <SettingsPanel id="settings-general" title="General">
          {/* Keyed so a default moved by deleting a method (FR-9.6) shows up in the form. */}
          <GeneralSettingsForm
            key={settings.defaultMethodId ?? ""}
            settings={settings}
            methods={methods}
          />
          {aiModel ? (
            <p className="mt-3 text-[12.5px] text-muted-foreground">AI model: {aiModel}</p>
          ) : null}
        </SettingsPanel>
        <MethodsCard methods={lists.methods} />
      </div>

      <div className={ROW}>
        <CategoriesCard categories={lists.categories} />
        <PeopleCard people={lists.people} />
      </div>

      <DataCard hasDemo={hasDemo} />
    </div>
  );
}
