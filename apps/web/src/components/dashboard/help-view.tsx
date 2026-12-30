/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show } from "solid-js";
import { toast } from "somoto";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { useAuth } from "@/context/auth";
import { t } from "@/lib/i18n";
import { smoothly } from "@/lib/motion";
import { reopenOnboarding } from "@/lib/onboarding";
import { CHANGELOG_URL, COMMUNITY_URL, DOCS_URL } from "@/lib/site-links";
import { site } from "@/lib/site";
import { activeShared } from "@/lib/workspaces";

import { DashboardSupportForm, createSupportDraft } from "./support-form";
import {
  DashboardInfoActionRow,
  DashboardLabelValue,
  DashboardDividedStack,
  DashboardScrollView,
  DashboardSurfaceSection,
} from "./shared";

type DashboardHelpExternalRowProps = {
  label: string;
  href: string;
};

function DashboardHelpExternalRow(props: DashboardHelpExternalRowProps) {
  return (
    <a href={props.href} target="_blank" rel="noreferrer" class="group flex h-5 w-full items-center gap-4 rounded-sm text-[14px] text-foreground outline-none focus-ring">
      <span class="min-w-0 flex-1 truncate text-left">
        {props.label}
      </span>
      <Icon name="external-link" class="text-muted-foreground transition-colors group-hover:text-foreground" />
    </a>
  );
}

type DashboardHelpUserIdRowProps = {
  value: string;
  onCopy: () => void;
};

function DashboardHelpUserIdRow(props: DashboardHelpUserIdRowProps) {
  return (
    <div class="flex flex-col gap-4 sm:flex-row sm:items-center">
      <DashboardLabelValue
        label={t("User id")}
        value={props.value}
        valueClass="truncate text-[13px]"
      />
      <Button variant="secondary" onClick={props.onCopy}>
        {t("Copy")}
      </Button>
    </div>
  );
}

export function DashboardHelpView() {
  const auth = useAuth();
  const userId = () => auth.user()?.id ?? "";
  const supportDraft = createSupportDraft();

  const copyUserId = async () => {
    const id = userId();
    if (!id) return;

    try {
      await navigator.clipboard.writeText(id);
      toast(t("Copied!"), { description: t("The user id has been copied to your clipboard.") });
    } catch (error) {
      toast(t("Failed to copy"), { description: error instanceof Error ? error.message : t("Unknown error") });
    }
  };

  return (
    <DashboardScrollView>
      {/* Another's workspace isn't this person's to name or connect accounts to. */}
      <Show when={!auth.isGuest() && !activeShared() && userId()}>
        <DashboardSurfaceSection title={t("Get started")}>
          <DashboardInfoActionRow
            title={t("Setup guide")}
            description={t("Name your workspace, choose your look, connect your accounts and set your posting times.")}
            action={
              <Button
                variant="secondary"
                onClick={() =>
                  smoothly(async () => {
                    await import("./onboarding-view");
                    reopenOnboarding(userId());
                  })
                }
              >
                {t("Open")}
              </Button>
            }
          />
        </DashboardSurfaceSection>
      </Show>

      <DashboardSurfaceSection title={t("Resources")}>
        <DashboardDividedStack>
          <Show when={site}>
            <DashboardHelpExternalRow label={t("Docs")} href={DOCS_URL} />
            <DashboardHelpExternalRow label={t("What's new")} href={CHANGELOG_URL} />
          </Show>
          <DashboardHelpExternalRow label={t("Discord community")} href={COMMUNITY_URL} />
        </DashboardDividedStack>
      </DashboardSurfaceSection>

      <DashboardSurfaceSection title={t("Support")}>
        <DashboardDividedStack>
          <DashboardSupportForm draft={supportDraft} />
          <Show when={userId()}>
            <DashboardHelpUserIdRow value={userId()} onCopy={copyUserId} />
          </Show>
        </DashboardDividedStack>
      </DashboardSurfaceSection>
    </DashboardScrollView>
  );
}

