/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Match, Show, Switch, createEffect, createMemo, createSignal, on, onCleanup, type JSX } from "solid-js";
import type { SetStoreFunction } from "solid-js/store";

import { CharCount, Field, FieldGroup, PlatformLogo, TagInput, fieldControl } from "@/components/publish/controls";
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectPortal,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch as Toggle, SwitchControl, SwitchInput, SwitchLabel, SwitchThumb } from "@/components/ui/switch";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { Icon as ChevronIcon } from "@/components/ui/icon";
import { useAuth } from "@/context/auth";
import { cx } from "@/lib/cva";
import { localized, msg, rich, t } from "@/lib/i18n";
import { cleanBoardName, loadPinterestBoards, pinterestBoards } from "@/lib/pinterest-boards";
import type { SocialConnection } from "@/lib/social-connections";
import { loadTikTokCreator, type TikTokCreator } from "@/lib/tiktok";
import {
  INSTAGRAM_MAX_COLLABORATORS,
  instagramHandle,
  socialPlatform,
  xCommunityId,
  YOUTUBE_TAGS_LIMIT,
  youtubeTag,
  youtubeTagsLength,
  type PlatformId,
  type PlatformSettings,
  type PostKind,
  type TikTokPrivacy,
  type XReplies,
  type YouTubePrivacy,
  formatDuration,
} from "@/lib/social";

export const HAS_SETTINGS: readonly PlatformId[] = ["youtube", "tiktok", "instagram", "x", "pinterest"];

export const platformsWithSettings = (kind: PostKind, platforms: readonly PlatformId[]) =>
  kind === "story" ? [] : platforms.filter((id) => HAS_SETTINGS.includes(id));

const TIKTOK_PRIVACY: { id: TikTokPrivacy; label: string }[] = [
  { id: "public", label: msg("Everyone") },
  { id: "friends", label: msg("Friends") },
  { id: "followers", label: msg("Followers") },
  { id: "private", label: msg("Only me") },
];

const TIKTOK_DESTINATIONS = [
  { id: "profile", label: msg("To the profile") },
  { id: "inbox", label: msg("To the inbox") },
] as const;

const MUSIC_USAGE = "https://www.tiktok.com/legal/page/global/music-usage-confirmation/en";
const BRANDED_POLICY = "https://www.tiktok.com/legal/page/global/bc-policy/en";

const [gate, setGate] = createSignal<{ maxVideoSeconds: number | null; error: string | null }>({ maxVideoSeconds: null, error: null });

export function tiktokLimitIssues(kind: PostKind, platforms: readonly PlatformId[], duration: number | null): { platform: PlatformId; level: "error"; message: string }[] {
  if (kind === "story" || !platforms.includes("tiktok")) return [];
  const current = gate();
  const issues: { platform: PlatformId; level: "error"; message: string }[] = [];
  if (current.error) issues.push({ platform: "tiktok", level: "error", message: t(current.error) });
  if (current.maxVideoSeconds && duration && duration > current.maxVideoSeconds) {
    issues.push({
      platform: "tiktok",
      level: "error",
      message: t("This account can post videos up to {duration}.", { duration: formatDuration(current.maxVideoSeconds) }),
    });
  }
  return issues;
}

export function TikTokPostNotice(props: { settings: PlatformSettings["tiktok"]; class?: string }) {
  const branded = () => props.settings.disclose && props.settings.brandedContent;
  const link = (href: string) => (text: string) => (
    <a class="rounded-sm underline underline-offset-2 outline-none hover:text-foreground focus-ring" href={href} target="_blank" rel="noreferrer">
      {text}
    </a>
  );
  return (
    <Show
      when={!props.settings.inbox}
      fallback={
        <p class={cx("text-xs text-muted-foreground", props.class)}>
          {t("This sends the video to your TikTok inbox. Open the notification in TikTok to edit it and post it.")}
        </p>
      }
    >
    <p class={cx("text-xs text-muted-foreground", props.class)}>
      {branded()
        ? rich("By posting, you agree to TikTok's <policy>Branded Content Policy</policy> and <music>Music Usage Confirmation</music>.", {
            policy: link(BRANDED_POLICY),
            music: link(MUSIC_USAGE),
          })
        : rich("By posting, you agree to TikTok's <music>Music Usage Confirmation</music>.", { music: link(MUSIC_USAGE) })}
    </p>
    </Show>
  );
}

function useTikTokCreator(account: () => SocialConnection | undefined) {
  const auth = useAuth();
  const [info, setInfo] = createSignal<TikTokCreator | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [loading, setLoading] = createSignal(false);

  createEffect(
    on(
      () => `${auth.user()?.id ?? ""}:${account()?.id ?? ""}`,
      () => {
        setInfo(null);
        setError(null);
        const current = account();
        const id = current?.id ?? "";
        const userId = auth.user()?.id;
        if (!id || !current?.tiktok || !userId) {
          setLoading(false);
          return;
        }
        let alive = true;
        setLoading(true);
        void (async () => {
          try {
            const next = await loadTikTokCreator(current.id);
            if (!alive) return;
            setInfo(next);
            setGate({ maxVideoSeconds: next.maxVideoSeconds, error: null });
          } catch (caught) {
            if (!alive) return;
            const message = caught instanceof Error ? caught.message : msg("Couldn't reach TikTok.");
            setError(message);
            setGate({ maxVideoSeconds: null, error: message });
          } finally {
            if (alive) setLoading(false);
          }
        })();
        onCleanup(() => {
          alive = false;
        });
      },
    ),
  );

  return { info, error, loading };
}

const YOUTUBE_PRIVACY: { id: YouTubePrivacy; label: string }[] = [
  { id: "public", label: msg("Public") },
  { id: "unlisted", label: msg("Unlisted") },
  { id: "private", label: msg("Private") },
];

const X_REPLIES: { id: XReplies; label: string }[] = [
  { id: "everyone", label: msg("Everyone") },
  { id: "following", label: msg({ message: "Following", context: "who can reply: accounts you follow" }) },
  { id: "mentioned", label: msg("Mentioned") },
];

const NAME_LIST = localized((locale) => new Intl.ListFormat(locale, { type: "conjunction" }), "en-GB");

type CreatorState = { info(): TikTokCreator | null; error(): string | null; loading(): boolean };

function TikTokAccount(props: { creator: CreatorState }) {
  const [broken, setBroken] = createSignal(false);
  createEffect(on(() => props.creator.info()?.avatarUrl, () => setBroken(false)));
  return (
    <Show
      when={props.creator.info()}
      fallback={
        <Show when={props.creator.loading()}>
          <span class="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
            <Icon name="spinner-loader" class="size-4 animate-spin" />
            {t("Checking account")}
          </span>
        </Show>
      }
    >
      {(info) => (
        <span class="ml-auto flex min-w-0 items-center gap-1.5" title={info().username ? `@${info().username}` : undefined}>
          <Show
            when={info().avatarUrl && !broken()}
            fallback={
              <span class="grid size-5 shrink-0 place-items-center rounded-full bg-secondary text-xs font-medium uppercase text-foreground">
                {info().nickname.charAt(0)}
              </span>
            }
          >
            <img
              src={info().avatarUrl}
              alt=""
              referrerpolicy="no-referrer"
              class="size-5 shrink-0 rounded-full object-cover ring-1 ring-white/10"
              onError={() => setBroken(true)}
            />
          </Show>
          <span class="min-w-0 truncate text-xs text-foreground">{info().nickname}</span>
        </span>
      )}
    </Show>
  );
}

const tile =
  "relative flex min-h-10 w-full min-w-0 items-center justify-between gap-3 rounded-lg bg-(--plane-layer-2) px-3 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-(--plane-layer-2-active) focus-ring";

/** Typing stays in the field; Escape still closes the box around it. */
const keepKeys = (event: KeyboardEvent) => event.key !== "Escape" && event.stopPropagation();

/** Every setting is one tile: its name on the left, its value on the right. */
function Tiles(props: { count: number; children: JSX.Element }) {
  return (
    <div class="grid gap-2" classList={{ "@xl/settings:grid-cols-3": props.count % 3 === 0, "@xl/settings:grid-cols-2": props.count % 3 !== 0 && props.count > 1 }}>
      {props.children}
    </div>
  );
}

function SwitchTile(props: { label: string; description?: string; title?: string; checked: boolean; disabled?: boolean; onChange(checked: boolean): void }) {
  return (
    <Toggle
      checked={props.checked}
      disabled={props.disabled}
      onChange={(checked) => !props.disabled && props.onChange(checked)}
      title={props.title}
      class={cx(tile, "data-[disabled]:opacity-50 data-[disabled]:hover:bg-(--plane-layer-2)")}
    >
      <SwitchLabel class="min-w-0 flex-1 cursor-pointer text-xs font-450 after:absolute after:inset-0 data-[disabled]:cursor-not-allowed">
        {props.label}
        <Show when={props.description}>
          <span class="mt-0.5 block font-normal text-muted-foreground">{props.description}</span>
        </Show>
      </SwitchLabel>
      <SwitchInput />
      <SwitchControl variant="compact">
        <SwitchThumb variant="compact" />
      </SwitchControl>
    </Toggle>
  );
}

type Choice<T extends string> = { id: T; label: string };

function ChoiceTile<T extends string>(props: {
  label: string;
  options: readonly Choice<T>[];
  value: T | null;
  placeholder?: string;
  disabled?: boolean;
  blocked?(id: T): boolean;
  onChange(value: T): void;
}) {
  return (
    <Select<Choice<T>>
      options={[...props.options]}
      optionValue="id"
      optionTextValue="label"
      optionDisabled={(option) => !!props.blocked?.(option.id)}
      placeholder={props.placeholder}
      value={props.options.find((option) => option.id === props.value) ?? null}
      onChange={(option) => option && props.onChange(option.id)}
      itemComponent={(itemProps) => <SelectItem item={itemProps.item}>{t(itemProps.item.rawValue.label)}</SelectItem>}
      disabled={props.disabled}
      class="min-w-0"
    >
      <SelectTrigger aria-label={props.label} class={cx(tile, "gap-1 pr-1.5 data-[size=default]:h-full")}>
        <span class="shrink-0 font-450">{props.label}</span>
        <SelectValue<Choice<T>> class="justify-end pl-2 text-muted-foreground">{(state) => <span class="truncate">{t(state.selectedOption()?.label ?? "")}</span>}</SelectValue>
      </SelectTrigger>
      <SelectPortal>
        <SelectContent />
      </SelectPortal>
    </Select>
  );
}

/** A setting that's typed: the tile shows what's filled in, and opens the field. */
function TypedTile(props: { label: string; value: string; empty: string; problem?: boolean; children: JSX.Element }) {
  let content: HTMLDivElement | undefined;
  return (
    <Popover placement="bottom-end">
      <PopoverTrigger as="button" type="button" class={cx(tile, "gap-1 pr-1.5 data-[expanded]:bg-(--plane-layer-2-active)")}>
        <span class="shrink-0 font-450">{props.label}</span>
        <span class="min-w-0 flex-1 truncate pl-2 text-right" classList={{ "text-destructive": props.problem, "text-muted-foreground": !props.problem }}>
          {props.value || props.empty}
        </span>
        <ChevronIcon name="chevron-down" class="size-6 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          ref={content}
          class="w-80 max-w-[calc(100vw-1rem)] rounded-xl p-3"
          onOpenAutoFocus={(event: Event) => {
            event.preventDefault();
            content?.querySelector("input")?.focus();
          }}
        >
          {props.children}
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

/** TikTok requires the privacy dropdown to start with nothing picked, and its disclosure. */
function TikTokSettings(props: {
  settings: PlatformSettings["tiktok"];
  onChange: SetStoreFunction<PlatformSettings>;
  creator: CreatorState;
  hasVideo: boolean;
  hasPictures: boolean;
  /** Who it posts as, where nothing above the settings says so. */
  showAccount?: boolean;
}) {
  const set = props.onChange;
  const tiktok = () => props.settings;
  const branded = () => tiktok().disclose && tiktok().brandedContent;
  const choices = createMemo(() => {
    const allowed = new Set(props.creator.info()?.privacy ?? []);
    return TIKTOK_PRIVACY.filter((choice) => allowed.has(choice.id));
  });

  // TikTok's answer wins: a switch it turned off stays off, and a privacy it doesn't offer is cleared.
  createEffect(() => {
    const info = props.creator.info();
    if (!info) return;
    const current = tiktok();
    if (info.commentDisabled && current.comments) set("tiktok", "comments", false);
    if (info.duetDisabled && current.duet) set("tiktok", "duet", false);
    if (info.stitchDisabled && current.stitch) set("tiktok", "stitch", false);
    if (current.privacy && !info.privacy.includes(current.privacy)) set("tiktok", "privacy", null);
    if (current.privacy === "private" && current.disclose && current.brandedContent) set("tiktok", "privacy", null);
  });

  const turnedOff = () => {
    const info = props.creator.info();
    if (!info) return [];
    return [
      info.commentDisabled && msg("Comments"),
      props.hasVideo && info.duetDisabled && msg("Duet"),
      props.hasVideo && info.stitchDisabled && msg("Stitch"),
    ].filter((name) => name !== false);
  };

  const toInbox = () => tiktok().inbox && props.hasVideo;

  return (
    <>
      <Tiles count={toInbox() ? 1 : props.hasVideo ? 6 : 3}>
        <Show when={props.hasVideo}>
          <ChoiceTile
            label={t("Send it")}
            options={TIKTOK_DESTINATIONS}
            value={tiktok().inbox ? "inbox" : "profile"}
            onChange={(mode) => set("tiktok", "inbox", mode === "inbox")}
          />
        </Show>
        <Show when={!toInbox()}>
          <ChoiceTile
            label={t("Who can watch")}
            options={choices()}
            value={tiktok().privacy}
            placeholder={props.creator.loading() ? t("Checking TikTok…") : t("Choose")}
            disabled={!choices().length}
            blocked={(id) => id === "private" && branded()}
            onChange={(privacy) => set("tiktok", "privacy", privacy)}
          />
          <SwitchTile
            label={t("Disclose commercial content")}
            title={t("Turn on if this promotes you, a brand, a product, or a service.")}
            checked={tiktok().disclose}
            onChange={(on) => set("tiktok", "disclose", on)}
          />
          <SwitchTile
            label={t("Comments")}
            checked={tiktok().comments}
            disabled={props.creator.info()?.commentDisabled}
            onChange={(on) => set("tiktok", "comments", on)}
          />
          <Show when={props.hasVideo}>
            <SwitchTile
              label={t("Duet")}
              checked={tiktok().duet}
              disabled={props.creator.info()?.duetDisabled}
              onChange={(on) => set("tiktok", "duet", on)}
            />
            <SwitchTile
              label={t("Stitch")}
              checked={tiktok().stitch}
              disabled={props.creator.info()?.stitchDisabled}
              onChange={(on) => set("tiktok", "stitch", on)}
            />
          </Show>
        </Show>
      </Tiles>
      <Show when={!toInbox()}>
        <Show when={tiktok().disclose}>
          <Tiles count={2}>
            <SwitchTile
              label={t("Your brand")}
              description={t("You are promoting yourself or your own business.")}
              checked={tiktok().yourBrand}
              onChange={(on) => set("tiktok", "yourBrand", on)}
            />
            <SwitchTile
              label={t("Branded content")}
              description={t("You are promoting another brand or a third party.")}
              checked={tiktok().brandedContent}
              onChange={(on) => {
                set("tiktok", "brandedContent", on);
                if (on && tiktok().privacy === "private") set("tiktok", "privacy", null);
              }}
            />
          </Tiles>
          <p class="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Icon
              name={tiktok().yourBrand || tiktok().brandedContent ? "info" : "alert-warning"}
              class={cx("size-4 shrink-0", !tiktok().yourBrand && !tiktok().brandedContent && "text-destructive")}
            />
            {tiktok().brandedContent
              ? t("Your photo/video will be labeled as 'Paid partnership'")
              : tiktok().yourBrand
                ? t("Your photo/video will be labeled as 'Promotional content'")
                : t("You need to indicate if your content promotes yourself, a third party, or both.")}
          </p>
        </Show>
        <Show when={branded()}>
          <p class="text-xs text-muted-foreground">{t("Branded content visibility cannot be set to private.")}</p>
        </Show>
        <Show when={!props.creator.info() && !props.creator.loading()}>
          <p class="text-xs" classList={{ "text-destructive": !!props.creator.error(), "text-muted-foreground": !props.creator.error() }}>
            {t(props.creator.error() ?? msg("Connect TikTok to choose who can watch."))}
          </p>
        </Show>
        <Show when={turnedOff().length}>
          <p class="text-xs text-muted-foreground">
            {turnedOff().length === 1 && turnedOff()[0] !== "Comments"
              ? t("{names} is turned off in this account's TikTok privacy settings.", { names: t(turnedOff()[0]!) })
              : t("{names} are turned off in this account's TikTok privacy settings.", { names: NAME_LIST().format(turnedOff().map((name) => t(name))) })}
          </p>
        </Show>
        <Show when={props.hasPictures}>
          <p class="text-xs text-muted-foreground">{t("TikTok adds a trending sound to photo posts. Change it in the app once it's up.")}</p>
        </Show>
      </Show>
      {/* TikTok's required declaration, at the end of its own settings. */}
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <TikTokPostNotice settings={tiktok()} class="[&_a]:text-foreground/80" />
        <Show when={props.showAccount && (props.creator.info() || props.creator.loading())}>
          <span class="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            {t("Posting as")}
            <TikTokAccount creator={props.creator} />
          </span>
        </Show>
      </div>
    </>
  );
}

export function PlatformSettingsFields(props: {
  kind: PostKind;
  platforms: readonly PlatformId[];
  settings: PlatformSettings;
  onChange: SetStoreFunction<PlatformSettings>;
  mixed?: boolean;
  tiktokAccount?: () => SocialConnection | undefined;
  only?: PlatformId;
}) {
  const auth = useAuth();
  const creator = useTikTokCreator(() => (props.platforms.includes("tiktok") ? props.tiktokAccount?.() : undefined));
  createEffect(() => loadPinterestBoards(auth.user()?.id));
  const shown = () => platformsWithSettings(props.kind, props.platforms).filter((id) => !props.only || id === props.only);
  const hasVideo = () => props.kind === "video" || !!props.mixed;
  const hasPictures = () => props.kind === "image" || !!props.mixed;
  const set = props.onChange;
  const communityBad = () => !!props.settings.x.community.trim() && !xCommunityId(props.settings.x.community);
  const otherBoards = () =>
    pinterestBoards().filter((board) => board.toLowerCase() !== props.settings.pinterest.board.trim().toLowerCase());

  const isReel = () => props.kind === "video" && !props.mixed;

  const fields = (id: PlatformId) => (
    <Switch>
      <Match when={id === "youtube"}>
        <Tiles count={3}>
          <ChoiceTile
            label={t("Privacy status")}
            options={YOUTUBE_PRIVACY}
            value={props.settings.youtube.privacy}
            onChange={(privacy) => set("youtube", "privacy", privacy)}
          />
          <SwitchTile
            label={t("Made for kids")}
            title={t("Required by YouTube. Turns off comments and some features.")}
            checked={props.settings.youtube.madeForKids}
            onChange={(on) => set("youtube", "madeForKids", on)}
          />
          <TypedTile label={t("Tags")} value={props.settings.youtube.tags.join(", ")} empty={t("Add")}>
            <FieldGroup
              label={t("Tags")}
              trailing={<CharCount count={youtubeTagsLength(props.settings.youtube.tags)} limit={YOUTUBE_TAGS_LIMIT} />}
            >
              <TagInput
                label={t("YouTube tags")}
                placeholder={t("tutorial, video editing")}
                value={props.settings.youtube.tags}
                clean={youtubeTag}
                onChange={(tags) => set("youtube", "tags", tags)}
              />
            </FieldGroup>
          </TypedTile>
        </Tiles>
      </Match>
      <Match when={id === "tiktok"}>
        <TikTokSettings
          settings={props.settings.tiktok}
          onChange={set}
          creator={creator}
          hasVideo={hasVideo()}
          hasPictures={hasPictures()}
          showAccount={!!props.only}
        />
      </Match>
      <Match when={id === "instagram"}>
        <Tiles count={1 + (hasVideo() ? 1 : 0) + (isReel() ? 1 : 0) + (isReel() && props.settings.instagram.trial ? 1 : 0)}>
          <TypedTile label={t("Collaborators")} value={props.settings.instagram.collaborators.map((handle) => `@${handle}`).join(", ")} empty={t("Add")}>
            <FieldGroup
              label={t("Collaborators")}
              trailing={
                <span class="tabular-nums">
                  {props.settings.instagram.collaborators.length} / {INSTAGRAM_MAX_COLLABORATORS}
                </span>
              }
            >
              <TagInput
                label={t("Instagram collaborators")}
                placeholder={t("username")}
                prefix="@"
                max={INSTAGRAM_MAX_COLLABORATORS}
                value={props.settings.instagram.collaborators}
                clean={instagramHandle}
                onChange={(handles) => set("instagram", "collaborators", handles)}
              />
            </FieldGroup>
          </TypedTile>
          <Show when={hasVideo()}>
            <SwitchTile
              label={t("Also share to feed")}
              checked={props.settings.instagram.shareToFeed}
              onChange={(on) => set("instagram", "shareToFeed", on)}
            />
          </Show>
          <Show when={isReel()}>
            <SwitchTile
              label={t("Trial reel")}
              checked={!!props.settings.instagram.trial}
              onChange={(on) => set("instagram", "trial", on ? "auto" : null)}
            />
            <Show when={props.settings.instagram.trial}>
              {(trial) => (
                <SwitchTile
                  label={t("Share with followers automatically")}
                  checked={trial() === "auto"}
                  onChange={(on) => set("instagram", "trial", on ? "auto" : "manual")}
                />
              )}
            </Show>
          </Show>
        </Tiles>
      </Match>
      <Match when={id === "x"}>
        <Tiles count={2}>
          <ChoiceTile label={t("Who can reply")} options={X_REPLIES} value={props.settings.x.replies} onChange={(replies) => set("x", "replies", replies)} />
          <TypedTile label={t("Community")} value={props.settings.x.community.trim()} empty={t("Add")} problem={communityBad()}>
            <Field label={t("Community")}>
              <input
                class={cx(fieldControl, communityBad() && "border-destructive/70 focus:border-destructive/70")}
                placeholder={t("Paste a community link, or leave empty")}
                value={props.settings.x.community}
                onInput={(event) => set("x", "community", event.currentTarget.value)}
                onKeyDown={keepKeys}
              />
              <span class={`text-xs ${communityBad() ? "text-destructive" : "text-muted-foreground"}`}>
                {communityBad()
                  ? t("Use a link like x.com/i/communities/123…")
                  : props.settings.x.community.trim()
                    ? t("Posts to the community. Its members can reply.")
                    : t("Posts to your timeline.")}
              </span>
            </Field>
          </TypedTile>
        </Tiles>
      </Match>
      <Match when={id === "pinterest"}>
        <Tiles count={2}>
          <TypedTile label={t("Board")} value={props.settings.pinterest.board.trim()} empty={t("Choose")}>
            <FieldGroup label={t("Board")}>
              <input
                aria-label={t("Pinterest board")}
                class={fieldControl}
                placeholder={t("Which board does it go on?")}
                maxLength={50}
                value={props.settings.pinterest.board}
                onInput={(event) => set("pinterest", "board", event.currentTarget.value)}
                onBlur={(event) => set("pinterest", "board", cleanBoardName(event.currentTarget.value))}
                onKeyDown={keepKeys}
              />
              <Show when={otherBoards().length}>
                <div class="flex flex-wrap gap-1">
                  <For each={otherBoards()}>
                    {(board) => (
                      <button
                        type="button"
                        class="cap-trim h-6 max-w-full truncate rounded-md border border-border-strong px-2 text-xs text-muted-foreground press hover:bg-accent hover:text-foreground focus-ring"
                        onClick={() => set("pinterest", "board", board)}
                      >
                        {board}
                      </button>
                    )}
                  </For>
                </div>
              </Show>
            </FieldGroup>
          </TypedTile>
          <TypedTile label={t("Link")} value={props.settings.pinterest.link.trim()} empty={t("Add")}>
            <Field label={t("Link")}>
              <input
                class={fieldControl}
                type="url"
                placeholder="https://"
                value={props.settings.pinterest.link}
                onInput={(event) => set("pinterest", "link", event.currentTarget.value)}
                onKeyDown={keepKeys}
              />
            </Field>
          </TypedTile>
        </Tiles>
      </Match>
    </Switch>
  );

  const single = () => (props.only ? shown()[0] : undefined);

  return (
    <Show
      when={single()}
      keyed
      fallback={
        <div class="flex flex-col gap-2">
          <For each={shown()}>
            {(id) => (
              <div class="@container/settings flex flex-col gap-3 rounded-xl border border-border-strong bg-accent/30 p-3">
                <div class="flex items-center gap-2">
                  <PlatformLogo id={id} />
                  <span class="text-xs font-medium text-foreground">{socialPlatform(id).name}</span>
                  <Show when={id === "tiktok"}>
                    <TikTokAccount creator={creator} />
                  </Show>
                </div>
                {fields(id)}
              </div>
            )}
          </For>
        </div>
      }
    >
      {(id) => (
        <div class="@container/settings flex flex-col gap-3">
          {fields(id)}
        </div>
      )}
    </Show>
  );
}
