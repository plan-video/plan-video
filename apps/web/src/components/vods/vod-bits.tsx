/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show } from "solid-js";

import { SourceGlyph, SourceMark } from "@/components/clips/source-mark";
import { Select, SelectContent, SelectItem, SelectPortal, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { accountLabel, type SocialConnection } from "@/lib/social-connections";
import type { VodChannel } from "@/lib/vod-studio";

export function ChannelPicture(props: { channel: Pick<VodChannel, "twitch_picture" | "twitch_name">; class?: string }) {
  return (
    <Show when={props.channel.twitch_picture} fallback={props.class ? <SourceMark id="twitch" class={cx(props.class, "rounded-full")} /> : <SourceGlyph id="twitch" class="size-4" />}>
      {(src) => <img src={src()} alt="" referrerpolicy="no-referrer" class={cx("rounded-full object-cover", props.class ?? "size-5")} />}
    </Show>
  );
}

/** What a stream's bar has where nothing goes up. */
export const HATCH = "repeating-linear-gradient(135deg, var(--plane-layer-3) 0 4px, transparent 4px 8px)";

const CONNECT: SocialConnection = { id: "connect", platform: "youtube", handle: "", connectedAt: "" };

const nameOf = (account: SocialConnection) => (account === CONNECT ? t("Connect another") : accountLabel(account));

/** `onConnect`: the list ends with a way to connect one more. */
export function YouTubeSelect(props: { accounts: SocialConnection[]; value: string | undefined; onChange(id: string): void; onConnect?(): void; class?: string; triggerClass?: string }) {
  return (
    <Select<SocialConnection>
      class={cx("min-w-0 shrink-0", props.class)}
      options={props.onConnect ? [...props.accounts, CONNECT] : props.accounts}
      value={props.accounts.find((account) => account.id === props.value) ?? null}
      placeholder={t("Pick a channel")}
      onChange={(account) => account && (account === CONNECT ? props.onConnect?.() : account.id !== props.value && props.onChange(account.id))}
      optionValue="id"
      optionTextValue={nameOf}
      gutter={4}
      itemComponent={(item) => <SelectItem item={item.item}>{nameOf(item.item.rawValue)}</SelectItem>}
    >
      <SelectTrigger aria-label={t("YouTube channel")} class={cx("border border-(--border-input) focus-ring", props.triggerClass)}>
        <SelectValue<SocialConnection>>{(state) => accountLabel(state.selectedOption())}</SelectValue>
      </SelectTrigger>
      <SelectPortal>
        <SelectContent />
      </SelectPortal>
    </Select>
  );
}
