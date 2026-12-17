/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show } from "solid-js";

import { SourceGlyph } from "@/components/clips/source-mark";
import { Select, SelectContent, SelectItem, SelectPortal, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { accountLabel, type SocialConnection } from "@/lib/social-connections";
import type { VodChannel } from "@/lib/vod-studio";

export function ChannelPicture(props: { channel: Pick<VodChannel, "twitch_picture" | "twitch_name"> }) {
  return (
    <Show when={props.channel.twitch_picture} fallback={<SourceGlyph id="twitch" class="size-4" />}>
      {(src) => <img src={src()} alt="" referrerpolicy="no-referrer" class="size-5 rounded-full object-cover" />}
    </Show>
  );
}

export function YouTubeSelect(props: { accounts: SocialConnection[]; value: string | undefined; onChange(id: string): void; class?: string }) {
  return (
    <Select<SocialConnection>
      class={cx("min-w-0 shrink-0", props.class)}
      options={props.accounts}
      value={props.accounts.find((account) => account.id === props.value)}
      onChange={(account) => account && props.onChange(account.id)}
      optionValue="id"
      optionTextValue="handle"
      gutter={4}
      itemComponent={(item) => <SelectItem item={item.item}>{accountLabel(item.item.rawValue)}</SelectItem>}
    >
      <SelectTrigger aria-label={t("YouTube channel")} class="border border-(--border-input) focus-ring">
        <SelectValue<SocialConnection>>{(state) => accountLabel(state.selectedOption())}</SelectValue>
      </SelectTrigger>
      <SelectPortal>
        <SelectContent />
      </SelectPortal>
    </Select>
  );
}
