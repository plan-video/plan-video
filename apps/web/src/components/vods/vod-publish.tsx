/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createMemo, createSignal } from "solid-js";
import { toast } from "somoto";

import { allPosts } from "@/components/calendar/store";
import { PageToggle } from "@/components/dashboard/page-toggle";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { readChoices } from "@/lib/post-rules";
import { connectionsFor } from "@/lib/social-connections";
import { clockAt, dayKeyAt, momentOf, timeZone, zonedFormat } from "@/lib/time-zone";
import { fillTemplate, freeSlots, publishPart, uploadThumbnail, youtubeTitle, type QueuedPost, type ThumbTemplate, type VodPart, type VodPrivacy } from "@/lib/vod-studio";

import { defaultTemplate, thumbnailJpeg, ThumbnailEditor, ThumbnailPreview } from "./thumbnail";
import { YouTubeSelect } from "./vod-bits";
import { factsOf, settingsOf, sourcesOf, useVods } from "./vod-shared";

const PRIVACY = [
  { value: "public" as const, label: msg("Public") },
  { value: "unlisted" as const, label: msg("Unlisted") },
  { value: "private" as const, label: msg("Private") },
];

type When = { kind: "now" } | { kind: "at"; day: string; start: string };
type Upcoming = { at: number; title: string };

const field = "w-full rounded-md border border-(--border-input) bg-transparent px-2 text-sm text-foreground outline-none focus-ring placeholder:text-(--plane-text-placeholder)";

export function VodPublishDialog(props: { part: VodPart; onClose(): void }) {
  const vods = useVods();
  const zone = timeZone();
  const settings = () => settingsOf(vods.channel());
  const facts = () => factsOf(props.part, vods.channel(), vods.parts());
  const accounts = () => connectionsFor("youtube");
  const earlier = props.part.post;

  const [title, setTitle] = createSignal(youtubeTitle(earlier?.title ?? fillTemplate(settings().title, facts())));
  const [description, setDescription] = createSignal(earlier?.description ?? fillTemplate(settings().description, facts()));
  const [privacy, setPrivacy] = createSignal<VodPrivacy>(earlier?.privacy ?? settings().privacy);
  const [account, setAccount] = createSignal<string | undefined>(earlier?.account ?? settings().account ?? accounts()[0]?.id);
  const [when, setWhen] = createSignal<When>({ kind: "now" });
  const [thumb, setThumb] = createSignal<"template" | "upload" | "none">(settings().thumbnail === null ? "none" : "template");
  const [template, setTemplate] = createSignal<ThumbTemplate>(settings().thumbnail ?? defaultTemplate());
  const [editing, setEditing] = createSignal(false);
  const [upload, setUpload] = createSignal<{ file: File; url: string } | null>(null);
  const [busy, setBusy] = createSignal(false);
  const sources = sourcesOf(props.part.vod, props.part.start_s, props.part.end_s);

  /** Everything going out on the account: its scheduled posts, and parts still being cut. */
  const upcoming = createMemo<Upcoming[]>(() => {
    const id = account();
    if (!id) return [];
    const now = Date.now();
    const posts = allPosts()
      .filter((post) => post.status === "scheduled" && post.platforms.includes("youtube") && (readChoices(post.accounts).youtube ?? []).includes(id))
      .map((post) => ({ at: momentOf(post.day, post.start, post.timeZone ?? zone)?.getTime() ?? 0, title: post.title || t("Untitled post") }));
    const parts = vods
      .parts()
      .filter((part) => (part.state === "waiting" || part.state === "cutting") && part.post?.account === id && part.post.at && part.id !== props.part.id)
      .map((part) => ({ at: momentOf(part.post!.at!.day, part.post!.at!.start, part.post!.at!.timeZone)?.getTime() ?? 0, title: part.post!.title }));
    return [...posts, ...parts].filter((item) => item.at > now).sort((a, b) => a.at - b.at);
  });
  const slots = createMemo(() => freeSlots(settings().times, upcoming().map((item) => item.at), zone));
  const slotLabel = zonedFormat({ weekday: "short", hour: "numeric", minute: "2-digit" });
  const longLabel = zonedFormat({ weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const accountName = () => accounts().find((one) => one.id === account())?.handle ?? t("YouTube");

  const pickDate = (value: string) => {
    const [day, start] = value.split("T");
    if (day && start) setWhen({ kind: "at", day, start: start.slice(0, 5) });
  };
  const at = () => {
    const chosen = when();
    return chosen.kind === "at" ? momentOf(chosen.day, chosen.start, zone)?.getTime() : undefined;
  };
  const tooSoon = () => {
    const moment = at();
    return moment !== undefined && moment < Date.now() + 5 * 60_000;
  };

  const publish = async () => {
    const id = account();
    const name = youtubeTitle(title());
    if (!id || !name || tooSoon()) return;
    setBusy(true);
    try {
      let thumbnail = false;
      if (thumb() === "template") {
        await uploadThumbnail(props.part.id, await thumbnailJpeg(template(), facts(), sources));
        thumbnail = true;
      } else if (thumb() === "upload" && upload()) {
        await uploadThumbnail(props.part.id, upload()!.file);
        thumbnail = true;
      }
      const chosen = when();
      const post: QueuedPost = {
        title: name,
        description: description().slice(0, 5000),
        privacy: privacy(),
        account: id,
        thumbnail,
        at: chosen.kind === "at" ? { day: chosen.day, start: chosen.start, timeZone: zone } : null,
      };
      await publishPart(props.part.id, post);
      if (id !== settings().account) void vods.saveSettings({ account: id }).catch(() => {});
      await vods.refresh();
      toast(chosen.kind === "at" ? t("{title} goes up on {channel} at {time}", { title: name, channel: accountName(), time: longLabel.format(at()!) }) : t("{title} goes up on {channel} once it's cut", { title: name, channel: accountName() }));
      props.onClose();
    } catch (error) {
      toast.error(t("That video couldn't be sent"), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy() && props.onClose()}>
      <DialogPortal>
        <DialogContent class={cx("max-h-[calc(100dvh-2rem)] w-[min(1040px,calc(100%-2rem))] gap-0 overflow-y-auto p-0 sm:max-w-none", editing() && "w-[min(1240px,calc(100%-2rem))]")}>
          <div class="flex items-center gap-2 border-b border-(--plane-border-subtle) px-5 py-3">
            <DialogTitle class="text-sm font-medium">{t("Publish to YouTube")}</DialogTitle>
          </div>

          <div class="grid gap-6 p-5 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            <section class="flex min-w-0 flex-col gap-3">
              <div class="flex items-center gap-2">
                <h3 class="text-xs font-medium text-muted-foreground">{t("Thumbnail")}</h3>
                <span class="ml-auto" />
                <PageToggle
                  label={t("Thumbnail")}
                  options={[
                    { value: "template", label: msg("Template") },
                    { value: "upload", label: msg("Your own") },
                    { value: "none", label: msg("YouTube's") },
                  ]}
                  value={thumb()}
                  onChange={(value) => {
                    setThumb(value);
                    if (value !== "template") setEditing(false);
                  }}
                />
              </div>
              <Show when={thumb() === "template"}>
                <Show
                  when={editing()}
                  fallback={
                    <>
                      <ThumbnailPreview template={template()} facts={facts()} sources={sources} />
                      <div class="flex gap-2">
                        <Button variant="secondary" onClick={() => setEditing(true)}>
                          {t("Change for this video")}
                        </Button>
                      </div>
                    </>
                  }
                >
                  <ThumbnailEditor
                    template={template()}
                    facts={facts()}
                    sources={sources}
                    pictures={settings().pictures ?? []}
                    onChange={setTemplate}
                    onPictures={(pictures) => void vods.saveSettings({ pictures })}
                  />
                  <div class="flex gap-2">
                    <Button variant="secondary" onClick={() => setEditing(false)}>
                      {t("Done")}
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() =>
                        void vods
                          .saveSettings({ thumbnail: template() })
                          .then(() => toast(t("Saved as the channel's template")))
                          .catch((error) => toast.error(error instanceof Error ? error.message : String(error)))
                      }
                    >
                      {t("Keep as the channel's template")}
                    </Button>
                  </div>
                </Show>
              </Show>
              <Show when={thumb() === "upload"}>
                <label class="relative grid aspect-video w-full cursor-pointer place-items-center overflow-hidden rounded-lg border border-dashed border-(--plane-border-subtle) bg-(--plane-layer-1) text-sm text-muted-foreground hover:border-(--plane-border-strong)">
                  <Show when={upload()} fallback={<span>{t("Pick a JPEG or PNG, 1280 × 720, under 2 MB")}</span>}>
                    {(picked) => <img src={picked().url} alt="" class="absolute inset-0 size-full object-cover" />}
                  </Show>
                  <input
                    type="file"
                    accept="image/jpeg,image/png"
                    class="absolute inset-0 opacity-0"
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      if (!file) return;
                      if (file.size > 2 * 1024 ** 2) {
                        toast.error(t("YouTube takes thumbnails under 2 MB."));
                        return;
                      }
                      setUpload({ file, url: URL.createObjectURL(file) });
                    }}
                  />
                </label>
              </Show>
              <Show when={thumb() === "none"}>
                <p class="rounded-lg border border-(--plane-border-subtle) bg-(--plane-layer-1) px-3 py-6 text-center text-sm text-muted-foreground">{t("YouTube picks a frame from the video.")}</p>
              </Show>
            </section>

            <section class="flex min-w-0 flex-col gap-4">
              <label class="flex flex-col gap-1.5">
                <span class="flex items-center text-xs font-medium text-muted-foreground">
                  {t("Title")}
                  <span class={cx("ml-auto tabular-nums", title().length > 100 ? "text-destructive" : "")}>{title().length}/100</span>
                </span>
                <input class={cx(field, "h-8")} value={title()} maxlength={100} onInput={(event) => setTitle(event.currentTarget.value)} />
              </label>

              <div class="flex flex-col gap-1.5">
                <span class="text-xs font-medium text-muted-foreground">{t("Channel")}</span>
                <Show when={accounts().length} fallback={<p class="text-xs text-destructive">{t("Connect a YouTube channel in Connections first.")}</p>}>
                  <YouTubeSelect accounts={accounts()} value={account()} onChange={setAccount} />
                </Show>
              </div>

              <label class="flex flex-col gap-1.5">
                <span class="flex items-center text-xs font-medium text-muted-foreground">
                  {t("Description")}
                  <Show when={description()}>
                    <button type="button" class="ml-auto text-xs text-muted-foreground hover:text-foreground" onClick={() => setDescription("")}>
                      {t("Clear")}
                    </button>
                  </Show>
                </span>
                <textarea class={cx(field, "h-28 resize-y py-1.5")} value={description()} maxlength={5000} onInput={(event) => setDescription(event.currentTarget.value)} />
              </label>

              <div class="flex items-center gap-3">
                <span class="text-xs font-medium text-muted-foreground">{t("Visibility")}</span>
                <span class="ml-auto" />
                <PageToggle label={t("Visibility")} options={PRIVACY} value={privacy()} onChange={setPrivacy} />
              </div>

              <div class="flex flex-col gap-2">
                <span class="text-xs font-medium text-muted-foreground">{t("When")}</span>
                <div class="flex flex-wrap gap-1.5">
                  <SlotButton active={when().kind === "now"} onClick={() => setWhen({ kind: "now" })}>
                    {t("Now")}
                  </SlotButton>
                  <For each={slots()}>
                    {(slot) => (
                      <SlotButton active={when().kind === "at" && (when() as { day: string; start: string }).day === slot.day && (when() as { start: string }).start === slot.start} onClick={() => setWhen({ kind: "at", day: slot.day, start: slot.start })}>
                        {slotLabel.format(slot.at)}
                      </SlotButton>
                    )}
                  </For>
                  <label class={cx("relative flex h-7 cursor-pointer items-center rounded-md border px-2 text-xs", when().kind === "at" && !slots().some((slot) => slot.at === at()) ? "border-(--plane-accent-primary) text-foreground" : "border-(--plane-border-subtle) text-muted-foreground hover:text-foreground")}>
                    {when().kind === "at" && !slots().some((slot) => slot.at === at()) ? longLabel.format(at() ?? Date.now()) : t("Pick a time")}
                    <input
                      type="datetime-local"
                      class="absolute inset-0 cursor-pointer opacity-0"
                      min={`${dayKeyAt(Date.now(), zone)}T${clockAt(Date.now(), zone)}`}
                      onChange={(event) => pickDate(event.currentTarget.value)}
                      aria-label={t("Pick a time")}
                    />
                  </label>
                </div>
                <p class={cx("text-xs", tooSoon() ? "text-destructive" : "text-muted-foreground")}>
                  {tooSoon()
                    ? t("Pick a time at least a few minutes away.")
                    : when().kind === "now"
                      ? t("Goes up once it's cut from the stream, usually within half an hour.")
                      : privacy() === "public"
                        ? t("Uploaded ahead as private, then YouTube makes it public at that time.")
                        : privacy() === "unlisted"
                          ? t("Uploaded ahead as private, then YouTube makes it unlisted at that time.")
                          : t("Uploaded a few hours ahead, and stays private.")}
                </p>
              </div>

              <Show when={upcoming().length}>
                <div class="flex flex-col gap-1.5">
                  <span class="text-xs font-medium text-muted-foreground">{t("Coming up on {channel}", { channel: accountName() })}</span>
                  <div class="flex flex-col divide-y divide-(--plane-border-subtle) rounded-lg border border-(--plane-border-subtle)">
                    <For each={upcoming().slice(0, 4)}>
                      {(item) => (
                        <div class="flex items-center gap-3 px-3 py-2 text-xs">
                          <span class="w-32 shrink-0 text-muted-foreground tabular-nums">{longLabel.format(item.at)}</span>
                          <span class="min-w-0 truncate text-foreground">{item.title}</span>
                        </div>
                      )}
                    </For>
                  </div>
                </div>
              </Show>
            </section>
          </div>

          <div class="flex items-center justify-end gap-2 border-t border-(--plane-border-subtle) px-5 py-3">
            <span class="mr-auto text-xs text-muted-foreground">{t("{used} of {allowance} streams this month", { used: vods.used(), allowance: vods.allowance() })}</span>
            <Button variant="ghost" disabled={busy()} onClick={() => props.onClose()}>
              {t("Cancel")}
            </Button>
            <Button class="px-3" disabled={busy() || !account() || !youtubeTitle(title()) || tooSoon() || (thumb() === "upload" && !upload())} aria-busy={busy()} onClick={() => void publish()}>
              {busy() ? t("Sending…") : when().kind === "now" ? t("Publish") : t("Schedule")}
            </Button>
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function SlotButton(props: { active: boolean; onClick(): void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={props.active}
      class={cx("h-7 rounded-md border px-2 text-xs tabular-nums outline-none focus-ring", props.active ? "border-(--plane-accent-primary) bg-(--plane-layer-transparent-active) text-foreground" : "border-(--plane-border-subtle) text-muted-foreground hover:text-foreground")}
      onClick={() => props.onClick()}
    >
      {props.children}
    </button>
  );
}
