/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate, useSearchParams } from "@solidjs/router";
import { For, Match, Show, Switch, createMemo, createSignal } from "solid-js";
import { toast } from "somoto";

import { EventPopover } from "@/components/calendar/event-popover";
import { postAsEvent } from "@/components/calendar/store";
import type { SelectedEvent } from "@/components/calendar/types";
import { SMALL_MENU } from "@/components/clips/clip-list";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { CHAT_BACKDROPS, CHAT_SIZES, chatLookOf, type ChatLook } from "@/lib/vod-chat-draw";
import { deletePart, downloadPart, type VodPart } from "@/lib/vod-studio";
import { placedEdge } from "@/lib/vod-workspace";

import { EdgeRow, FIELD, PickRow, Row, SwitchRow, VodCard } from "./vod-card";
import { isReady, said, type Desk } from "./vod-desk";
import { nameOf, postOf, statusOf, stretchOf } from "./vod-parts";
import { publishRoute, useVods } from "./vod-shared";

const SIZES = { small: msg("Small"), medium: msg("Medium"), large: msg("Large") };
const BACKDROPS = { twitch: msg("Dark"), dim: msg("See-through"), none: msg("None") };
export const WIDE = "h-7 min-w-0 flex-1 px-2 text-[11px]! pointer-coarse:h-9";

/** How chat looks on the video, for every video with chat on this channel. */
function ChatLookRows() {
  const vods = useVods();
  const look = () => chatLookOf(vods.channel()?.settings.chat);
  const set = (patch: Partial<ChatLook>) => void vods.saveSettings({ chat: { ...look(), ...patch } }).catch(said);
  return (
    <div class="flex flex-col gap-1.5">
      <PickRow label={t("Size")} options={CHAT_SIZES} value={look().size} name={(size) => t(SIZES[size])} onChange={(size) => set({ size })} />
      <PickRow label={t("Background")} options={CHAT_BACKDROPS} value={look().background} name={(background) => t(BACKDROPS[background])} onChange={(background) => set({ background })} />
      <SwitchRow label={t("Badges")} checked={look().badges} onChange={(badges) => set({ badges })} />
      <SwitchRow label={t("Fade")} checked={look().fade} onChange={(fade) => set({ fade })} />
      <p class="text-[10px] leading-4 text-muted-foreground">{t("Drag the chat on the video to move it. Every video with chat looks like this.")}</p>
    </div>
  );
}

/** The stream's videos, the open one's settings under its picture. */
export function VideoList(props: { desk: Desk; position(): number; onPress(id: string): void; onPeek(id: string): void; onSeek(at: number): void }) {
  const desk = props.desk;
  const vods = useVods();
  const navigate = useNavigate();
  const [, setParams] = useSearchParams();
  const [showDismissed, setShowDismissed] = createSignal(false);
  const [opened, setOpened] = createSignal<SelectedEvent | null>(null);
  const [looks, setLooks] = createSignal(false);
  const ids = createMemo(() => [...desk.saved(), ...(showDismissed() ? desk.dismissed() : [])].map((part) => part.id), undefined, { equals: (a, b) => a.length === b.length && a.every((id, i) => id === b[i]) });
  const waiting = () => desk.saved().filter(isReady);

  const publish = async (part: VodPart) => {
    if (await desk.edits.flush()) navigate(publishRoute(part));
  };
  const place = (part: VodPart, edge: "start" | "end", at: number) => {
    const to = placedEdge(desk.edits.of(part), edge, at, desk.seconds());
    desk.edits.move(part.id, to);
    props.onSeek(to[edge]);
  };
  /** Whether the words said at `at` are known: a live stream goes on past what's been heard. */
  const words = (at: number) => {
    const heard = desk.heard();
    return heard?.state === "ready" && at <= heard.seconds ? heard.id : null;
  };

  return (
    <>
      <ul class="grid min-h-0 flex-1 grid-cols-1 content-start items-start gap-2 overflow-y-auto p-2 pt-0.5 @min-[500px]:grid-cols-2 [&>:only-child]:col-span-full">
        <For each={ids()}>
          {(id) => {
            const part = createMemo((last?: VodPart) => vods.parts().find((one) => one.id === id) ?? last!);
            const number = () => desk.saved().findIndex((one) => one.id === id) + 1;
            const shown = () => desk.edits.of(part());
            const status = () => statusOf(part());
            const active = () => desk.picked()?.id === id;
            const post = () => postOf(part());
            return (
              <VodCard
                vod={desk.vod}
                board={desk.stream().storyboard}
                still={desk.stream().thumb}
                title={nameOf({ ...part(), label: shown().label }, number(), desk.saved().length)}
                start={shown().start}
                end={shown().end}
                number={number()}
                ready={isReady(part())}
                faded={part().state === "dismissed"}
                progress={part().state === "cutting" ? (part().progress ?? 0) : null}
                facts={
                  <Show when={(part().state !== "suggested" || part().auto || part().error) && part().state !== "dismissed"} fallback={stretchOf(shown().start, shown().end)}>
                    <Show when={status().clock}>
                      <Icon name="clock" class="size-3 shrink-0" />
                    </Show>
                    <span class={cx("truncate first-letter:uppercase", status().failed && "font-medium text-red-300")}>{status().short}</span>
                  </Show>
                }
                active={active()}
                onPress={() => props.onPress(id)}
                onPeek={() => props.onPeek(id)}
              >
                <Switch>
                  <Match when={part().state === "dismissed"}>
                    <Button variant="secondary" class="h-7 px-2 text-[11px]! pointer-coarse:h-9" disabled={desk.busy()} onClick={() => void desk.bringBack([part()])}>
                      {t("Bring back")}
                    </Button>
                  </Match>
                  <Match when={isReady(part())}>
                    <Show when={(part().state === "failed" || part().state === "suggested") && part().error}>{(why) => <p class="text-[11px] leading-4 text-pretty text-destructive">{why()}</p>}</Show>
                    <Row label={t("Name")}>
                      <input
                        class={cx(FIELD, "px-2 pointer-coarse:h-9")}
                        value={shown().label}
                        maxlength={100}
                        aria-label={t("Name")}
                        placeholder={nameOf({ ...part(), label: "" }, number(), desk.saved().length)}
                        onInput={(event) => desk.edits.change(id, { label: event.currentTarget.value })}
                        onKeyDown={(event) => (event.key === "Enter" || event.key === "Escape") && event.currentTarget.blur()}
                      />
                    </Row>
                    <EdgeRow edge="start" at={shown().start} stream={words(shown().start)} onPlace={(at) => place(part(), "start", at)} onPlayhead={() => place(part(), "start", Math.floor(props.position()))} />
                    <EdgeRow edge="end" at={shown().end} stream={words(shown().end)} onPlace={(at) => place(part(), "end", at)} onPlayhead={() => place(part(), "end", Math.ceil(props.position()))} />
                    <SwitchRow label={t("Chat on video")} checked={shown().chat} onChange={(chat) => desk.edits.change(id, { chat })}>
                      <Show when={shown().chat}>
                        <button
                          type="button"
                          aria-label={t("How chat looks")}
                          title={t("How chat looks")}
                          aria-expanded={looks()}
                          class="grid size-6 place-items-center rounded text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-ring aria-expanded:bg-accent aria-expanded:text-foreground"
                          onClick={() => setLooks((on) => !on)}
                        >
                          <PlaneIcon name="preferences" class="size-3.5" />
                        </button>
                      </Show>
                    </SwitchRow>
                    <Show when={shown().chat && looks()}>
                      <ChatLookRows />
                    </Show>
                    <div class="flex gap-1.5">
                      <Button variant="secondary" class="size-7 shrink-0 p-0 pointer-coarse:size-9" aria-label={t("Dismiss")} title={t("Dismiss")} disabled={desk.busy()} onClick={() => void desk.dismiss([part()])}>
                        <Icon name="eye-off" class="size-3.5" />
                      </Button>
                      <Button class={WIDE} disabled={desk.busy()} onClick={() => void publish(part())}>
                        {part().state === "failed" ? t("Try again") : t("Publish")}
                      </Button>
                    </div>
                  </Match>
                  <Match when={true}>
                    <p class={cx("text-[11px] leading-4 text-pretty first-letter:uppercase", status().failed ? "text-destructive" : "text-foreground")}>{status().long}</p>
                    <p class="-mt-1 text-[10px] text-muted-foreground tabular-nums">{stretchOf(part().start_s, part().end_s)}</p>
                    <Show when={part().state === "waiting"}>
                      <Button
                        variant="secondary"
                        class="h-7 px-2 text-[11px]! pointer-coarse:h-9"
                        disabled={desk.busy()}
                        onClick={() =>
                          void desk.act(async () => {
                            await deletePart(id);
                            toast(t("Stopped. The stream still counts this month."));
                          })
                        }
                      >
                        {t("Stop")}
                      </Button>
                    </Show>
                    <Show when={part().state === "done"}>
                      <div class="flex gap-1.5">
                        <Show when={!part().cleared_at}>
                          <Button variant="secondary" class={WIDE} onClick={() => void downloadPart(id).catch(said)}>
                            {t("Download")}
                          </Button>
                        </Show>
                        <Button
                          variant="secondary"
                          class={WIDE}
                          onClick={(event) => {
                            const found = post();
                            if (found) setOpened({ anchor: event.currentTarget.getBoundingClientRect(), event: postAsEvent(found) });
                            else setParams({ dashboard: "calendar", tab: undefined, stream: undefined, channel: undefined });
                          }}
                        >
                          {post() ? t("Open post") : t("Calendar")}
                        </Button>
                      </div>
                    </Show>
                  </Match>
                </Switch>
              </VodCard>
            );
          }}
        </For>
        <Show when={desk.dismissed().length}>
          <li>
            <button
              type="button"
              aria-pressed={showDismissed()}
              class="flex h-7 w-full items-center justify-center gap-1.5 rounded-md text-[11px] text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-ring"
              onClick={() => setShowDismissed((on) => !on)}
            >
              <Icon name={showDismissed() ? "eye-on" : "eye-off"} class="size-3.5" />
              {showDismissed() ? t("Hide dismissed") : t("Dismissed ({count})", { count: desk.dismissed().length })}
            </button>
          </li>
        </Show>
      </ul>
      <div class="flex shrink-0 gap-1.5 border-t border-(--plane-border-subtle) p-2">
        <Button variant="secondary" class={WIDE} disabled={desk.busy()} onClick={() => desk.setAgain(true)}>
          {t("Split again")}
        </Button>
        <Show when={waiting().length > 1}>
          <DropdownMenu placement="top-end">
            <DropdownMenuTrigger as={Button} variant="secondary" class="size-7 shrink-0 p-0 pointer-coarse:size-9" aria-label={t("More")} title={t("More")}>
              <Icon name="more-three-dots-small-horizontal" class="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuPortal>
              <DropdownMenuContent class={SMALL_MENU}>
                <DropdownMenuItem tone="neutral" onSelect={() => void desk.dismiss(waiting())}>
                  {t("Dismiss all")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenu>
        </Show>
      </div>
      <Show when={opened()} keyed>
        {(current) => <EventPopover selected={current} onClose={() => setOpened(null)} />}
      </Show>
    </>
  );
}
