import type { Metadata } from "next";

import { PageHeader } from "@/components/shell/PageHeader";
import { GeneralSettingsForm } from "@/features/settings/components/GeneralSettingsForm";
import { getSettings, listMethods } from "@/features/settings/queries";
import { requireUser } from "@/lib/auth/require-user";

export const metadata: Metadata = { title: "Settings · HisabNikash" };

// Spec 09; task T3.1 (General). T3.2 adds the option-list cards, spec 10 the Data card.
// Layout from the design prototype: `.grid.two` of panels.

export default async function SettingsPage() {
  const user = await requireUser();
  const [settings, methods] = await Promise.all([getSettings(user.id), listMethods(user.id)]);

  return (
    <div className="flex flex-col gap-[18px]">
      <PageHeader
        title="Settings"
        description="Set your preferences and edit the lists that appear in every form: categories, payment methods and people."
      />

      <div className="grid grid-cols-1 gap-3.5 min-[901px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section
          aria-labelledby="settings-general"
          className="min-w-0 rounded-[18px] border bg-card px-[18px] py-4"
        >
          <h2 id="settings-general" className="mb-2.5 font-heading text-base font-semibold">
            General
          </h2>
          <GeneralSettingsForm settings={settings} methods={methods} />
        </section>
      </div>
    </div>
  );
}
