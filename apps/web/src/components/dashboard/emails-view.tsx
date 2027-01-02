/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal } from "solid-js";
import { toast } from "somoto";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectPortal, SelectTrigger, SelectValue } from "@/components/ui/select";
import { type ClipsReadyEmail, type EmailPreferenceColumn, useAuth } from "@/context/auth";
import { msg, t } from "@/lib/i18n";

import { DashboardDividedStack, DashboardInfoActionRow, DashboardScrollView, DashboardSurfaceCard, DashboardSurfaceSection, DashboardToggleRow } from "./shared";

const SWITCHES: readonly EmailPreferenceColumn[] = [
  "post_alerts_enabled",
  "founder_notes_enabled",
  "vod_review_enabled",
  "vod_posted_enabled",
  "product_updates_enabled",
  "marketing_announcements_enabled",
];

const CLIPS_READY_CHOICES: { id: ClipsReadyEmail; label: string }[] = [
  { id: "always", label: msg("Always") },
  { id: "closed", label: msg("If plan.video is closed") },
  { id: "never", label: msg("Never") },
];

export function DashboardEmailsView() {
  const auth = useAuth();
  // What was just picked, shown until the save comes back so a switch doesn't flick back while it saves.
  const [pending, setPending] = createSignal<Partial<Record<EmailPreferenceColumn, boolean>>>({});
  const [pendingClips, setPendingClips] = createSignal<ClipsReadyEmail | null>(null);

  const saved = (column: EmailPreferenceColumn) => {
    if (column === "post_alerts_enabled") return auth.postAlertsEnabled();
    if (column === "founder_notes_enabled") return auth.founderNotesEnabled();
    if (column === "vod_review_enabled") return auth.vodReviewEnabled();
    if (column === "vod_posted_enabled") return auth.vodPostedEnabled();
    if (column === "product_updates_enabled") return auth.productUpdatesEnabled();
    return auth.marketingAnnouncementsEnabled();
  };
  const on = (column: EmailPreferenceColumn) => pending()[column] ?? saved(column);
  const clipsReady = () => pendingClips() ?? auth.clipsReadyEmail();
  const anyOn = () => SWITCHES.some(on) || clipsReady() !== "never";

  const setSwitch = async (column: EmailPreferenceColumn, enabled: boolean) => {
    setPending((current) => ({ ...current, [column]: enabled }));
    const { error } = await auth.setEmailPreference(column, enabled);
    setPending(({ [column]: _, ...rest }) => rest);
    return error;
  };
  const setClips = async (choice: ClipsReadyEmail) => {
    setPendingClips(choice);
    const { error } = await auth.setClipsReadyEmail(choice);
    setPendingClips(null);
    return error;
  };
  const fail = (error: string | null) => {
    if (error) toast.error(t("Action failed"), { description: error });
  };

  const setAll = async (enabled: boolean) => {
    const errors = await Promise.all([
      ...SWITCHES.filter((column) => on(column) !== enabled).map((column) => setSwitch(column, enabled)),
      ...((clipsReady() === "never") === enabled ? [setClips(enabled ? "always" : "never")] : []),
    ]);
    fail(errors.find(Boolean) ?? null);
  };

  const switchRow = (column: EmailPreferenceColumn, title: string, description: string) => (
    <DashboardToggleRow title={title} description={description} label={t("Email preference: {name}", { name: title })} checked={on(column)} onChange={(enabled) => void setSwitch(column, enabled).then(fail)} />
  );

  return (
    <DashboardScrollView>
      <DashboardSurfaceCard>
        <DashboardInfoActionRow
          title={t("Choose which emails plan.video sends you")}
          description={t("Changes save right away and apply to every workspace.")}
          action={
            <Button variant="secondary" class="shrink-0" onClick={() => void setAll(!anyOn())}>
              {anyOn() ? t("Turn all off") : t("Turn all on")}
            </Button>
          }
        />
      </DashboardSurfaceCard>

      <DashboardSurfaceSection title={t("Notifications")}>
        <DashboardDividedStack>
          {switchRow("post_alerts_enabled", t("Post problems"), t("When a scheduled post or a VOD Studio part doesn't go out, or an account's login runs out."))}
          <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
            <div class="min-w-0 flex-1 pr-4">
              <span class="block text-[14px] leading-5 text-foreground">{t("Clips ready")}</span>
              <span class="mt-0.5 block text-[13px] leading-5 text-muted-foreground">{t("When Clip Studio finishes finding clips in a stream.")}</span>
            </div>
            <Select<(typeof CLIPS_READY_CHOICES)[number]>
              class="w-full shrink-0 sm:w-48"
              options={CLIPS_READY_CHOICES}
              value={CLIPS_READY_CHOICES.find((choice) => choice.id === clipsReady())}
              onChange={(choice) => choice && void setClips(choice.id).then(fail)}
              optionValue="id"
              optionTextValue="label"
              gutter={4}
              itemComponent={(itemProps) => <SelectItem item={itemProps.item}>{t(itemProps.item.rawValue.label)}</SelectItem>}
            >
              <SelectTrigger aria-label={t("Email preference: {name}", { name: t("Clips ready") })} class="border border-(--border-input) focus-ring">
                <SelectValue<(typeof CLIPS_READY_CHOICES)[number]>>{(state) => t(state.selectedOption()?.label ?? "")}</SelectValue>
              </SelectTrigger>
              <SelectPortal>
                <SelectContent />
              </SelectPortal>
            </Select>
          </div>
          {switchRow("vod_review_enabled", t("New streams to review"), t("When a stream Auto-scan went through is ready to publish."))}
          {switchRow("vod_posted_enabled", t("Videos on YouTube"), t("When a stream's videos from VOD Studio are up on your YouTube channel."))}
        </DashboardDividedStack>
      </DashboardSurfaceSection>

      <DashboardSurfaceSection title={t("From plan.video")}>
        <DashboardDividedStack>
          {switchRow("founder_notes_enabled", t("Notes from the founder"), t("A few short personal notes from Cihan, who makes plan.video, like a hello when you start a free trial."))}
          {switchRow("product_updates_enabled", t("Product updates"), t("New features and important changes."))}
          {switchRow("marketing_announcements_enabled", t("Marketing & announcements"), t("Offers and news about plan.video."))}
        </DashboardDividedStack>
      </DashboardSurfaceSection>

      <p class="-mt-6 text-[13px] leading-5 text-muted-foreground">
        {t("Sign-in links, password resets and emails about your payments always come, because your account needs them.")}
      </p>
    </DashboardScrollView>
  );
}
