/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate, useSearchParams } from "@solidjs/router";
import { For, Match, Show, Suspense, Switch, batch, type JSX, createEffect, createMemo, createResource, createRoot, createSignal, lazy, on, onCleanup, onMount } from "solid-js";
import PencilIcon from "lucide-solid/icons/pencil";
import PlusIcon from "lucide-solid/icons/plus";
import { createStore, produce, reconcile, unwrap, type SetStoreFunction } from "solid-js/store";
import { toast } from "somoto";

import { formatEditedAt } from "./utils";
import { StashMark } from "@/components/brand/logo";
import { Button, buttonVariants } from "@/components/ui/button";
import { capCentered } from "@/components/ui/cap-label";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { DashboardPageHeader } from "@/components/dashboard/page-header";
import { useAskToUpgrade } from "@/components/dashboard/paid-lock";
import { PlaneButton } from "@/components/dashboard/plane-button";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { Slider as SliderPrimitive } from "@kobalte/core/slider";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogPortal } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuGroupLabel,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch as Toggle, SwitchControl, SwitchInput, SwitchLabel, SwitchThumb } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectPortal, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RemoveButton } from "@/components/ui/remove-button";
import {
  CharCount,
  DropZone,
  FormSection,
  PlatformLogo,
  PlatformLogos,
  PlatformPicker,
  createDropHandlers,
  fieldControl,
  dropZoneAction,
  dropZoneSource,
  formPanel,
} from "@/components/publish/controls";
import { AccountGroupPicker } from "@/components/publish/account-group-picker";
import { DateTimePicker } from "@/components/publish/date-time-picker";
import { PostPreview } from "@/components/publish/post-preview";
import { PostWeek } from "@/components/publish/post-week";
import { CoverImage, ProjectPicker, findProject, linkProject, type LinkedProject } from "@/components/publish/project-picker";
import { nextQueueTimes } from "@/components/publish/queue";
import { useOpenQueueSettings, useQueueSlots } from "@/components/publish/queue-slots";
import { CaptionTools, captionShortcut } from "@/components/publish/caption-tools";
import {
  atLocal,
  formatDay,
  formatWhen,
  latestSchedule,
  nextSlot,
  postTitle,
  savePosts,
  scheduleProblem as scheduleTimeProblem,
  timeOf,
  timeZoneName,
} from "@/components/publish/save";
import { allPosts, isUploading, loadPostFiles, ownCaptions as savedCaptions, setPostThumbnail, xLinkSends, type PostFiles } from "@/components/calendar/store";
import { shrinkToThumbnail, thumbnailFromFile } from "@/lib/post-thumbnail";
import type { StoredEvent } from "@/components/calendar/types";
import {
  cadencePhrase,
  formatDay as formatCalendarDay,
  isDateKey,
  localDateKey,
  matchesRecurrence,
  newId,
  resolveRepeatEnd,
  shiftDay,
} from "@/components/calendar/utils";
import { takeHandOff, takeHandedFiles, takeHandedWords } from "@/components/publish/handoff";
import { fileNameCaptions } from "@/lib/file-name-captions";
import { GoogleDriveLogo } from "@/components/publish/google-drive-logo";
import { MediaPicker } from "@/components/publish/media-picker";
import { PictureEditor } from "@/components/publish/picture-editor";
import { VideoEditor } from "@/components/publish/video-editor";
import { PUBLISHING_PLATFORMS, sendPost } from "@/components/publish/publisher";
import { RepeatEndField, RepeatField } from "@/components/publish/repeat-field";
import { PlatformSettingsFields, platformsWithSettings, tiktokLimitIssues } from "@/components/publish/platform-settings";
import { WhenOptions } from "@/components/publish/when-fields";
import { useAuth } from "@/context/auth";
import { driveAvailable, pickFromDrive } from "@/lib/google-drive";
import { askForAccount } from "@/lib/guest";
import { droppedFiles, pickFiles } from "@/engine/asset-actions";
import { projectRoute, useReturnHere } from "@/hooks/use-project-route";
import { track } from "@/lib/analytics";
import { cx } from "@/lib/cva";
import { intlLocale, localized, msg, t } from "@/lib/i18n";
import { publisherUsage } from "@/lib/publishing";
import { activeScope, activeWorkspaceId } from "@/lib/workspaces";
import { clockAt, dayKeyAt, momentOf, timeZone } from "@/lib/time-zone";
import { quietTitle } from "@/lib/stream-clips";
import { clockOf, fillTemplate, frameOf, lengthOf, loadPartToPublish, publishPart, saveChannel, uploadThumbnail, youtubeLongUploads, youtubeTitle, type TitleFacts, vodsOutShown, type VodChannel, type VodPart } from "@/lib/vod-studio";
import { UNVERIFIED_LONGEST, YOUTUBE_VERIFY_URL, type LongUploads } from "@/lib/vod-rules";
import { designIdOf, designsOf, photosOf, starterOf, thumbOf, thumbnailJpeg, turnOf, wantsFace, type ThumbInput, type ThumbPicture, type VodThumb } from "@/lib/vod-thumbnail";
import { faceFor } from "@/lib/vod-faces";
import { lookingFor, useStreamFace } from "@/components/vods/stream-face";
import { factsOf, settingsOf, sourcesOf } from "@/components/vods/vod-shared";
import { SourceGlyph } from "@/components/clips/source-mark";
import { hasLink, xLinksUsedUntil } from "@/lib/x-links";
import { warnBeforeLeaving } from "@/lib/leave-guard";
import { paidToolsLocked } from "@/lib/paid-tools";
import { awaitingApproval, canApprove, mustAskForApproval } from "@/lib/approval-state";
import { askForApproval } from "@/lib/approvals";
import { previewOf } from "@/lib/post-previews";
import { copyApprovalLink, personName } from "@/components/calendar/approval-card";
import {
  captionLength,
  captionLengthOn,
  checkPost,
  clipPlatforms,
  settingsIssues,
  defaultPlatformSettings,
  instagramPostSettings,
  pinterestPostSettings,
  tiktokPostSettings,
  xPostSettings,
  youtubePostSettings,
  formatDuration,
  hashtagCount,
  captionShown,
  listNames,
  nameFillsCaption,
  picturesOut,
  platformTitle,
  platformsFor,
  socialPlatform,
  sortPlatforms,
  youtubeFormat,
  PLATFORM_IDS,
  type PlatformId,
  type PostKind,
  type MediaSummary,
  type PlatformSettings,
  type PostIssue,
} from "@/lib/social";
import { accountLabel, accountsFor, accountsForPlatforms, connectionsFor, loadSocialConnections, readChoices, sameChoices, type AccountChoices } from "@/lib/social-connections";
import { describeQueue, queueSlots } from "@/lib/queue-slots";
import { META_NAMES, META_NETWORKS } from "@/lib/meta";
import { rememberPinterestBoard } from "@/lib/pinterest-boards";
import {
  MAX_REPLIES,
  MAX_REPLY_PICTURES,
  REPLY_DELAYS,
  REPLY_MEDIA_PLATFORMS,
  hasContent as replyHasContent,
  keptThread,
  replyLimit,
  threadIssues,
  threadPlatforms,
  THREAD_PLATFORMS,
  type ThreadReply,
} from "@/lib/thread";
import { keepInLibrary } from "@/lib/media-library";
import { suggestedShape, type ShapeId } from "@/lib/picture-edit";
import { appendSignature, createVaultItem, insertVaultText, loadVault, takeVaultInsert, vaultSignature } from "@/lib/vault";
import {
  createTemplate,
  loadTemplates,
  markTemplateUsed,
  postTemplates,
  sortTemplates,
  takeTemplate,
  type PostTemplate,
  type TemplateDraft,
} from "@/lib/post-templates";
import {
  MEDIA_LIMITS,
  POSTABLE_FILES,
  POSTABLE_IMAGES,
  POSTABLE_VIDEOS,
  baseName,
  fileTitle,
  formatBytes,
  imageFileProblem,
  mediaKind,
  mediaProblems,
  postableTooLarge,
  readMedia,
  releaseMedia,
  summarizeMedia,
  videoFrames,
  videoStill,
  type PostMedia,
} from "@/lib/social-media";
import { projectKey, type ProjectInfo } from "@/projects";
import { createPostProject } from "@/projects/post";
import { exportProjectVideo, takePostVideo, type PostVideo } from "@/projects/post-export";

const MAX_IMAGES = MEDIA_LIMITS.maxImages;
const COVER_STRIP_HEIGHT = 44;

type When = "now" | "queue" | "schedule";

type Cover = { time: number; src: string };

type OwnMedia = { items: PostMedia[]; cover: Cover | null };

type ComposerReply = Omit<ThreadReply, "files"> & { media: PostMedia[] };

type Composer = {
  kind: PostKind;
  platforms: PlatformId[];
  accounts: AccountChoices;
  media: PostMedia[];
  ownMedia: Partial<Record<PlatformId, OwnMedia>>;
  caption: string;
  overrides: Partial<Record<PlatformId, string>>;
  settings: PlatformSettings;
  /** The still a video goes out with; null keeps the platform's pick. */
  cover: Cover | null;
  project: LinkedProject | null;
  when: When;
  day: string;
  time: string;
  /** As the calendar keeps it; `""` for once. */
  repeat: string;
  /** When the repeats stop: `""` never, `on:YYYY-MM-DD`, or `after:N` posts. */
  repeatEnd: string;
  thread: ComposerReply[];
  signature: boolean;
  replaces: string | null;
  /** A VOD Studio part: it goes to one YouTube channel, cut on the server once it's sent. */
  vod: VodDraft | null;
};

type VodDraft = {
  part: VodPart;
  channel: VodChannel;
  facts: TitleFacts;
  /** This video's thumbnail design, as its template is set up until it's changed for this video. */
  template: VodThumb | null;
  /** Where the video stands among its channel's, for the photo Auto takes. */
  turn: number;
  thumb: "template" | "upload" | "none";
  /** The template drawn for this part, as an object URL. */
  drawn: string | null;
  upload: { file: File; url: string } | null;
  /** The stream's frame picked in place of YouTube's own choice, `at` seconds in; `url` once it's loaded. */
  frame: { at: number; url: string | null } | null;
  /** "YYYY-MM-DD HH:MM" of parts already on their way, which aren't posts yet, so Auto-schedule passes them by. */
  held: string[];
};

function freshComposer(platforms: PlatformId[] = [], kind: PostKind = "video"): Composer {
  const slot = nextSlot(new Date(Date.now() + 60 * 60 * 1000));
  return {
    kind,
    platforms,
    accounts: accountsForPlatforms(platforms),
    media: [],
    ownMedia: {},
    caption: "",
    overrides: {},
    settings: defaultPlatformSettings(),
    cover: null,
    project: null,
    when: "schedule",
    day: localDateKey(slot),
    time: timeOf(slot),
    repeat: "",
    repeatEnd: "",
    thread: [],
    signature: true,
    replaces: null,
    vod: null,
  };
}

/** Kept across views, so leaving the page does not lose a post halfway written. */
const [post, setPost] = createStore<Composer>(freshComposer());
const [previewing, setPreviewing] = createSignal<PlatformId>("tiktok");
const [editing, setEditing] = createSignal<PlatformId | "all">("all");

const replacing = () => (post.replaces ? allPosts().find((item) => item.id === post.replaces) : undefined);

/** Post now would turn a repeating post opened over itself into a single post. */
const editingSeries = () => !!post.repeat && !!replacing()?.recurrence;

/**
 * A series opened over itself keeps its first day, which may have passed, so
 * its time counts from its next run. Undefined when not such a series; null when no runs are left.
 */
function nextSeriesRun(): Date | null | undefined {
  const saved = replacing();
  if (post.when !== "schedule" || !post.repeat || !saved?.recurrence || post.day !== saved.day) return undefined;
  const first = atLocal(post.day, post.time);
  if (!first || first.getTime() > Date.now()) return undefined;
  const end = resolveRepeatEnd(post.repeatEnd, post.repeat, post.day);
  const skipped = post.repeat === saved.recurrence ? saved.recurrenceExceptions : [];
  const today = localDateKey(new Date());
  for (let offset = 0; offset <= 400; offset++) {
    const day = shiftDay(today, offset);
    if (end && day > end) return null;
    if (skipped.includes(day) || !matchesRecurrence(post.repeat, day, post.day)) continue;
    const at = atLocal(day, post.time);
    if (at && at.getTime() > Date.now()) return at;
  }
  return null;
}

function kindFromMedia(): PostKind {
  if (post.vod) return "video";
  const items = allMedia();
  const hasVideo = !!post.project || items.some((item) => item.kind === "video");
  if (post.kind === "story" && (hasVideo || items.length)) return "story";
  if (hasVideo) return "video";
  return items.length ? "image" : "text";
}

/** Picked platforms stay listed even when they don't fit, so they can be unpicked. */
const availablePlatforms = (): PlatformId[] =>
  post.vod ? ["youtube"] : post.kind === "text" ? [...PLATFORM_IDS] : PLATFORM_IDS.filter((id) => platformsFor(post.kind).includes(id) || post.platforms.includes(id));

const captionFor = (id: PlatformId) => post.overrides[id] ?? post.caption;
const signatureText = () => (post.signature && post.kind !== "story" ? vaultSignature()?.body : undefined);
const orTitle = (id: PlatformId, caption: string) => captionShown(id, caption, post.platforms, post.settings.youtube.title);
/** A signature would hide the empty caption from the publisher, so the title goes in ahead of it here. */
const finalCaption = (id: PlatformId) => {
  const signature = signatureText();
  return signature ? appendSignature(orTitle(id, captionFor(id)), signature) : captionFor(id);
};
const sentCaption = (id: PlatformId) => orTitle(id, finalCaption(id));
const ownCaptions = () =>
  Object.fromEntries(post.platforms.filter((id) => id !== "youtube").map((id) => [id, finalCaption(id)]));

const mediaFor = (id: PlatformId) => post.ownMedia[id]?.items ?? post.media;
const coverFor = (id: PlatformId) => (post.ownMedia[id] ? post.ownMedia[id]!.cover : post.cover);
const sharingMedia = () => post.platforms.filter((id) => !post.ownMedia[id]);

/** A project without its export counts as a video of unknown length and shape, so it isn't told it needs media. */
const mediaSummary = (id: PlatformId): MediaSummary | null => {
  if (post.vod) return { kind: "video", duration: post.vod.part.end_s - post.vod.part.start_s, width: 1920, height: 1080 };
  const own = post.ownMedia[id];
  if (own) return summarizeMedia(own.items);
  return post.media.length ? summarizeMedia(post.media) : post.project ? { kind: "video", duration: 0, width: 0, height: 0 } : null;
};

const allMedia = () => [...post.media, ...Object.values(post.ownMedia).flatMap((own) => own?.items ?? [])];
/** Kept apart from allMedia: follow-ups don't decide the post's kind. */
const threadMedia = () => post.thread.flatMap((reply) => reply.media);
const keptReplies = () => post.thread.filter(replyHasContent).slice(0, MAX_REPLIES);

const hasContent = () =>
  post.vod !== null ||
  post.media.length > 0 ||
  post.project !== null ||
  post.caption.trim().length > 0 ||
  Object.keys(post.overrides).length > 0 ||
  Object.keys(post.ownMedia).length > 0 ||
  post.thread.some(replyHasContent);

const fileMark = (item: PostMedia) => [item.file.name, item.file.size, item.file.lastModified];
const contentMark = () =>
  JSON.stringify([
    post.caption,
    post.overrides,
    post.project?.key ?? null,
    post.vod?.part.id ?? null,
    post.media.map(fileMark),
    Object.entries(post.ownMedia).map(([id, own]) => [id, own?.items.map(fileMark)]),
    post.thread.map((reply) => [reply.text, reply.media.map(fileMark)]),
  ]);
/** A saved post opened as it was has nothing to lose. */
let savedMark: string | null = null;

warnBeforeLeaving(() => hasContent() && contentMark() !== savedMark);

/** Platforms can share a file, so one is only let go once nothing in the post holds it. */
function releaseUnused(items: readonly PostMedia[]) {
  const held = new Set([...allMedia(), ...threadMedia()].map((item) => item.id));
  for (const item of items) if (!held.has(item.id)) releaseMedia(item);
}

/** Opens on the file the picture came from, so an earlier crop can be widened or undone. */
function EditPicture(props: { item: PostMedia; suggest?: ShapeId; onReplace(next: PostMedia): boolean; onClose(): void }) {
  const original = () => props.item.edit?.original ?? props.item.file;
  return (
    <PictureEditor
      file={original()}
      edit={props.item.edit?.settings}
      cutout={props.item.edit?.cutout}
      suggest={props.suggest}
      onSave={async (file, edit, cutout) => {
        const read = await readMedia(file);
        if (!props.onReplace(edit ? { ...read, edit: { original: original(), settings: edit, cutout } } : read)) releaseMedia(read);
      }}
      onClose={() => props.onClose()}
    />
  );
}

const copyOwnMedia = () =>
  Object.fromEntries(
    Object.entries(post.ownMedia).map(([id, own]) => [id, { items: [...own!.items], cover: own!.cover }]),
  ) as Composer["ownMedia"];

let linkedVideo: PostVideo | null = null;
/** The words the last clip came with. */
let lastWords: { caption: string; title: string } | null = null;

async function attachProject(project: ProjectInfo & { cover?: Blob | null }, handed: PostVideo | null = null) {
  pendingCover = null;
  linkedVideo = handed;
  const linked = await linkProject(project);
  if (post.kind === "text" || post.kind === "image") setKind("video");
  batch(() => {
    setPost("project", linked);
    dropProjectVideo();
  });
}

/** The video the linked project's export put on the post, and the save it was exported from. */
let projectVideo: { key: string; modifiedAt: string; media: PostMedia } | null = null;

/** Takes the project's earlier export off the post, so the project is exported again as it is now. */
function dropProjectVideo() {
  const made = projectVideo;
  if (!made || post.media.length !== 1 || post.media[0].id !== made.media.id) return;
  projectVideo = null;
  if (post.cover && post.project?.key === made.key) pendingCover = { key: made.key, time: post.cover.time };
  batch(() => {
    setPost("media", []);
    setPost("cover", null);
  });
  releaseUnused([made.media]);
}

/** The media whose file name fills the caption, while that caption is left as it was filled. */
let named: { file: File; name: string } | null = null;

const captionWantsName = () => nameFillsCaption(post.platforms);

/** The file's name goes in the titles and caption, never over words the person wrote. */
function nameAfterMedia(before: PostMedia | undefined, after: PostMedia | undefined) {
  if (!fileNameCaptions() || post.kind === "story" || before?.file === after?.file) return;
  const was = before ? fileTitle(before.file.name) : "";
  const name = after ? fileTitle(after.file.name) : "";
  named = after && name ? { file: after.file, name } : null;
  const title = (text: string) => [...text].slice(0, 100).join("");
  const untouched = (value: string, previous: string) => !value.trim() || value === previous;
  batch(() => {
    if (untouched(post.caption, was)) setPost("caption", captionWantsName() ? name : "");
    if (untouched(post.settings.youtube.title, title(was))) setPost("settings", "youtube", "title", title(name));
    if (untouched(post.settings.pinterest.title, title(was))) setPost("settings", "pinterest", "title", title(name));
  });
}

function captionFollowsAccounts(wants: boolean) {
  if (!named || !fileNameCaptions() || post.kind === "story" || post.media[0]?.file !== named.file) return;
  if (wants && !post.caption.trim()) setPost("caption", named.name);
  else if (!wants && post.caption === named.name) setPost("caption", "");
}

function withCredits(caption: string, credits: readonly string[]): string {
  const missing = credits.filter((credit) => !caption.includes(credit));
  if (!missing.length) return caption;
  return [caption.trimEnd(), missing.join("\n")].filter(Boolean).join("\n\n");
}

function addCredits(credits: readonly string[]) {
  if (!credits.length) return;
  setPost("caption", withCredits(post.caption, credits));
  for (const [id, caption] of Object.entries(post.overrides)) {
    if (caption !== undefined) setPost("overrides", id as PlatformId, withCredits(caption, credits));
  }
}

type ProjectExport = { key: string; progress: number; error?: string };
const [projectExport, setProjectExport] = createSignal<ProjectExport | null>(null);
const [projectWords, setProjectWords] = createSignal<{ key: string; words: string } | null>(null);
const linkedProjectWords = () => {
  const found = projectWords();
  return found && found.key === post.project?.key ? found.words : "";
};
/** The cover a reopened post kept, so the re-render lands with the same cover. */
let pendingCover: { key: string; time: number } | null = null;
let exportRun: { key: string; abort: AbortController; done: Promise<boolean> } | null = null;

const wantsExport = (key: string, abort: AbortController) => !abort.signal.aborted && post.project?.key === key && !post.media.length;

function cancelProjectExport() {
  exportRun?.abort.abort();
  exportRun = null;
  setProjectExport(null);
}

function exportLinkedProject(key: string) {
  cancelProjectExport();
  const abort = new AbortController();
  setProjectExport({ key, progress: 0 });
  const done = (async () => {
    try {
      const project = await findProject(key);
      if (!project) throw new Error(msg("That project is no longer on your list."));
      const handed = linkedVideo?.key === key ? linkedVideo : null;
      const { file, credits, words } = handed?.made ?? await exportProjectVideo(project, {
        settings: handed?.settings,
        signal: abort.signal,
        onProgress: (progress) => !abort.signal.aborted && setProjectExport({ key, progress }),
      });
      if (!wantsExport(key, abort)) return false;
      const read = await readMedia(file);
      if (!wantsExport(key, abort)) {
        releaseMedia(read);
        return false;
      }
      const keptTime = pendingCover?.key === key ? pendingCover.time : null;
      pendingCover = null;
      const cover =
        keptTime !== null && read.kind === "video"
          ? { time: keptTime, src: await videoStill(read, keptTime).catch(() => read.poster) }
          : null;
      if (!wantsExport(key, abort)) {
        releaseMedia(read);
        return false;
      }
      batch(() => {
        setPost("media", [read]);
        setPost("cover", cover);
        addCredits(credits);
      });
      projectVideo = { key, modifiedAt: project.modifiedAt, media: read };
      setProjectWords({ key, words });
      track("post_project_exported");
      return true;
    } catch (error) {
      if (abort.signal.aborted) return false;
      console.error("[new-post] project export failed", error);
      setProjectExport({ key, progress: 0, error: (error as Error).message || msg("The export failed.") });
      return false;
    } finally {
      if (exportRun?.abort === abort) exportRun = null;
    }
  })();
  exportRun = { key, abort, done };
}

const projectVideoMissing = () => post.project !== null && post.platforms.some((id) => !mediaFor(id).length);

const projectExportDone = () => exportRun?.done ?? Promise.resolve(true);

createRoot(() =>
  createEffect(
    on(
      () => [post.project?.key, post.media.length > 0] as const,
      ([key, hasVideo]) => {
        if (!key || hasVideo) {
          if (exportRun || projectExport()) cancelProjectExport();
          return;
        }
        if (projectExport()?.key !== key) exportLinkedProject(key);
      },
    ),
  ),
);

/** The saved caption already ends with its signature. */
async function loadPost(saved: StoredEvent, replace: boolean) {
  const files = await loadPostFiles(saved);
  const reading = new Map<File, Promise<PostMedia>>();
  const read = (list: readonly File[]) =>
    Promise.all(list.filter((file) => mediaKind(file)).map((file) => reading.get(file) ?? reading.set(file, readMedia(file)).get(file)!));
  const media = await read(files.shared);
  const owned = await Promise.all(Object.entries(files.own).map(async ([id, list]) => [id as PlatformId, await read(list ?? [])] as const));
  const all = [...media, ...owned.flatMap(([, items]) => items)];
  const ids = saved.platforms.filter((id): id is PlatformId => (PLATFORM_IDS as readonly string[]).includes(id));
  const fileKind = all.some((item) => item.kind === "video") ? "video" : all.length ? "image" : null;
  const kind: PostKind =
    saved.story && all.length ? "story" : (fileKind ?? (saved.projectId || ids.some((id) => !platformsFor("text").includes(id)) ? "video" : "text"));
  const platforms = sortPlatforms(ids.filter((id) => platformsFor(kind).includes(id)));
  const coverOf = async (items: readonly PostMedia[]) =>
    typeof saved.coverTime === "number" && items[0]?.kind === "video"
      ? { time: saved.coverTime, src: await videoStill(items[0], saved.coverTime).catch(() => items[0].poster) }
      : null;
  const ownMedia: Composer["ownMedia"] = {};
  for (const [id, items] of owned) {
    if (platforms.includes(id) && items.length) ownMedia[id] = { items, cover: id === "tiktok" ? await coverOf(items) : null };
  }
  const cover = ownMedia.tiktok ? null : await coverOf(media);
  const thread: ComposerReply[] = [];
  for (const reply of saved.thread ?? []) thread.push({ id: reply.id, text: reply.text, delay: reply.delay, media: await read(files.thread[reply.id] ?? []) });
  const held = new Set([...media, ...Object.values(ownMedia).flatMap((entry) => entry!.items), ...thread.flatMap((reply) => reply.media)]);
  for (const item of all) if (!held.has(item)) releaseMedia(item);
  const project = saved.projectId ? await findProject(saved.projectId) : null;
  const linked = project ? await linkProject(project) : null;
  pendingCover =
    linked && !media.length && !ownMedia.tiktok && typeof saved.coverTime === "number" ? { key: linked.key, time: saved.coverTime } : null;

  for (const item of [...allMedia(), ...threadMedia()]) if (!held.has(item)) releaseMedia(item);
  const fresh = freshComposer(platforms, kind);
  const timing: Partial<Composer> = replace
    ? {
        when: "schedule",
        day: saved.day,
        time: saved.allDay ? "" : saved.start,
        repeat: saved.recurrence ?? "",
        repeatEnd: saved.recurrence && saved.recurrenceEnd ? `on:${saved.recurrenceEnd}` : "",
      }
    : {};
  const own = savedCaptions(saved);
  const overrides = Object.fromEntries(platforms.flatMap((id) => (own[id] ? [[id, own[id]]] : [])));
  setPost(
    reconcile({
      ...fresh,
      ...timing,
      accounts: accountsForPlatforms(platforms, readChoices(saved.accounts), { keepRemoved: true }),
      media,
      ownMedia,
      cover,
      caption: saved.description ?? "",
      overrides,
      thread,
      project: linked,
      signature: false,
      replaces: replace ? saved.id : null,
      settings: {
        ...fresh.settings,
        pinterest: { ...fresh.settings.pinterest, ...saved.pinterest, link: saved.link ?? "" },
        ...(saved.instagram
          ? { instagram: { ...fresh.settings.instagram, ...saved.instagram, collaborators: [...(saved.instagram.collaborators ?? [])] } }
          : {}),
        ...(saved.x ? { x: { ...fresh.settings.x, ...saved.x } } : {}),
        ...(saved.tiktok
          ? {
              tiktok: {
                ...fresh.settings.tiktok,
                ...saved.tiktok,
                disclose: saved.tiktok.yourBrand || saved.tiktok.brandedContent,
              },
            }
          : {}),
        ...(saved.youtube
          ? {
              youtube: {
                ...fresh.settings.youtube,
                title: saved.youtube.title,
                privacy: saved.youtube.privacy,
                madeForKids: saved.youtube.madeForKids,
                tags: [...(saved.youtube.tags ?? [])],
              },
            }
          : {}),
      },
    }),
  );
  savedMark = contentMark();
}

const SENDABLE_PARTS: readonly VodPart["state"][] = ["suggested", "dismissed", "failed"];

/** What the part's thumbnail looks like: the template drawn, the picked picture, or Twitch's still while those load. */
/** The YouTube account a part over 15 minutes goes to, which YouTube must have verified to take it. */
const longVodAccount = () => (post.vod && post.vod.part.end_s - post.vod.part.start_s > UNVERIFIED_LONGEST ? (accountsFor("youtube", post.accounts)[0]?.id ?? null) : null);
const [longVod, setLongVod] = createSignal<{ account: string; long: LongUploads } | null>(null);
const [checkingLongVod, setCheckingLongVod] = createSignal(false);
const [stillUnverified, setStillUnverified] = createSignal(false);
/** Null until YouTube has answered for this account. */
const longVodState = (): LongUploads | null => {
  const found = longVod();
  return found && found.account === longVodAccount() ? found.long : null;
};

async function checkLongVod({ asked = false } = {}) {
  const account = longVodAccount();
  if (!account) return;
  setCheckingLongVod(true);
  const long = await youtubeLongUploads(account).catch((): LongUploads => "unknown");
  setCheckingLongVod(false);
  if (longVodAccount() !== account) return;
  setLongVod({ account, long });
  setStillUnverified(asked && long === "eligible");
}

const longVodChannel = () => {
  const account = accountsFor("youtube", post.accounts)[0];
  return account ? accountLabel(account) : "";
};

const vodPicture = (draft: VodDraft, thumb: VodDraft["thumb"]) => (thumb === "upload" ? draft.upload?.url : thumb === "template" ? draft.drawn : draft.frame?.url);
const vodCover = (draft: VodDraft) => vodPicture(draft, draft.thumb) ?? draft.part.stream.thumb ?? undefined;

/** A part's edits, kept for the tab so a reload opens it as it was. A picture of your own can't be kept, so it falls back to the template. */
type KeptVod = Pick<Composer, "caption" | "when" | "day" | "time"> & {
  youtube: Composer["settings"]["youtube"];
  account: string | null;
  template: VodThumb | null;
  thumb: VodDraft["thumb"];
  /** Seconds into the stream; missing from edits kept before frames could be picked. */
  frame?: number | null;
};
const keptKey = (part: string) => `plan.vod-draft.${part}`;

function keptVod(part: string): KeptVod | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(keptKey(part)) ?? "null") as KeptVod | null;
    // Kept before the design gained a part, it's brought up to date as a saved one is.
    return kept && { ...kept, template: kept.template && thumbOf(kept.template) };
  } catch {
    return null;
  }
}

function keepVod(draft: VodDraft) {
  const kept: KeptVod = {
    caption: post.caption,
    when: post.when,
    day: post.day,
    time: post.time,
    youtube: post.settings.youtube,
    account: post.accounts.youtube?.[0] ?? null,
    template: draft.template,
    thumb: draft.thumb === "upload" ? (draft.template ? "template" : "none") : draft.thumb,
    frame: draft.frame?.at ?? null,
  };
  try {
    sessionStorage.setItem(keptKey(draft.part.id), JSON.stringify(kept));
  } catch {
    // Storage can be full or blocked; the part still opens fresh.
  }
}

function dropVodPictures() {
  if (post.vod?.drawn) URL.revokeObjectURL(post.vod.drawn);
  if (post.vod?.upload) URL.revokeObjectURL(post.vod.upload.url);
}

/** A VOD Studio part, with its title, description and YouTube channel as the channel's settings have them. */
async function openVodPart(id: string) {
  const { part, channel, parts } = await loadPartToPublish(id);
  // Opened again while the first load was in flight (a reload does this): it's already here.
  if (post.vod?.part.id === id) return;
  if (!SENDABLE_PARTS.includes(part.state)) throw new Error(t("That part is already on its way."));
  if (channel.workspace_id !== activeWorkspaceId()) throw new Error(t("That part is in another workspace. Switch to it to publish the part."));
  if (hasContent() && contentMark() !== savedMark && !confirm(t("Put this part in place of the post you're writing?"))) return;
  const settings = settingsOf(channel);
  const facts = factsOf(part, channel, parts);
  const held = parts.flatMap((other) => {
    const at = other.id !== part.id && (other.state === "waiting" || other.state === "cutting") ? other.post?.at : null;
    const moment = at ? momentOf(at.day, at.start, at.timeZone) : null;
    return moment ? [`${dayKeyAt(moment)} ${clockAt(moment)}`] : [];
  });
  const earlier = part.post;
  const kept = keptVod(part.id);
  const account = kept?.account ?? earlier?.account ?? settings.account;
  const fresh = freshComposer(["youtube"], "video");
  for (const item of [...allMedia(), ...threadMedia()]) releaseMedia(item);
  dropVodPictures();
  setPost(
    reconcile({
      ...fresh,
      accounts: account ? { youtube: [account] } : accountsForPlatforms(["youtube"]),
      caption: kept?.caption ?? earlier?.description ?? fillTemplate(settings.description, facts),
      signature: false,
      settings: {
        ...fresh.settings,
        youtube: kept?.youtube ?? {
          title: youtubeTitle(earlier?.title ?? fillTemplate(settings.title, facts)),
          privacy: earlier?.privacy ?? settings.privacy,
          madeForKids: earlier?.madeForKids ?? false,
          tags: [...(earlier?.tags ?? [])],
        },
      },
      ...(kept ? { when: kept.when, day: kept.day, time: kept.time } : { when: nextQueueTimes(1, { alsoHeld: held })[0] ? "queue" : fresh.when }),
      vod: {
        part,
        channel,
        facts,
        template: kept?.template ?? starterOf(settings),
        turn: turnOf(part, parts),
        thumb: kept?.thumb ?? "none",
        drawn: null,
        upload: null,
        frame: typeof kept?.frame === "number" ? { at: kept.frame, url: null } : null,
        held,
      },
    }),
  );
  setEditing("all");
  savedMark = null;
  void loadVodFrame();
  await redrawVod();
}

/** Fetches the picked frame for its card. */
async function loadVodFrame() {
  const draft = post.vod;
  if (!draft?.frame || draft.frame.url) return;
  const { at } = draft.frame;
  const url = await frameOf(draft.part.vod, at).catch(() => null);
  if (url && post.vod?.part.id === draft.part.id && post.vod.frame?.at === at) setPost("vod", "frame", { at, url });
}

/** Takes the part out of the post, with the words written for it. It stays in VOD Studio. */
function removeVodPart() {
  const before = structuredClone(unwrap(post));
  dropVodPictures();
  setPost(reconcile({ ...freshComposer([...post.platforms], "video"), accounts: structuredClone(before.accounts), when: before.when, day: before.day, time: before.time }));
  setEditing("all");
  savedMark = null;
  toast(t("{count, plural, =1 {Removed the video} other {Removed # videos}}", { count: 1 }), {
    action: {
      label: t("Undo"),
      onClick: () => {
        for (const item of [...allMedia(), ...threadMedia()]) releaseMedia(item);
        dropVodPictures();
        const { upload, ...vod } = before.vod!;
        setPost(reconcile({ ...before, vod: { ...vod, drawn: null, upload: upload && { file: upload.file, url: URL.createObjectURL(upload.file) } } }));
        setEditing("all");
        void redrawVod();
        void loadVodFrame();
      },
    },
  });
}

/** Templates made in VOD Studio since the part was opened. */
async function refreshVodChannel() {
  const id = post.vod?.part.id;
  if (!id) return;
  const found = await loadPartToPublish(id).catch(() => null);
  if (found && post.vod?.part.id === id) setPost("vod", "channel", reconcile(found.channel));
}

/** Gives the open part a design of its own, so changing it here never changes the channel's. */
function setVodTemplate(design: VodThumb) {
  const own = structuredClone(unwrap(design));
  batch(() => {
    if (post.vod?.drawn) URL.revokeObjectURL(post.vod.drawn);
    setPost("vod", "drawn", null);
    setPost("vod", "template", reconcile(own));
  });
}

const vodInput = (draft: VodDraft): ThumbInput => ({
  facts: draft.facts,
  sources: sourcesOf(draft.part.vod, draft.part.start_s, draft.part.end_s),
  photos: photosOf(draft.channel.settings.pictures).map((one) => one.id),
  turn: draft.turn,
  face: faceFor(draft.channel.settings.faces, draft.part.vod),
  picture: draft.channel.twitch_picture,
});

/** The streamer's face for the part's thumbnail is found once a template is picked for it, and drawn on it when it is. */
function useVodFace() {
  const wanted = createMemo(() => {
    const draft = post.vod;
    const input = draft?.thumb === "template" && draft.template && vodInput(draft);
    return draft && input && wantsFace(draft.template!, input.photos) ? { channel: draft.channel, stream: { vod: draft.part.vod, start: draft.part.start_s, end: draft.part.end_s }, category: input.sources.category } : null;
  });
  useStreamFace(wanted, async () => {
    await refreshVodChannel();
    if (!post.vod?.template || !wantsFace(post.vod.template, vodInput(post.vod).photos)) return;
    if (post.vod.drawn) URL.revokeObjectURL(post.vod.drawn);
    setPost("vod", "drawn", null);
    await redrawVod();
  });
}

/** Draws the part's thumbnail for its card, unless it changed again while drawing. */
async function redrawVod() {
  const draft = post.vod;
  if (!draft?.template || draft.drawn) return;
  const design = JSON.stringify(draft.template);
  const jpeg = await thumbnailJpeg(structuredClone(unwrap(draft.template)), vodInput(draft)).catch(() => null);
  if (!jpeg || post.vod?.part.id !== draft.part.id || post.vod.drawn || JSON.stringify(post.vod.template) !== design) return;
  setPost("vod", "drawn", URL.createObjectURL(jpeg));
}

/** Queues the part to be cut; the server makes it a post on the calendar once it is. */
async function sendVodPart(draft: VodDraft, at: Date | null): Promise<string> {
  const account = accountsFor("youtube", post.accounts)[0];
  if (!account) throw new Error(t("Connect a YouTube channel in Connections first."));
  let thumbnail = false;
  if (draft.thumb === "template" && draft.template) {
    const jpeg = draft.drawn ? await (await fetch(draft.drawn)).blob() : await thumbnailJpeg(structuredClone(unwrap(draft.template)), vodInput(draft));
    await uploadThumbnail(draft.part.id, jpeg);
    thumbnail = true;
  } else if (draft.thumb === "upload" && draft.upload) {
    await uploadThumbnail(draft.part.id, draft.upload.file);
    thumbnail = true;
  } else if (draft.thumb === "none" && draft.frame) {
    const url = draft.frame.url ?? (await frameOf(draft.part.vod, draft.frame.at));
    await uploadThumbnail(draft.part.id, await (await fetch(url)).blob());
    thumbnail = true;
  }
  await publishPart(draft.part.id, {
    title: youtubeTitle(post.settings.youtube.title),
    description: finalCaption("youtube").slice(0, 5000),
    privacy: post.settings.youtube.privacy,
    madeForKids: post.settings.youtube.madeForKids,
    tags: [...post.settings.youtube.tags],
    account: account.id,
    thumbnail,
    at: at ? { day: dayKeyAt(at), start: clockAt(at), timeZone: timeZone() } : null,
  });
  if (account.id !== draft.channel.settings.account) void saveChannel(draft.channel.id, { settings: { ...unwrap(draft.channel.settings), account: account.id } }).catch(() => {});
  return accountLabel(account);
}

async function putFiles(files: File[]) {
  const videos = files.filter((file) => mediaKind(file) === "video");
  const kind: PostKind = post.kind === "story" && files.length === 1 ? "story" : videos.length ? "video" : "image";
  const chosen = kind === "story" ? files : kind === "video" ? videos.slice(0, 1) : files.slice(0, MAX_IMAGES);
  const media = await Promise.all(chosen.map(readMedia));
  const replaced = allMedia();
  const first = post.media[0];
  const platforms = post.platforms.filter((id) => platformsFor(kind).includes(id));
  batch(() => {
    setPost("kind", kind);
    setPost("platforms", platforms);
    setPost("accounts", reconcile(accountsForPlatforms(platforms, post.accounts, { keepRemoved: true })));
    setPost("media", media);
    setPost("ownMedia", reconcile({}));
    setPost("cover", null);
    setPost("project", null);
    nameAfterMedia(first, media[0]);
  });
  for (const item of replaced) releaseMedia(item);
}

function templateDraft(name: string, keepTime: boolean): TemplateDraft {
  const when = post.when === "queue" ? "queue" : post.when === "schedule" && keepTime ? "time" : "none";
  return {
    name,
    platforms: [...post.platforms],
    accounts: readChoices(post.accounts),
    caption: post.caption,
    overrides: { ...post.overrides },
    settings: structuredClone(unwrap(post.settings)),
    signature: post.signature,
    thread: keptThread(post.thread.filter((reply) => reply.text.trim())),
    when,
    time: post.time,
    repeat: when === "time" ? post.repeat : "",
  };
}

function applyTemplate(template: PostTemplate) {
  const before = {
    platforms: [...post.platforms],
    accounts: readChoices(post.accounts),
    caption: post.caption,
    overrides: { ...post.overrides },
    settings: structuredClone(unwrap(post.settings)),
    signature: post.signature,
    thread: post.thread.map((reply) => ({ ...reply })),
    when: post.when,
    day: post.day,
    time: post.time,
    repeat: post.repeat,
    repeatEnd: post.repeatEnd,
  };
  const available = availablePlatforms();
  const platforms = template.platforms.filter((id) => available.includes(id));
  const left = template.platforms.filter((id) => !available.includes(id));
  const today = localDateKey(new Date());
  const passed = (atLocal(today, template.time)?.getTime() ?? 0) <= Date.now();
  const day = passed ? localDateKey(new Date(Date.now() + 24 * 60 * 60 * 1000)) : today;

  batch(() => {
    setPost("platforms", platforms);
    setPost("accounts", reconcile(accountsForPlatforms(platforms, template.accounts)));
    setPost("caption", template.caption);
    setPost("overrides", reconcile(Object.fromEntries(Object.entries(template.overrides).filter(([id]) => platforms.includes(id as PlatformId)))));
    setPost("settings", reconcile(structuredClone(template.settings)));
    setPost("signature", template.signature);
    // Fresh ids, so two posts made from the template never share a follow-up's.
    setPost("thread", template.thread.map((reply) => ({ id: newId(), text: reply.text, delay: reply.delay, media: [] })));
    if (template.when === "queue") setPost("when", "queue");
    if (template.when === "time") {
      setPost("when", "schedule");
      setPost("day", day);
      setPost("time", template.time);
      setPost("repeat", template.repeat);
      setPost("repeatEnd", "");
    }
  });
  setEditing("all");
  markTemplateUsed(template.id);

  toast(t("Started from {name}", { name: template.name }), {
    description: left.length
      ? t(
          "{count, plural, one {{names} doesn't take {kind, select, image {pictures} video {video posts} story {story posts} other {text posts}}, so it was left out.} other {{names} don't take {kind, select, image {pictures} video {video posts} story {story posts} other {text posts}}, so they were left out.}}",
          { count: left.length, names: listNames(left), kind: post.kind },
        )
      : undefined,
    action: {
      label: t("Undo"),
      onClick: () =>
        batch(() => {
          setPost("platforms", before.platforms);
          setPost("accounts", reconcile(before.accounts));
          setPost("caption", before.caption);
          setPost("overrides", reconcile(before.overrides));
          setPost("settings", reconcile(before.settings));
          setPost("signature", before.signature);
          setPost("thread", before.thread);
          setPost("when", before.when);
          setPost("day", before.day);
          setPost("time", before.time);
          setPost("repeat", before.repeat);
          setPost("repeatEnd", before.repeatEnd);
        }),
    },
  });
}

const DROP_TITLES: Record<PostKind, string> = {
  text: msg("Drop media, or click to choose"),
  image: msg("Drop pictures"),
  video: msg("Drop a video"),
  story: msg("Drop a picture or a video"),
};

/** `{count}` is how many pictures a post takes. */
const DROP_HINTS: Record<Exclude<PostKind, "text">, string> = {
  image: msg("{count, plural, one {Up to # JPG or PNG picture, 8 MB each} other {Up to # JPG or PNG pictures, 8 MB each}}"),
  video: msg("An MP4 or MOV up to 5 minutes, or a project of yours"),
  story: msg("One JPG or PNG, or an MP4 or MOV up to a minute"),
};

const KIND_MEDIA: Record<PostKind, string> = {
  text: msg("Text posts carry no media."),
  image: msg("Image posts take pictures."),
  video: msg("Video posts take one video."),
  story: msg("A story takes one picture or one video."),
};

function setKind(kind: PostKind) {
  if (kind === post.kind) return;
  const before = {
    kind: post.kind,
    platforms: [...post.platforms],
    accounts: readChoices(post.accounts),
    media: [...post.media],
    ownMedia: copyOwnMedia(),
    project: post.project,
    cover: post.cover,
  };

  const fits = (item: PostMedia) => kind === "story" || item.kind === kind;
  const trim = (items: readonly PostMedia[]) => (kind === "text" ? [] : items.filter(fits).slice(0, kind === "story" ? 1 : undefined));
  const media = trim(post.media);
  const ownMedia = kind === "text" ? {} : copyOwnMedia();
  for (const [id, own] of Object.entries(ownMedia) as [PlatformId, OwnMedia][]) {
    own.items = trim(own.items);
    if (!own.items.length) delete ownMedia[id];
    else if (kind === "story" || !own.items.some((item) => item.kind === "video")) own.cover = null;
  }
  const filesOf = (shared: PostMedia[], own: Composer["ownMedia"]) =>
    new Map([...shared, ...Object.values(own).flatMap((entry) => entry!.items)].map((item) => [item.id, item]));
  const kept = filesOf(media, ownMedia);
  const removed = [...filesOf(before.media, before.ownMedia).values()].filter((item) => !kept.has(item.id));
  const project = kind === "video" || kind === "story" ? post.project : null;
  const available = platformsFor(kind);
  const fitting = post.platforms.filter((id) => available.includes(id));
  const platforms = fitting.length ? fitting : available.filter((id) => connectionsFor(id).length > 0);

  batch(() => {
    setPost("kind", kind);
    setPost("platforms", platforms);
    setPost("accounts", reconcile(accountsForPlatforms(platforms, post.accounts, { keepRemoved: true })));
    setPost("media", media);
    setPost("ownMedia", reconcile(ownMedia));
    setPost("project", project);
    if (kind === "story" || !media.some((item) => item.kind === "video")) setPost("cover", null);
  });

  const dropped = removed.length;
  if (!dropped && project === before.project) return;
  const videos = removed.filter((item) => item.kind === "video").length;
  const what = !dropped
    ? t("Unlinked the project")
    : videos === dropped
      ? t("{count, plural, =1 {Removed the video} other {Removed # videos}}", { count: dropped })
      : videos
        ? t("{count, plural, one {Removed # file} other {Removed # files}}", { count: dropped })
        : t("{count, plural, =1 {Removed a picture} other {Removed # pictures}}", { count: dropped });
  toast(what, {
    description: dropped ? t(KIND_MEDIA[kind]) : t("Only video posts and stories link a project."),
    action: {
      label: t("Undo"),
      onClick: () =>
        batch(() => {
          setPost("kind", before.kind);
          setPost("platforms", before.platforms);
          setPost("accounts", reconcile(before.accounts));
          setPost("media", before.media);
          setPost("ownMedia", reconcile(before.ownMedia));
          setPost("project", before.project);
          setPost("cover", before.cover);
        }),
    },
  });
}

/** The dashboard's own scrollbar is 10px wide where the browser lets it be styled, about the gap the panels keep on the left. */
const SCROLLBAR_IS_GAP = "pointer-fine:supports-[selector(::-webkit-scrollbar)]:pr-0";

/** From this width, media sits beside the words and the week shows under them. */
const ROOMY_FROM = 640;

const SUBMIT_LABELS: Record<When, string> = { now: msg("Post now"), queue: msg("Auto-schedule"), schedule: msg({ message: "Schedule", context: "verb" }) };

export function DashboardNewPostView() {
  const auth = useAuth();
  const [params, setParams] = useSearchParams();
  const [busy, setBusy] = createSignal<"draft" | "post" | "approval" | null>(null);
  const handed = takeHandOff();
  if (handed) {
    void loadPost(handed.post, handed.replace).catch((error) =>
      toast.error(t("Could not open the post"), { description: t((error as Error).message) }),
    );
  }
  const handedFiles = takeHandedFiles();
  if (handedFiles) {
    void putFiles(handedFiles).catch((error) => toast.error(t("Could not open those files"), { description: (error as Error).message }));
  }
  const template = handed ? null : takeTemplate();
  if (template) {
    // Its accounts are picked among the connected ones, so those are read first.
    loadSocialConnections(auth.user()?.id);
    applyTemplate(template);
  }
  if (post.when === "now") setPost("when", "schedule");
  createEffect(on(createMemo(captionWantsName), captionFollowsAccounts, { defer: true }));
  createEffect(() => {
    const kind = kindFromMedia();
    if (kind !== post.kind) setPost("kind", kind);
  });
  createEffect(() => {
    if (handed) return;
    const day = Array.isArray(params.date) ? params.date[0] : params.date;
    if (!isDateKey(day)) return;
    const rawTime = Array.isArray(params.time) ? params.time[0] : params.time;
    const time = rawTime && /^([01]\d|2[0-3]):[0-5]\d$/.test(rawTime) ? rawTime : "09:00";
    batch(() => {
      setPost("when", "schedule");
      setPost("day", day);
      setPost("time", time);
    });
    setParams({ date: undefined, time: undefined }, { replace: true });
  });
  createEffect(() => {
    loadSocialConnections(auth.user()?.id);
    // Keeps a pick whose account was removed, so a saved post never moves to another account.
    const next = accountsForPlatforms(post.platforms, post.accounts, { keepRemoved: true });
    if (!sameChoices(next, post.accounts)) setPost("accounts", reconcile(next));
  });
  const unconnected = () => post.platforms.filter((id) => connectionsFor(id).length === 0);
  createEffect(
    on(
      () => params.project,
      async (key) => {
        if (typeof key !== "string" || !key) return;
        setParams({ project: undefined }, { replace: true });
        const handed = takePostVideo(key);
        const words = takeHandedWords(key);
        const project = await findProject(key);
        if (!project) {
          toast.error(t("That project is no longer on your list"));
          return;
        }
        const fresh = !hasContent();
        const unpicked = !post.platforms.length;
        await attachProject(project, handed);
        if (!words) return;
        // A clip's words replace the last clip's while those are as they were handed.
        const last = lastWords;
        lastWords = words;
        if (!post.caption.trim() || post.caption === last?.caption) setPost("caption", words.caption);
        if (!post.settings.youtube.title.trim() || post.settings.youtube.title === last?.title) setPost("settings", "youtube", "title", words.title);
        if (unpicked) {
          const platforms = clipPlatforms(platformsFor("video").filter((id) => PUBLISHING_PLATFORMS.includes(id) && connectionsFor(id).length > 0));
          batch(() => {
            setPost("platforms", platforms);
            setPost("accounts", reconcile(accountsForPlatforms(platforms)));
          });
        }
        if (fresh && queuedAt()) setPost("when", "queue");
      },
    ),
  );
  createEffect(
    on(
      () => params.part,
      (id) => {
        if (typeof id !== "string" || !id || id === post.vod?.part.id) return;
        void openVodPart(id)
          .catch((error) => toast.error(t("That part couldn't be opened"), { description: error instanceof Error ? error.message : String(error) }))
          .finally(() => {
            if (post.vod?.part.id !== id) setParams({ part: post.vod?.part.id }, { replace: true });
          });
      },
    ),
  );
  // The part stays in the address while it's open, so a reload opens it again. Not as `vod`: that's Clip Studio's open stream, which stays there from page to page.
  createEffect(on(() => post.vod?.part.id, (id) => setParams({ part: id, ...(id ? {} : { thumbnail: undefined }) }, { replace: true }), { defer: true }));
  onMount(() => {
    if (!post.vod) return;
    if (!params.part) setParams({ part: post.vod.part.id }, { replace: true });
    void refreshVodChannel();
  });
  createEffect(() => {
    if (post.vod) keepVod(post.vod);
  });
  onMount(() => {
    const made = projectVideo;
    if (!made) return;
    void findProject(made.key).then((project) => {
      if (project && project.modifiedAt !== made.modifiedAt && projectVideo === made) void attachProject(project);
    });
  });

  const scheduledAt = () => (post.when === "schedule" ? atLocal(post.day, post.time) : null);
  useQueueSlots();
  const [minute, setMinute] = createSignal(0);
  const ticker = setInterval(() => setMinute((count) => count + 1), 60_000);
  onCleanup(() => clearInterval(ticker));
  const queuedAt = createMemo(() => {
    minute();
    return nextQueueTimes(1, { alsoHeld: post.vod?.held })[0] ?? null;
  });

  // X's links count against the owner's plan, so only the owner's own workspaces are checked here.
  const [xUsage] = createResource(() => (post.platforms.includes("x") && !activeScope() && auth.user()?.id) || undefined, () => publisherUsage().catch(() => null));
  const xLinkIssues = createMemo((): PostIssue[] => {
    const usage = xUsage.latest;
    if (!usage || !post.platforms.includes("x") || !hasLink(sentCaption("x"))) return [];
    minute();
    const at = post.when === "schedule" ? scheduledAt()?.getTime() : post.when === "queue" ? queuedAt()?.getTime() : Date.now();
    if (at === undefined) return [];
    const until = xLinksUsedUntil(usage, at, xLinkSends(post.replaces ?? undefined));
    if (until === null) return [];
    const date = new Intl.DateTimeFormat(intlLocale(), { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(until);
    return [{ platform: "x", level: "warning", message: t("Your posts to X with a link are used up until {date}, so this one won't go to X. Take the link out, or leave X off.", { date }) }];
  });

  const vodIssues = (): PostIssue[] => {
    const draft = post.vod;
    if (!draft || !post.platforms.includes("youtube")) return [];
    return [
      ...(accountsFor("youtube", post.accounts).length > 1 ? [{ platform: "youtube" as const, level: "error" as const, message: t("A stream goes to one YouTube channel. Pick one.") }] : []),
      ...(draft.thumb === "upload" && !draft.upload ? [{ platform: "youtube" as const, level: "error" as const, message: t("Pick a picture for the thumbnail, or use the template.") }] : []),
      ...(longVodState() === "disallowed"
        ? [{ platform: "youtube" as const, level: "error" as const, message: t("YouTube doesn't let this channel post videos over 15 minutes. Make the part 15 minutes or shorter in VOD Studio.") }]
        : []),
    ];
  };
  createEffect(on(longVodAccount, () => void checkLongVod()));
  // Back from verifying on YouTube, it's asked again.
  const longVodAgain = () => {
    if (longVodState() === "eligible") void checkLongVod();
  };
  window.addEventListener("focus", longVodAgain);
  onCleanup(() => window.removeEventListener("focus", longVodAgain));
  const issues = createMemo<PostIssue[]>(() => {
    const media = mediaSummary("tiktok");
    return [
      ...checkPost({
        kind: post.kind,
        platforms: post.platforms,
        caption: finalCaption,
        title: (id) => platformTitle(post.settings, id),
        media: mediaSummary,
        settings: post.settings,
      }),
      ...tiktokLimitIssues(post.kind, post.platforms, media?.kind === "video" ? media.duration : null),
      ...xLinkIssues(),
      ...vodIssues(),
      ...(post.kind === "story" ? [] : threadIssues(keptThread(keptReplies()), post.platforms, (index) => summarizeMedia(keptReplies()[index]?.media ?? []))),
      ...post.platforms.flatMap((id): PostIssue[] =>
        connectionsFor(id).length && readChoices(post.accounts)[id]?.length && !accountsFor(id, post.accounts).length
          ? [{ platform: id, level: "error", message: t("Its {platform} account was removed. Pick which account it goes out from.", { platform: socialPlatform(id).name }) }]
          : [],
      ),
    ];
  });
  const errors = () => issues().filter((issue) => issue.level === "error");
  const mediaErrors = createMemo(() => [
    ...(sharingMedia().length ? mediaProblems(post.media) : []),
    ...(post.kind === "story" ? [] : keptReplies().flatMap((reply) => mediaProblems(reply.media))),
    ...post.platforms.flatMap((id) => (post.ownMedia[id] ? mediaProblems(post.ownMedia[id]!.items) : [])),
  ]);
  const scheduleProblem = () => {
    if (post.when === "schedule" && post.repeat && post.repeatEnd.startsWith("on:") && post.repeatEnd.slice(3) < post.day) {
      return msg("Pick an end on or after the first post");
    }
    const next = nextSeriesRun();
    if (next !== undefined) return next ? null : msg("This series has no runs left. Pick a later end, or a new first day.");
    if (post.when === "schedule") return scheduleTimeProblem(scheduledAt());
    if (post.when === "queue" && !queuedAt()) return queueSlots().length ? msg("All your times are taken") : msg("Add a time to Auto-schedule first");
    return null;
  };

  const toInbox = () => post.kind !== "story" && post.platforms.length > 0 && post.platforms.every((id) => id === "tiktok") && post.settings.tiktok.inbox;
  const livePlatforms = () => post.platforms.filter((id) => PUBLISHING_PLATFORMS.includes(id));
  const ready = () => post.platforms.length > 0 && errors().length === 0 && mediaErrors().length === 0 && !busy();
  const canSubmit = () => ready() && (toInbox() || !scheduleProblem());

  const reset = () => {
    for (const item of [...allMedia(), ...threadMedia()]) releaseMedia(item);
    dropVodPictures();
    setPost(reconcile(freshComposer([...post.platforms], post.kind)));
    setEditing("all");
    savedMark = null;
  };

  const openCalendar = (when: Date) => setParams({ dashboard: "calendar", date: localDateKey(when), view: undefined });

  const titleOf = () => {
    const fallback = post.project?.name ?? (post.media[0] ? baseName(post.media[0].file) : t("Untitled post"));
    if (post.kind === "story") return postTitle("", t("Story · {name}", { name: fallback }));
    return postTitle(post.settings.youtube.title || post.caption, fallback);
  };

  const untimedDay = () => (post.when === "schedule" && !scheduledAt() ? atLocal(post.day, "00:00") : null);

  /** Networks plan.video only plans for keep their files too, or the post would reopen without them. */
  const keptFiles = (): PostFiles => {
    const owners = post.platforms.filter((id) => post.ownMedia[id]);
    return {
      shared: sharingMedia().length ? post.media.map((item) => item.file) : [],
      own: Object.fromEntries(owners.map((id) => [id, post.ownMedia[id]!.items.map((item) => item.file)])),
      thread: post.kind === "story" ? {} : Object.fromEntries(keptReplies().map((reply) => [reply.id, reply.media.map((item) => item.file)])),
    };
  };

  /** Read now: the composer is cleared before the picture is made. */
  const keepThumbnail = (id: string) => {
    const first = post.platforms[0];
    const item = (first ? mediaFor(first)[0] : undefined) ?? post.media[0];
    const cover = item?.kind === "video" ? ((first ? coverFor(first) : post.cover)?.time ?? null) : null;
    const projectCover = post.project?.cover ?? null;
    const making = item ? thumbnailFromFile(item.file, cover) : projectCover ? shrinkToThumbnail(projectCover) : Promise.resolve(null);
    void making.then((made) => made && setPostThumbnail(id, made));
  };

  const save = async (status: "draft" | "scheduled" | "posted", at?: Date) => {
    const untimed = status === "draft" && !at ? untimedDay() : null;
    const queued = post.when === "queue" ? nextQueueTimes(1)[0] : undefined;
    const when = at ?? scheduledAt() ?? queued ?? untimed ?? nextSlot();
    const id = post.replaces ?? newId();
    const error = await savePosts([
      {
        id,
        title: titleOf(),
        caption: post.kind === "story" ? "" : appendSignature(post.caption, signatureText()),
        platforms: post.platforms,
        accounts: accountsForPlatforms(post.platforms, post.accounts, { keepRemoved: true }),
        link: post.platforms.includes("pinterest") ? post.settings.pinterest.link : undefined,
        projectId: post.project?.key,
        coverTime: post.kind === "story" ? null : (coverFor("tiktok")?.time ?? null),
        tiktok: post.platforms.includes("tiktok") && post.kind !== "story" ? tiktokPostSettings(post.settings) : undefined,
        youtube:
          post.platforms.includes("youtube") && post.kind !== "story"
            ? youtubePostSettings(post.settings, finalCaption("youtube"), { short: youtubeFormat(mediaSummary("youtube")) === "short" })
            : undefined,
        instagram: post.platforms.includes("instagram") && post.kind !== "story" ? instagramPostSettings(post.settings) : undefined,
        x: post.platforms.includes("x") && post.kind !== "story" ? xPostSettings(post.settings) : undefined,
        pinterest: post.platforms.includes("pinterest") && post.kind !== "story" ? pinterestPostSettings(post.settings) : undefined,
        story: post.kind === "story",
        thread: post.kind === "story" ? [] : keptThread(keptReplies()),
        captions: post.kind === "story" ? undefined : ownCaptions(),
        files: keptFiles(),
        when,
        untimed: !!untimed,
        repeat: post.when === "schedule" ? post.repeat : "",
        repeatEnd: post.when === "schedule" && post.repeat ? post.repeatEnd : "",
        status,
      },
    ]);
    if (error) {
      toast.error(t("Could not save the post"), { description: t(error) });
      return null;
    }
    savedMark = contentMark();
    keepThumbnail(id);
    if (post.platforms.includes("pinterest") && post.kind !== "story") rememberPinterestBoard(post.settings.pinterest.board);
    return { when, id };
  };

  const saveDraft = async () => {
    if (busy()) return;
    setBusy("draft");
    try {
      const untimed = !!untimedDay();
      const saved = await save("draft");
      if (!saved) return;
      const { when } = saved;
      track("post_draft_saved", { platforms: post.platforms.length, kind: post.kind });
      toast.success(t("Saved as a draft"), {
        description: untimed
          ? t("On your calendar for {date}, with no set time.", { date: formatDay(when) })
          : t("On your calendar for {date}.", { date: formatWhen(when) }),
        action: { label: t("Open calendar"), onClick: () => openCalendar(when) },
      });
      reset();
    } finally {
      setBusy(null);
    }
  };

  const publishNow = async () => {
    const userId = auth.user()?.id;
    if (!userId) {
      toast.error(t("Sign in before posting."));
      return;
    }
    const live = livePlatforms();
    loadSocialConnections(userId);
    if (live.includes("tiktok") && !accountsFor("tiktok", post.accounts).some((item) => item.tiktok)) {
      toast.error(t("Connect TikTok first"), { description: t("Open Connections and sign in with TikTok.") });
      return;
    }
    if (live.includes("youtube") && !accountsFor("youtube", post.accounts).some((item) => item.youtube)) {
      toast.error(t("Connect YouTube first"), {
        description: t("Open Connections and sign in with the Google account that owns the channel."),
      });
      return;
    }
    if (live.includes("bluesky") && !accountsFor("bluesky", post.accounts).some((item) => item.bluesky)) {
      toast.error(t("Connect Bluesky first"), { description: t("Open Connections and sign in with your handle and an app password.") });
      return;
    }
    if (live.includes("linkedin") && !accountsFor("linkedin", post.accounts).some((item) => item.linkedin)) {
      toast.error(t("Connect LinkedIn first"), { description: t("Open Connections and sign in with LinkedIn.") });
      return;
    }
    if (live.includes("x") && !accountsFor("x", post.accounts).some((item) => item.x)) {
      toast.error(t("Connect X first"), { description: t("Open Connections and sign in with X.") });
      return;
    }
    for (const network of META_NETWORKS) {
      if (live.includes(network) && !accountsFor(network, post.accounts).some((item) => item[network])) {
        toast.error(t("Connect {network} first", { network: META_NAMES[network] }), { description: t("Open Connections and sign in with {network}.", { network: META_NAMES[network] }) });
        return;
      }
    }
    // YouTube needs a video; TikTok and Instagram a video or pictures.
    const lacking = (["tiktok", "youtube", "instagram"] as const).filter(
      (id) => live.includes(id) && !(id === "youtube" ? mediaFor(id).some((item) => item.kind === "video") : mediaFor(id).length),
    );
    if (lacking.length) {
      toast.error(lacking.includes("youtube") ? t("Attach a video") : t("Attach a video or pictures"), {
        description: post.project ? t("The project's video didn't export. Retry it on the post, or attach a video.") : t("Posting from here sends the files on this post."),
      });
      return;
    }

    const caption = live.includes("tiktok") ? finalCaption("tiktok") : undefined;
    const staying = post.platforms.filter((id) => !PUBLISHING_PLATFORMS.includes(id));
    const inbox = live.includes("tiktok") && post.settings.tiktok.inbox;
    const saved = await save(staying.length ? "draft" : "scheduled", new Date());
    if (!saved) return;
    track("post_published", { platforms: post.platforms.length, kind: post.kind });
    reset();
    const names = listNames(live);
    toast(inbox && live.length === 1 ? t("Sending to your TikTok inbox") : t("Publishing to {platforms}", { platforms: names }), {
      description: [
        isUploading(saved.id) ? t("Uploading now. Keep this tab open until it's done.") : null,
        inbox && live.length === 1 ? t("Open the notification in TikTok to edit it and post it.") : null,
        inbox && live.length > 1 ? t("TikTok sends it to your inbox.") : null,
        staying.length ? t("{count, plural, one {{names} stays a draft.} other {{names} stay a draft.}}", { count: staying.length, names: listNames(staying) }) : null,
        live.includes("tiktok") && !inbox ? t("TikTok can take a few minutes to process it before it shows on your profile.") : null,
        live.includes("youtube") ? t("YouTube may still be processing it after the upload.") : null,
        live.includes("bluesky") && !mediaFor("bluesky").length ? t("Bluesky gets the words alone.") : null,
        live.includes("linkedin") && !mediaFor("linkedin").length ? t("LinkedIn gets the words alone.") : null,
        live.includes("x") && !mediaFor("x").length ? t("X gets the words alone.") : null,
        live.includes("facebook") && !mediaFor("facebook").length ? t("Facebook gets the words alone.") : null,
        live.includes("threads") && !mediaFor("threads").length ? t("Threads gets the words alone.") : null,
      ]
        .filter(Boolean)
        .join(" "),
      action: { label: t("Open Posts"), onClick: () => setParams({ dashboard: "posts" }) },
    });
    void sendPost(saved.id, userId, caption, {
      bluesky: live.includes("bluesky") ? finalCaption("bluesky") : undefined,
      linkedin: live.includes("linkedin") ? finalCaption("linkedin") : undefined,
      x: live.includes("x") ? finalCaption("x") : undefined,
      instagram: live.includes("instagram") ? finalCaption("instagram") : undefined,
      facebook: live.includes("facebook") ? finalCaption("facebook") : undefined,
      threads: live.includes("threads") ? finalCaption("threads") : undefined,
    });
  };

  const submit = async () => {
    if (!canSubmit()) return;
    setBusy("post");
    try {
      // The linked project's video may still be rendering; the post goes once it lands and is checked again then.
      if (exportRun && (!(await projectExportDone()) || errors().length || mediaErrors().length)) return;
      // Without the project's video, as when its export failed, networks that take words alone would get only those.
      if (projectVideoMissing()) {
        toast.error(t("Attach a video"), { description: t("The project's video didn't export. Retry it on the post, or attach a video.") });
        return;
      }

      // Guest mode's demo never sends anything.
      if (auth.isGuest()) {
        askForAccount({ reason: post.when === "now" || toInbox() ? "post" : "schedule" });
        return;
      }

      if (post.vod) {
        await sendVod();
        return;
      }

      if (toInbox()) {
        await publishNow();
        return;
      }

      if (post.when !== "now") {
        const queued = post.when === "queue";
        const next = nextSeriesRun();
        const saved = await save("scheduled");
        if (!saved) return;
        const { when } = saved;
        const shown = next ?? when;
        track(queued ? "post_queued" : "post_scheduled", { platforms: post.platforms.length, kind: post.kind });
        const cadence = !queued && post.repeat ? cadencePhrase(post.repeat, localDateKey(when)) : null;
        const end = cadence ? resolveRepeatEnd(post.repeatEnd, post.repeat, localDateKey(when)) : null;
        const repeats = cadence && (end ? t("{cadence} until {date}", { cadence, date: formatCalendarDay(end) }) : cadence);
        toast.success(t("Scheduled for {date}", { date: formatWhen(shown) }), {
          description: [
            isUploading(saved.id) ? t("Uploading now. Keep this tab open until it's done.") : null,
            [repeats ? t("Then {repeats}", { repeats }) : null, post.platforms.map((id) => socialPlatform(id).name).join(", ")].filter(Boolean).join(". "),
          ]
            .filter(Boolean)
            .join(" "),
          icon: <StashMark />,
          action: { label: t("Open calendar"), onClick: () => openCalendar(shown) },
        });
        reset();
        return;
      }

      if (livePlatforms().length) {
        await publishNow();
        return;
      }

      const saved = await save("draft");
      if (!saved) return;
      const { when } = saved;
      track("post_now_unavailable", { platforms: post.platforms.length });
      toast(t("Publishing isn't switched on yet"), {
        description: t("It's saved as a draft on your calendar, ready for when it is."),
        action: { label: t("Open calendar"), onClick: () => openCalendar(when) },
      });
      reset();
    } finally {
      setBusy(null);
    }
  };

  const sendVod = async () => {
    const draft = post.vod!;
    const at = post.when === "schedule" ? scheduledAt() : post.when === "queue" ? (nextQueueTimes(1, { alsoHeld: draft.held })[0] ?? null) : null;
    const title = youtubeTitle(post.settings.youtube.title);
    try {
      const channel = await sendVodPart(draft, at);
      track(at ? "vod_part_scheduled" : "vod_part_sent", { queued: post.when === "queue" });
      toast.success(at ? t("{title} goes up on {channel} at {time}", { title, channel, time: formatWhen(at) }) : t("{title} goes up on {channel} once it's cut", { title, channel }));
      sessionStorage.removeItem(keptKey(draft.part.id));
      savedMark = contentMark();
      reset();
      setParams({ dashboard: "vods" });
    } catch (error) {
      if (!vodsOutShown(error)) toast.error(t("That video couldn't be sent"), { description: error instanceof Error ? error.message : String(error) });
    }
  };

  /** Posts here wait for an owner or admin, as does a member's change to one already waiting. VOD parts go from the owner's own workspace. */
  const mustAsk = () => !post.vod && !toInbox() && (mustAskForApproval(auth.user()?.id) || (!canApprove() && !!replacing() && awaitingApproval(replacing()!)));
  const canAsk = () => !post.vod && !toInbox() && (mustAsk() || !paidToolsLocked() || !!(post.replaces && previewOf(post.replaces)));

  const askApproval = async () => {
    if (!canSubmit() || busy()) return;
    if (auth.isGuest()) {
      askForAccount({ reason: "approval" });
      return;
    }
    setBusy("approval");
    try {
      if (exportRun && (!(await projectExportDone()) || errors().length || mediaErrors().length)) return;
      if (projectVideoMissing()) {
        toast.error(t("Attach a video"), { description: t("The project's video didn't export. Retry it on the post, or attach a video.") });
        return;
      }
      const saved = await save("draft");
      if (!saved) return;
      const asked = await askForApproval(saved.id, personName(auth.user()));
      track("post_approval_asked", { platforms: post.platforms.length, kind: post.kind });
      reset();
      if ("error" in asked) {
        toast.error(t("Saved as a draft"), { description: t(asked.error), action: { label: t("Open calendar"), onClick: () => openCalendar(saved.when) } });
        return;
      }
      toast.success(t("Sent for approval"), {
        description: t("It goes out {when} once it's approved. Send the link to whoever approves it.", { when: formatWhen(saved.when) }),
        action: { label: t("Copy link"), onClick: () => void copyApprovalLink(asked.previewId) },
      });
    } finally {
      setBusy(null);
    }
  };

  const [nowFrom, setNowFrom] = createSignal<Exclude<When, "now"> | null>(null);
  const laterWhen = () => nowFrom() ?? (post.when === "now" ? "schedule" : post.when);
  const postNow = async () => {
    if (!ready() || post.when === "now" || editingSeries()) return;
    const before = post.when;
    batch(() => {
      setNowFrom(before);
      setPost("when", "now");
    });
    try {
      await submit();
    } finally {
      setNowFrom(null);
      if ((post.when as When) === "now") setPost("when", before);
    }
  };

  let submitGroup: HTMLSpanElement | undefined;
  const hasOtherWays = () => !toInbox() && !mustAsk();
  const submitLabel = () => {
    if (mustAsk() || busy() === "approval") return t("Ask for approval");
    if (toInbox()) return t("Send to inbox");
    return t(SUBMIT_LABELS[nowFrom() ? "now" : laterWhen()]);
  };

  // The crop is said once, under the pictures, by CropNote.
  const mirror = () => issues().filter((issue) => !issue.crop);

  onMount(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      void (mustAsk() ? askApproval() : submit());
    };
    window.addEventListener("keydown", onKeyDown);
    onCleanup(() => window.removeEventListener("keydown", onKeyDown));
  });

  const [columns, setColumns] = createSignal<HTMLDivElement>();
  const [roomy, setRoomy] = createSignal(false);
  const split = () => roomy() && post.kind !== "story";
  const goesOut = () => nextSeriesRun() ?? (post.when === "queue" ? queuedAt() : atLocal(post.day, post.time));
  const goesOutAt = (day: string, time: string) =>
    batch(() => {
      setPost("when", "schedule");
      setPost("day", day);
      setPost("time", time);
    });
  createEffect(() => {
    const element = columns();
    if (!element) return;
    const observer = new ResizeObserver(() => setRoomy(element.clientWidth >= ROOMY_FROM));
    observer.observe(element);
    onCleanup(() => observer.disconnect());
  });

  return (
    <div class="@container flex min-h-0 flex-1 gap-2 overflow-hidden bg-(--plane-canvas)">
      <Show when={params.thumbnail === "edit" && post.vod?.template ? post.vod : null} fallback={<>
      <main class="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg bg-(--plane-surface-1) max-md:rounded-none">
        <DashboardPageHeader>
          <Show when={hasContent()}>
            <PlaneButton variant="ghost" size="lg" onClick={reset}>
              {t("Start over")}
            </PlaneButton>
          </Show>
          <Show when={!post.vod}>
            <TemplatesMenu canSave={hasContent() || post.platforms.length > 0} />
          </Show>
        </DashboardPageHeader>

        <div class="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
          <div class={cx("flex min-h-full flex-col gap-2 px-2 pb-2", SCROLLBAR_IS_GAP)}>
            <section class={cx(formPanel, "flex flex-col")}>
              <div class="flex min-h-10 items-center gap-4 px-3 py-1.5">
                <h2 class="shrink-0 text-sm font-semibold text-foreground">{t("Post to")}</h2>
                <div class="min-w-0 flex-1">
                  <AccountGroupPicker
                    menu
                    class="justify-end"
                    platforms={post.platforms}
                    accounts={post.accounts}
                    available={availablePlatforms()}
                    onPick={(ids, accounts) => batch(() => {
                      setPost("platforms", ids);
                      setPost("accounts", reconcile(accounts));
                    })}
                  />
                </div>
              </div>
              <div class="flex flex-col gap-3 px-2 pb-2">
                <PlatformPicker
                  variant="logos"
                  value={post.platforms}
                  accounts={post.accounts}
                  available={availablePlatforms()}
                  onChange={(ids, accounts) => batch(() => {
                    setPost("platforms", ids);
                    setPost("accounts", reconcile(accounts));
                  })}
                />
                <Show when={unconnected().length}>
                  <p class="px-1 pb-1 text-xs text-muted-foreground">
                    {t("{count, plural, one {{names} has no account yet.} other {{names} have no account yet.}}", { count: unconnected().length, names: listNames(unconnected()) })}{" "}
                    <button
                      type="button"
                      class="rounded-md text-foreground underline-offset-2 hover:underline focus-ring"
                      onClick={() => setParams({ dashboard: "connections" })}
                    >
                      {t("{count, plural, one {Add it in Connections} other {Add them in Connections}}", { count: unconnected().length })}
                    </button>
                  </p>
                </Show>
              </div>
            </section>

            <EditingTabs />
            <div ref={setColumns} class="gap-2" classList={{ "flex-1": !roomy(), "shrink-0": roomy(), "flex flex-col": !split(), "grid grid-cols-[minmax(16rem,38%)_minmax(0,1fr)]": split() }}>
              <MediaSection />
              <Show when={post.kind !== "story"}>
                <div class="flex min-w-0 flex-1 flex-col gap-2">
                  <TitleSection />
                  <CaptionSection short={split()} />
                </div>
              </Show>
            </div>
            <Show when={post.kind !== "story" && !post.vod}>
              <ThreadSection />
            </Show>
            <PlatformSettingsSection />
            <Show when={roomy() && !toInbox()}>
              <PostWeek
                at={goesOut()}
                title={postTitle(post.caption, platformTitle(post.settings, "youtube") || t("New post"))}
                platforms={post.platforms}
                without={post.replaces}
                onPick={goesOutAt}
              />
            </Show>
            <Show when={mirror().length}>
              <IssueList issues={mirror()} names={post.platforms.length > 1} class="px-3 pt-2 @3xl:hidden" />
            </Show>
          </div>
        </div>

        <footer class="flex shrink-0 border-t border-(--plane-border-subtle)">
          <div class="flex w-full flex-wrap items-center justify-end gap-2 p-2 @max-3xl:pr-16 max-md:pr-2! pointer-fine:supports-[selector(::-webkit-scrollbar)]:@3xl:pr-2.5">
            <Show when={!toInbox()}>
              <WhenButton problem={scheduleProblem()} queuedAt={queuedAt()} />
            </Show>
            <span class="flex-1" />
            <Show when={!post.vod}>
              <Button variant="secondary" class={cx(footerButton, "shadow-none")} disabled={!!busy() || (!hasContent() && !post.platforms.length)} onClick={() => void saveDraft()}>
                {t("Save draft")}
              </Button>
            </Show>
            <span
              ref={submitGroup}
              class="inline-flex items-center"
              title={
                !toInbox() &&
                post.platforms.includes("tiktok") &&
                post.settings.tiktok.disclose &&
                !post.settings.tiktok.yourBrand &&
                !post.settings.tiktok.brandedContent
                  ? t("You need to indicate if your content promotes yourself, a third party, or both.")
                  : undefined
              }
            >
              <Tooltip>
                <TooltipTrigger
                  as={Button}
                  class={cx(footerButton, "button-type md:px-4", hasOtherWays() && "rounded-r-none")}
                  disabled={!canSubmit()}
                  onClick={() => void (mustAsk() ? askApproval() : submit())}
                >
                  <Show when={busy() === "post" || busy() === "approval"}>
                    <Icon name="spinner-loader" class="-ml-1 size-5 animate-spin" />
                  </Show>
                  {submitLabel()}
                </TooltipTrigger>
                <TooltipContent shortcut="⌘↵">{submitLabel()}</TooltipContent>
              </Tooltip>
              <Show when={hasOtherWays()}>
                <DropdownMenu placement="top-end" gutter={6} getAnchorRect={() => submitGroup?.getBoundingClientRect()}>
                  {/* A time that has passed stops Schedule, not Post now. */}
                  <DropdownMenuTrigger as={Button} class={cx(footerButton, "relative w-8 rounded-l-none px-0 before:absolute before:inset-y-2 before:left-0 before:w-px before:bg-current/30 max-md:w-7 max-md:px-0")} disabled={!ready()} aria-label={t("More options")}>
                    <Icon name="chevron-down" class="size-5" />
                  </DropdownMenuTrigger>
                  <DropdownMenuPortal>
                    <DropdownMenuContent class="min-w-(--kb-popper-anchor-width) max-w-60 rounded-[10px]! bg-(--plane-layer-2)">
                      <DropdownMenuItem tone="neutral" class="h-8 gap-2 rounded-md! pr-3 font-450" disabled={editingSeries()} onSelect={() => void postNow()}>
                        <Icon name="send" class="size-5" />
                        {t("Post now")}
                      </DropdownMenuItem>
                      <Show when={editingSeries()}>
                        <p class="px-2 pb-1.5 text-xs text-muted-foreground">{t("A repeating post goes out at its times. Saving it here keeps the series.")}</p>
                      </Show>
                      <Show when={canAsk()}>
                        <DropdownMenuItem tone="neutral" class="h-8 gap-2 rounded-md! pr-3 font-450" disabled={!canSubmit()} onSelect={() => void askApproval()}>
                          <Icon name="confirm-check" class="size-5" />
                          {t("Ask for approval")}
                        </DropdownMenuItem>
                      </Show>
                    </DropdownMenuContent>
                  </DropdownMenuPortal>
                </DropdownMenu>
              </Show>
            </span>
          </div>
        </footer>
      </main>

      <PreviewPanel issues={issues()} />
      </>}>
        {(draft) => <VodThumbnailPage draft={draft()} onBack={() => setParams({ thumbnail: undefined })} />}
      </Show>
      <SlotPictureEditor />
      <SlotVideoEditor />
    </div>
  );
}

type MediaSlot = {
  platform?: PlatformId;
  items(): PostMedia[];
  setItems(items: PostMedia[]): void;
  cover(): Cover | null;
  setCover(cover: Cover | null): void;
};

const SHARED_MEDIA: MediaSlot = {
  items: () => post.media,
  setItems: (items) => setPost("media", items),
  cover: () => post.cover,
  setCover: (cover) => setPost("cover", cover),
};

function ownMediaSlot(id: PlatformId): MediaSlot {
  return {
    platform: id,
    items: () => post.ownMedia[id]?.items ?? [],
    setItems: (items) => setPost("ownMedia", id, "items", items),
    cover: () => post.ownMedia[id]?.cover ?? null,
    setCover: (cover) => setPost("ownMedia", id, "cover", cover),
  };
}

const maxFor = (slot: MediaSlot) => (post.kind === "story" ? 1 : slot.platform ? picturesOut(slot.platform) : MAX_IMAGES);


const [editingPicture, setEditingPicture] = createSignal<{ slot: MediaSlot; item: PostMedia } | null>(null);
const [editingVideo, setEditingVideo] = createSignal<{ slot: MediaSlot; item: PostMedia } | null>(null);

/** The networks that cut this slot's first picture from the middle as it is now. */
function croppedBy(slot: MediaSlot): PlatformId[] {
  const first = slot.items()[0];
  if (post.kind !== "image" || first?.kind !== "image") return [];
  const aspect = first.width / first.height;
  return (slot.platform ? [slot.platform] : sharingMedia()).filter((id) => {
    const range = socialPlatform(id).imageAspect;
    return range && (aspect < range.min || aspect > range.max);
  });
}

function SlotPictureEditor() {
  onCleanup(() => setEditingPicture(null));
  const suggest = (slot: MediaSlot, item: PostMedia) =>
    post.kind === "image"
      ? suggestedShape(item, (slot.platform ? [slot.platform] : sharingMedia()).flatMap((id) => socialPlatform(id).imageAspect ?? []))
      : undefined;
  const replace = (slot: MediaSlot, old: PostMedia, next: PostMedia) => {
    if (!slot.items().some((entry) => entry.id === old.id)) return false;
    slot.setItems(slot.items().map((entry) => (entry.id === old.id ? next : entry)));
    releaseUnused([old]);
    return true;
  };
  return (
    <Show when={editingPicture()}>
      {(open) => (
        <EditPicture
          item={open().item}
          suggest={suggest(open().slot, open().item)}
          onReplace={(next) => replace(open().slot, open().item, next)}
          onClose={() => setEditingPicture(null)}
        />
      )}
    </Show>
  );
}

/** Opens on the file the video came from, so an earlier trim can be widened or undone. */
function SlotVideoEditor() {
  onCleanup(() => setEditingVideo(null));
  return (
    <Show when={editingVideo()}>
      {(open) => {
        const { slot, item } = open();
        const original = item.videoEdit?.original ?? item.file;
        return (
          <VideoEditor
            file={original}
            edit={item.videoEdit?.settings}
            onSave={async (file, edit) => {
              const read = await readMedia(file);
              const next = edit ? { ...read, videoEdit: { original, settings: edit } } : read;
              if (!slot.items().some((entry) => entry.id === item.id)) return releaseMedia(read);
              slot.setItems(slot.items().map((entry) => (entry.id === item.id ? next : entry)));
              // Its times and frame no longer match the video.
              slot.setCover(null);
              releaseUnused([item]);
            }}
            onClose={() => setEditingVideo(null)}
          />
        );
      }}
    </Show>
  );
}

function giveOwnMedia(id: PlatformId) {
  const items = post.kind === "image" ? post.media.slice(0, picturesOut(id)) : [...post.media];
  setPost("ownMedia", id, { items, cover: post.cover });
}

function dropOwnMedia(id: PlatformId) {
  const items = post.ownMedia[id]?.items ?? [];
  setPost(
    "ownMedia",
    produce((own) => {
      delete own[id];
    }),
  );
  releaseUnused(items);
}

function MediaSection() {
  const active = () => {
    const current = editing();
    return current !== "all" && post.platforms.includes(current) ? current : "all";
  };
  const own = () => {
    const id = active();
    return id !== "all" && post.ownMedia[id] ? id : undefined;
  };
  const hint = () => {
    const id = active();
    if (id !== "all" && !own()) return t("Same as all platforms");
    return id === "all" ? undefined : t("Only for {platform}", { platform: socialPlatform(id).name });
  };

  const canBeStory = () =>
    !post.vod && active() === "all" && (post.kind === "story" || (!Object.keys(post.ownMedia).length && post.media.length + (post.project ? 1 : 0) === 1));
  const toggleStory = () =>
    setKind(post.kind !== "story" ? "story" : post.project || post.media[0]?.kind === "video" ? "video" : "image");

  return (
    <FormSection
      grow={post.kind === "story"}
      title={t("Media")}
      hint={hint()}
      action={
        <span class="-mr-1 flex items-center gap-2">
          <Show when={canBeStory()}>
            <Button variant="link" size="small" class="text-xs" onClick={toggleStory}>
              {post.kind === "story" ? t("Make it a post") : t("Make it a story")}
            </Button>
          </Show>
          <Show when={own()}>
            {(id) => (
              <Button variant="link" size="small" class="text-xs" onClick={() => dropOwnMedia(id())}>
                {t("Use the shared media")}
              </Button>
            )}
          </Show>
        </span>
      }
    >
      <Switch>
        <Match when={post.vod}>{(draft) => <VodPartCard draft={draft()} />}</Match>
        <Match when={active() === "all"}>
          <MediaEditor slot={SHARED_MEDIA} />
          <SharedMediaNote />
        </Match>
        <Match when={own()} keyed>
          {(id) => <MediaEditor slot={ownMediaSlot(id)} />}
        </Match>
        <Match when={active() !== "all" && (active() as PlatformId)} keyed>
          {(id) => <SharedMediaNotice platform={id} />}
        </Match>
      </Switch>
    </FormSection>
  );
}

const VOD_THUMBS = [
  { value: "template" as const, label: msg("Template") },
  { value: "upload" as const, label: msg("Your own") },
  { value: "none" as const, label: msg("YouTube's") },
];

const VOD_THUMB_TILE = "flex w-full flex-col gap-1.5 rounded-lg border p-1 pb-2 text-xs font-medium transition-colors focus-ring";

/** The Template tile: picks the template thumbnail and opens the channel's templates to choose from. */
function VodTemplatePicker(props: { draft: VodDraft; class: string; classList: Record<string, boolean>; children: JSX.Element }) {
  const [, setParams] = useSearchParams();
  const [open, setOpen] = createSignal(false);
  const current = () => (props.draft.template ? designIdOf(props.draft.template) : null);
  // The one in use is drawn with this video's own changes.
  const designs = createMemo(() =>
    designsOf(props.draft.channel.settings).map((entry) => (entry.id === current() ? { id: entry.id, design: props.draft.template! } : entry)),
  );
  const input = createMemo(() => vodInput(props.draft));
  const toggle = (next: boolean) => {
    setOpen(next);
    if (!next) return;
    setPost("vod", "thumb", "template");
    void refreshVodChannel();
  };
  const pick = (id: string, design: VodThumb) => {
    setOpen(false);
    if (id === current()) return;
    setVodTemplate(design);
    void redrawVod();
  };
  return (
    <Popover placement="bottom-start" gutter={6} open={open()} onOpenChange={toggle}>
      <PopoverTrigger as="button" type="button" aria-pressed={props.draft.thumb === "template"} class={props.class} classList={props.classList}>
        {props.children}
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent aria-label={t("Template")} class="max-h-[min(26rem,var(--kb-popper-content-available-height))] w-[22rem] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl p-3">
          <Suspense fallback={<div class="h-20" />}>
            <DesignGrid class="grid-cols-3" designs={designs()} current={current()} input={input()} onPick={(entry) => pick(entry.id, entry.design)}>
              <button
                type="button"
                class="group flex min-w-0 flex-col gap-1.5 text-muted-foreground outline-none hover:text-foreground"
                onClick={() => setParams({ dashboard: "vods", tab: "thumbnails", channel: props.draft.channel.id, part: undefined })}
              >
                <span class="flex aspect-video w-full items-center justify-center rounded-md bg-foreground/6 transition-colors group-hover:bg-foreground/10 group-focus-visible:ring-2 group-focus-visible:ring-ring">
                  <PlusIcon class="size-4" />
                </span>
                <span class="w-full truncate text-center text-[10px] leading-4">{t("New template")}</span>
              </button>
            </DesignGrid>
          </Suspense>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

function VodPartCard(props: { draft: VodDraft }) {
  useVodFace();
  const [, setParams] = useSearchParams();
  let file!: HTMLInputElement;
  const part = () => props.draft.part;
  const thumbs = () => VOD_THUMBS.filter((option) => option.value !== "template" || props.draft.template);
  const span = () => (part().start_s ? `${clockOf(part().start_s)} – ${clockOf(part().end_s)}` : "");
  const pictureOf = (thumb: VodDraft["thumb"]) => vodPicture(props.draft, thumb) ?? (thumb === "upload" ? undefined : part().stream.thumb) ?? undefined;
  const [picking, setPicking] = createSignal(false);
  const setFrame = (at: number | null) => {
    setPicking(false);
    setPost("vod", "frame", at === null ? null : { at, url: null });
    void loadVodFrame();
  };
  const pick = (picked: File | undefined) => {
    if (!picked) return;
    if (picked.size > 2 * 1024 ** 2) {
      toast.error(t("YouTube takes thumbnails under 2 MB."));
      return;
    }
    if (props.draft.upload) URL.revokeObjectURL(props.draft.upload.url);
    batch(() => {
      setPost("vod", "upload", { file: picked, url: URL.createObjectURL(picked) });
      setPost("vod", "thumb", "upload");
    });
  };
  const choose = (thumb: VodDraft["thumb"]) => {
    if (thumb === "upload" && !props.draft.upload) return file.click();
    setPost("vod", "thumb", thumb);
    if (thumb === "none") setPicking(true);
  };
  const tileState = (active: boolean) => ({
    "border-primary bg-primary/10 text-foreground": active,
    "border-transparent bg-(--plane-layer-2) text-(--plane-text-secondary) hover:bg-(--plane-layer-2-active) hover:text-foreground": !active,
  });
  const face = (option: (typeof VOD_THUMBS)[number]) => (
    <>
      <span class="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-md bg-(--plane-fill-subtle)">
        <Show when={pictureOf(option.value)} fallback={<Icon name={option.value === "upload" ? "upload" : "image"} class="size-6 text-muted-foreground" />}>
          {(src) => <img src={src()} alt="" referrerpolicy="no-referrer" class="size-full object-cover" draggable={false} />}
        </Show>
        <Show when={option.value === "none" && props.draft.frame}>
          {(frame) => <span class="absolute right-1 bottom-1 rounded bg-black/75 px-1 text-[10px] leading-4 font-medium text-white tabular-nums">{clockOf(frame().at)}</span>}
        </Show>
      </span>
      <span class="flex w-full min-w-0 items-center justify-center px-1">
        <span class="truncate">{option.value === "none" && props.draft.frame ? t({ message: "Frame", context: "A frame of the stream as the video's thumbnail" }) : t(option.label)}</span>
        <Show when={option.value !== "upload"}>
          <Icon name="chevron-down" class="-my-1 -mr-1 size-5 shrink-0" />
        </Show>
      </span>
    </>
  );
  return (
    <div class="group/vod flex flex-1 flex-col gap-3">
      <div class="flex items-start gap-2">
        <div class="flex min-w-0 flex-1 flex-col gap-1.5">
          <span class="truncate text-[13px] leading-[18px] font-medium text-foreground" title={props.draft.facts.title}>{quietTitle(props.draft.facts.title)}</span>
          <span class="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <SourceGlyph id="twitch" class="size-3.5 shrink-0" />
            <span class="truncate tabular-nums">
              {[props.draft.channel.twitch_name, props.draft.facts.date, props.draft.facts.part, part().label, span(), lengthOf(part().end_s - part().start_s)].filter(Boolean).join(" · ")}
            </span>
          </span>
        </div>
        <Button variant="ghost" size="icon-square" class="-mt-1 -mr-1 shrink-0 opacity-0 transition-opacity group-hover/vod:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100" aria-label={t("Remove video")} onClick={removeVodPart}>
          <Icon name="trash" class="size-5 text-muted-foreground" />
        </Button>
      </div>
      <div class="mt-auto flex flex-col gap-2">
        <span class="text-xs font-medium text-foreground">{t("Thumbnail")}</span>
        <div role="group" aria-label={t("Thumbnail")} class="grid auto-cols-fr grid-flow-col gap-2">
          <For each={thumbs()}>
            {(option) => {
              const active = () => props.draft.thumb === option.value;
              return (
                <div class="relative min-w-0">
                  <Show
                    when={option.value === "template"}
                    fallback={
                      <button type="button" aria-pressed={active()} class={VOD_THUMB_TILE} classList={tileState(active())} onClick={() => choose(option.value)}>
                        {face(option)}
                      </button>
                    }
                  >
                    <VodTemplatePicker draft={props.draft} class={VOD_THUMB_TILE} classList={tileState(active())}>
                      {face(option)}
                    </VodTemplatePicker>
                  </Show>
                  <Show when={active() && option.value !== "none"}>
                    <button
                      type="button"
                      aria-label={option.value === "template" ? t("Edit thumbnail") : t("Change picture")}
                      title={option.value === "template" ? t("Edit thumbnail") : t("Change picture")}
                      class="absolute top-2 right-2 flex size-6 items-center justify-center rounded-md bg-black/75 text-white hover:bg-black focus-ring"
                      onClick={() => (option.value === "template" ? setParams({ thumbnail: "edit" }) : file.click())}
                    >
                      <PencilIcon class="size-3" stroke-width={2} />
                    </button>
                  </Show>
                </div>
              );
            }}
          </For>
        </div>
        <input
          ref={file}
          type="file"
          accept="image/jpeg,image/png"
          class="hidden"
          onChange={(event) => {
            pick(event.currentTarget.files?.[0]);
            event.currentTarget.value = "";
          }}
        />
        <Show when={picking()}>
          <Suspense>
            <FramePicker
              vod={part().vod}
              start={part().start_s}
              end={part().end_s}
              at={props.draft.frame?.at ?? null}
              onPick={setFrame}
              onAuto={() => setFrame(null)}
              onClose={() => setPicking(false)}
            />
          </Suspense>
        </Show>
      </div>
      <Show when={longVodState() === "eligible"}>
        <div class="flex flex-wrap items-center gap-2 border-t border-(--plane-border-subtle-1) pt-3">
          <span class="min-w-48 flex-1 text-xs leading-4 text-muted-foreground">
            {t("YouTube posts videos over 15 minutes from channels verified with a phone number. It takes a minute on YouTube.")}
          </span>
          <div class="flex gap-2">
            <Button variant="secondary" class="button-type" disabled={checkingLongVod()} onClick={() => void checkLongVod({ asked: true })}>
              {checkingLongVod() ? t("Checking…") : t("Check again")}
            </Button>
            <a href={YOUTUBE_VERIFY_URL} target="_blank" rel="noopener noreferrer" class={cx(buttonVariants({ variant: "default" }), "button-type")}>
              {t("Verify on YouTube")}
            </a>
          </div>
          <Show when={stillUnverified()}>
            <span class="basis-full text-xs leading-4 text-foreground">
              {t("YouTube still says {channel} isn't verified. On YouTube, switch to that channel before you verify. If you just did, YouTube can take a while to update.", { channel: longVodChannel() })}
            </span>
          </Show>
        </div>
      </Show>
    </div>
  );
}

const ThumbStudio = lazy(() => import("@/components/vods/thumb-studio").then((module) => ({ default: module.ThumbStudio })));
const FramePicker = lazy(() => import("@/components/vods/frame-picker").then((module) => ({ default: module.FramePicker })));
const DesignGrid = lazy(() => import("@/components/vods/thumb-studio").then((module) => ({ default: module.DesignGrid })));

/** One video's thumbnail on a page of its own. */
function VodThumbnailPage(props: { draft: VodDraft; onBack(): void }) {
  useVodFace();
  const input = createMemo(() => vodInput(props.draft));
  onCleanup(() => void redrawVod());

  const keepPictures = (pictures: ThumbPicture[]) => {
    const channel = props.draft.channel;
    setPost("vod", "channel", "settings", "pictures", pictures);
    void saveChannel(channel.id, { settings: { ...structuredClone(unwrap(channel.settings)), pictures } }).catch((error) => toast.error(error instanceof Error ? error.message : String(error)));
  };

  return (
    <main class="flex min-w-0 flex-1 flex-col">
      <DashboardPageHeader bare crumbs={[{ label: t("New post"), onClick: props.onBack }, { label: t("Thumbnail") }]} />
      <Show when={props.draft.template}>
        {(design) => (
          <ThumbStudio
            design={design()}
            input={input()}
            suggest={`${props.draft.part.stream.title ?? ""} ${props.draft.part.label}`}
            looking={lookingFor(props.draft.part.vod)}
            pictures={props.draft.channel.settings.pictures ?? []}
            designs={designsOf(props.draft.channel.settings)}
            onChange={setVodTemplate}
            onPictures={keepPictures}
            footer={
              <Button class="h-7 min-w-0 px-2 text-[11px]! pointer-coarse:h-9" onClick={() => props.onBack()}>
                {t("Done")}
              </Button>
            }
          />
        )}
      </Show>
    </main>
  );
}

function SharedMediaNote() {
  const owners = () => post.platforms.filter((id) => post.ownMedia[id]);
  const skipping = () =>
    post.media[0]?.kind === "image" ? sharingMedia().filter((id) => picturesOut(id) < post.media.length) : [];

  return (
    <Show when={owners().length || skipping().length}>
      <div class="flex flex-col gap-0.5 text-xs leading-4 text-muted-foreground">
        <Show when={owners().length}>
          <span>
            {t("{count, plural, one {{names} goes out with its own media.} other {{names} go out with their own media.}}", { count: owners().length, names: listNames(owners()) })}
          </span>
        </Show>
        <For each={skipGroups(skipping())}>
          {(group) => (
            <span>
              {t("{count, plural, one {{names} takes the first {out} and skips the rest.} other {{names} take the first {out} and skip the rest.}}", {
                count: group.ids.length,
                names: listNames(group.ids),
                out: group.out,
              })}
            </span>
          )}
        </For>
      </div>
    </Show>
  );
}

function skipGroups(ids: readonly PlatformId[]): { out: number; ids: PlatformId[] }[] {
  const groups = new Map<number, PlatformId[]>();
  for (const id of ids) groups.set(picturesOut(id), [...(groups.get(picturesOut(id)) ?? []), id]);
  return [...groups].sort(([a], [b]) => a - b).map(([out, list]) => ({ out, ids: list }));
}

function SharedMediaNotice(props: { platform: PlatformId }) {
  const name = () => socialPlatform(props.platform).name;
  const out = () => (post.media[0]?.kind === "image" ? Math.min(post.media.length, picturesOut(props.platform)) : post.media.length);
  const skipped = () => post.media.length - out();
  const detail = () => {
    if (!post.media.length) {
      return post.project
        ? t("The linked project's video goes out here too.")
        : t("Add media under All platforms, or give {platform} files of its own.", { platform: name() });
    }
    if (skipped()) {
      return t("It takes the first {out} of the {total} pictures and skips the other {skipped, plural, =1 {one} other {#}}.", {
        out: out(),
        total: post.media.length,
        skipped: skipped(),
      });
    }
    return t("Everything under All platforms goes to {platform} as well.", { platform: name() });
  };

  return (
    <div class="flex flex-col gap-3">
      <Show when={post.media.length > 1}>
        <div class="flex flex-wrap gap-1.5">
          <For each={post.media}>
            {(item, index) => (
              <div
                class="relative h-16 overflow-hidden rounded-md bg-black"
                style={{ "aspect-ratio": `${item.width || 9} / ${item.height || 16}` }}
                classList={{ "opacity-35 grayscale": index() >= out() }}
                title={index() >= out() ? t("Skipped on {platform}", { platform: name() }) : undefined}
              >
                <img src={item.poster} alt="" class="size-full object-cover" draggable={false} />
                <Show when={index() >= out()}>
                  <span class="absolute inset-x-0 bottom-0 bg-black/70 py-px text-center text-xs font-medium text-white">{t("Skipped")}</span>
                </Show>
              </div>
            )}
          </For>
        </div>
      </Show>
      <div class="flex items-center gap-3">
        <Show when={post.media.length === 1 && post.media[0]}>
          {(item) => (
            <img
              src={item().poster}
              alt=""
              class="h-12 shrink-0 rounded-md bg-black object-cover"
              style={{ "aspect-ratio": `${item().width || 9} / ${item().height || 16}` }}
              draggable={false}
            />
          )}
        </Show>
        <div class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="text-xs text-foreground">{t("{platform} posts the shared media", { platform: name() })}</span>
          <span class="text-xs leading-4 text-muted-foreground">{detail()}</span>
        </div>
        <Button variant="secondary" class="shrink-0" onClick={() => giveOwnMedia(props.platform)}>
          {t("Use different media")}
        </Button>
      </div>
    </div>
  );
}

function MediaEditor(props: { slot: MediaSlot }) {
  const slot = props.slot;
  const items = () => slot.items();
  const navigate = useNavigate();
  const returnHere = useReturnHere();
  const [, setParams] = useSearchParams();
  const [dragging, setDragging] = createSignal(false);
  const [reading, setReading] = createSignal(false);
  const [opening, setOpening] = createSignal(false);

  const offerKind = (kind: PostKind, files: File[]) =>
    toast(t(KIND_MEDIA[post.kind]), {
      action: {
        label: kind === "video" ? t("Make it a video post") : t("Make it an image post"),
        onClick: () => {
          setKind(kind);
          void addFiles(files);
        },
      },
    });

  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    let videos = files.filter((file) => mediaKind(file) === "video");
    let images = files.filter((file) => mediaKind(file) === "image");
    if (!videos.length && !images.length) {
      toast(t("Only videos and pictures can be posted"));
      return;
    }
    if (post.kind === "image") {
      if (!images.length) {
        offerKind("video", videos);
        return;
      }
      videos = [];
    } else if (post.kind === "video") {
      if (!videos.length) {
        offerKind("image", images);
        return;
      }
      images = [];
    } else if (post.kind === "story") {
      if (files.length > 1) toast(t(KIND_MEDIA.story));
      const first = files.find((file) => mediaKind(file));
      videos = videos.filter((file) => file === first);
      images = images.filter((file) => file === first);
    }
    if (videos.length > 1) {
      toast(t("A post takes one video"), {
        description: t("Bulk tools posts many at once."),
        action: { label: t("Open Bulk tools"), onClick: () => setParams({ dashboard: "bulk-tools" }) },
      });
    }

    setReading(true);
    try {
      if (videos.length) {
        const read = await readMedia(videos[0]!);
        const replaced = items();
        batch(() => {
          slot.setItems([read]);
          slot.setCover(null);
          if (!slot.platform) nameAfterMedia(replaced[0], read);
        });
        releaseUnused(replaced);
        void keepInLibrary([read]);
        return;
      }

      const turnedAway = images.map(imageFileProblem).filter((problem) => problem !== null);
      if (turnedAway.length) {
        toast.error(t("{count, plural, =1 {Can't post that picture} other {Can't post # of those pictures}}", { count: turnedAway.length }), {
          description: turnedAway.length === 1 ? t(turnedAway[0]!) : t("Pictures need to be JPG or PNG, up to 8 MB each."),
        });
      }
      const postable = images.filter((file) => !imageFileProblem(file));
      if (!postable.length) return;
      const before = items();
      const keep = before[0]?.kind === "image" && post.kind !== "story" ? before : [];
      const room = maxFor(slot) - keep.length;
      if (postable.length > room && post.kind !== "story") {
        toast(
          slot.platform
            ? t("{count, plural, one {{platform} takes up to # picture} other {{platform} takes up to # pictures}}", {
                count: maxFor(slot),
                platform: socialPlatform(slot.platform).name,
              })
            : t("{count, plural, one {A post takes up to # picture} other {A post takes up to # pictures}}", { count: MAX_IMAGES }),
        );
      }
      const read: PostMedia[] = [];
      for (const file of postable.slice(0, Math.max(0, room))) {
        try {
          read.push(await readMedia(file));
        } catch (error) {
          toast.error(t("Could not read a picture"), { description: (error as Error).message });
        }
      }
      batch(() => {
        slot.setItems([...keep, ...read]);
        slot.setCover(null);
        if (!slot.platform) nameAfterMedia(before[0], items()[0]);
      });
      if (keep !== before) releaseUnused(before);
      void keepInLibrary(read);
    } catch (error) {
      toast.error(t("Could not read the video"), { description: (error as Error).message });
    } finally {
      setReading(false);
    }
  };

  const accept = () => (post.kind === "image" ? POSTABLE_IMAGES : post.kind === "video" ? POSTABLE_VIDEOS : POSTABLE_FILES);
  const pick = async () => void addFiles(await pickFiles({ accept: accept() }));
  const pickDrive = async () => void addFiles(await pickFromDrive({ accept: accept(), multiple: post.kind !== "video", tooLarge: postableTooLarge }));

  const remove = (id: string) => {
    const before = items();
    const gone = before.filter((entry) => entry.id === id);
    batch(() => {
      slot.setItems(before.filter((entry) => entry.id !== id));
      if (!items().some((entry) => entry.kind === "video")) slot.setCover(null);
      if (!slot.platform) nameAfterMedia(before[0], items()[0]);
    });
    releaseUnused(gone);
  };

  const pickExport = async () => void addFiles(await pickFiles({ accept: POSTABLE_VIDEOS }));

  const openProject = (key: string) => navigate(projectRoute(key), { state: returnHere() });

  const openInEditor = async () => {
    if (post.project) {
      openProject(post.project.key);
      return;
    }
    const video = post.media[0];
    if (!video || video.kind !== "video" || opening()) return;
    setOpening(true);
    try {
      const project = await createPostProject([video.file], { layoutId: "fullscreen", captions: null });
      if (!project) return;
      await attachProject(project);
      track("post_opened_in_editor");
      openProject(projectKey(project));
    } catch (error) {
      toast.error(t("Could not open it in the editor"), { description: (error as Error).message });
    } finally {
      setOpening(false);
    }
  };

  const handlers = createDropHandlers((files) => void addFiles(files), setDragging, droppedFiles);
  const libraryKinds = () => (post.kind === "image" ? (["image"] as const) : post.kind === "video" ? (["video"] as const) : (["video", "image"] as const));
  const video = () => (items()[0]?.kind === "video" ? items()[0] : undefined);
  const youtube = () => (slot.platform ? slot.platform === "youtube" : sharingMedia().includes("youtube"));
  const tall = (item: PostMedia) => item.height > item.width;

  return (
    <>
      <Switch>
        <Match when={!items().length && (slot.platform || !post.project)}>
          <DropZone
            title={reading() ? t("Reading…") : t(DROP_TITLES[post.kind])}
            hint={slot.platform ? ownDropHint(slot.platform) : post.kind === "text" ? undefined : t(DROP_HINTS[post.kind], { count: MEDIA_LIMITS.maxImages })}
            dragging={dragging()}
            onPick={() => void pick()}
            handlers={handlers}
            sources={
              <>
                <MediaPicker class={dropZoneSource} kinds={libraryKinds()} max={post.kind === "image" ? maxFor(slot) : 1} onPick={(files) => void addFiles(files)}>
                  <PlaneIcon name="library" class="size-3.5 text-muted-foreground" />
                  {t("Library")}
                </MediaPicker>
                <Show when={driveAvailable()}>
                  <button type="button" class={dropZoneSource} onClick={() => void pickDrive()}>
                    <GoogleDriveLogo class="size-3.5" />
                    Google Drive
                  </button>
                </Show>
                <Show when={post.kind !== "image" && !slot.platform}>
                  <ProjectPicker class={cx(dropZoneSource, "max-md:hidden")} onPick={(project) => void attachProject(project)}>
                    <PlaneIcon name="folder" class="size-3.5 text-muted-foreground" />
                    {t("Project")}
                  </ProjectPicker>
                </Show>
              </>
            }
          />
        </Match>
        <Match when={!items().length && !slot.platform && post.project}>
          {(project) => (
            <div
              class="flex flex-col gap-3 rounded-md"
              classList={{ "outline-2 outline-offset-4 outline-primary": dragging() }}
              {...handlers}
            >
              <div class="flex gap-4">
                <CoverImage src={project().cover} class="h-24 w-36 rounded-lg" />
                <div class="flex min-w-0 flex-1 flex-col gap-1 py-0.5">
                  <span class="flex items-center gap-1 text-xs text-muted-foreground">
                    <Icon name="link" class="-ml-1 size-4" />
                    {t("Linked project")}
                  </span>
                  <span class="truncate text-sm text-foreground">{project().name}</span>
                  <span class="text-xs text-muted-foreground">{formatEditedAt(project().modifiedAt)}</span>
                  <div class="mt-auto flex flex-wrap items-center gap-1.5 pt-2">
                    <Button variant="secondary" class="gap-1 pl-1" onClick={() => openProject(project().key)}>
                      <Icon name="edit-video" class="size-5" />
                      {t("Open project")}
                    </Button>
                    <ProjectPicker class={cx(buttonVariants({ variant: "secondary" }), "button-type")} onPick={(next) => void attachProject(next)}>
                      {t("Change")}
                    </ProjectPicker>
                    <span class="flex-1" />
                    <Button variant="ghost" size="icon-square" aria-label={t("Unlink project")} onClick={() => setPost("project", null)}>
                      <Icon name="close-remove" class="size-5 text-muted-foreground" />
                    </Button>
                  </div>
                </div>
              </div>
              <ProjectExportStatus
                projectKey={project().key}
                reading={reading()}
                onPick={() => void pickExport()}
              />
            </div>
          )}
        </Match>
        <Match when={video()}>
          {(item) => (
            <div
              class="flex flex-col gap-3 rounded-md"
              classList={{ "outline-2 outline-offset-4 outline-primary": dragging() }}
              {...handlers}
            >
              <div class="@container">
                <div class="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
                <div
                  class="relative overflow-hidden rounded-lg bg-black @min-[18rem]:row-span-2"
                  classList={{ "w-24": tall(item()), "w-28": !tall(item()) }}
                  style={{ "aspect-ratio": `${item().width || 9} / ${item().height || 16}` }}
                >
                  <img src={slot.cover()?.src ?? item().poster} alt="" class="size-full object-cover" draggable={false} />
                  <span class="absolute bottom-1 right-1 rounded-md bg-black/75 px-1 text-xs font-medium text-white tabular-nums">
                    {formatDuration(item().duration)}
                  </span>
                </div>
                <div class="flex min-w-0 flex-1 flex-col gap-3 py-0.5">
                  <div class="flex items-start gap-2">
                    <div class="flex min-w-0 flex-1 flex-col gap-1">
                      <span class="truncate text-sm text-foreground">{item().file.name}</span>
                      <span class="text-xs leading-4 text-muted-foreground">
                        {tall(item()) ? t("Vertical") : item().height === item().width ? t("Square") : t("Horizontal")} · {item().width}×{item().height} ·{" "}
                        {formatBytes(item().file.size)}
                        {youtube()
                          ? ` · ${youtubeFormat(summarizeMedia(items())) === "short" ? t("YouTube files it as a Short") : t("YouTube files it as a video")}`
                          : ""}
                      </span>
                    </div>
                    <div class="-mr-1 -mt-1 flex shrink-0 items-center">
                      <Button variant="ghost" size="icon-square" aria-label={t("Remove video")} onClick={() => remove(item().id)}>
                        <Icon name="trash" class="size-5 text-muted-foreground" />
                      </Button>
                    </div>
                  </div>
                  <MediaProblems slot={slot} />
                  <div class="flex flex-wrap items-center gap-1.5">
                    <Show when={slot.platform || !post.project}>
                      <Button variant="secondary" class="gap-1 pl-1.5 text-[12px]!" onClick={() => setEditingVideo({ slot, item: item() })}>
                        <Icon name="scissors" class="size-4" />
                        {t("Quick edit")}
                      </Button>
                    </Show>
                    <Show when={!slot.platform}>
                      <Button variant="secondary" class="gap-1 pl-1.5 text-[12px]!" disabled={opening()} onClick={() => void openInEditor()}>
                        <Show when={opening()} fallback={<Icon name="edit-video" class="size-4" />}>
                          <Icon name="spinner-loader" class="size-4 animate-spin" />
                        </Show>
                        {post.project ? t("Open project") : t("Edit in plan.video")}
                      </Button>
                    </Show>
                  </div>
                </div>
                  <Show when={post.kind !== "story" && takesCover(slot.platform)}>
                    <div class="col-span-2 min-w-0 @min-[18rem]:col-span-1 @min-[18rem]:col-start-2">
                      <CoverPicker slot={slot} media={item()} />
                    </div>
                  </Show>
                </div>
              </div>
              <Show when={!slot.platform}>
                <LinkedProjectRow />
              </Show>
            </div>
          )}
        </Match>
        <Match when={items()[0]?.kind === "image"}>
          <div
            class="flex flex-col gap-3 rounded-md"
            classList={{ "outline-2 outline-offset-4 outline-primary": dragging() }}
            {...handlers}
          >
            <ImageGrid slot={slot} onAdd={() => void pick()} onRemove={remove} onEdit={(item) => setEditingPicture({ slot, item })} />
            <CropNote slot={slot} />
            <MediaProblems slot={slot} />
            <Show when={!slot.platform}>
              <LinkedProjectRow />
            </Show>
          </div>
        </Match>
      </Switch>

    </>
  );
}

function ownDropHint(id: PlatformId): string {
  const name = socialPlatform(id).name;
  if (post.kind === "image") {
    const out = picturesOut(id);
    return t("{count, plural, one {Only {platform} gets these. Up to # JPG or PNG picture.} other {Only {platform} gets these. Up to # JPG or PNG pictures.}}", {
      count: out,
      platform: name,
    });
  }
  if (post.kind === "video") {
    return t("Only {platform} gets this. An MP4 or MOV up to {duration}.", { platform: name, duration: formatDuration(socialPlatform(id).maxVideoSeconds) });
  }
  return t("Only {platform} gets this. One JPG or PNG, or an MP4 or MOV up to a minute.", { platform: name });
}

function ProjectExportStatus(props: { projectKey: string; reading: boolean; onPick(): void }) {
  const state = () => {
    const run = projectExport();
    return run?.key === props.projectKey ? run : null;
  };
  const failed = () => (state()?.error ? state() : null);

  return (
    <div class="flex items-center gap-3 border-t border-(--plane-border-subtle-1) pt-3">
      <Show
        when={failed()}
        fallback={<Icon name="spinner-loader" class="size-6 shrink-0 animate-spin text-muted-foreground" />}
      >
        <Icon name="alert-warning" class="size-6 shrink-0 text-destructive" />
      </Show>
      <div class="flex min-w-0 flex-1 flex-col gap-1">
        <Show
          when={failed()}
          fallback={
            <>
              <span class="flex items-baseline gap-2 text-xs text-foreground">
                {props.reading ? t("Reading…") : t("Exporting the video")}
                <span class="ml-auto text-xs text-muted-foreground tabular-nums">{state()?.progress ?? 0}%</span>
              </span>
              <span class="h-1 overflow-hidden rounded-full bg-(--plane-fill-subtle)" role="progressbar" aria-valuenow={state()?.progress ?? 0} aria-valuemin={0} aria-valuemax={100} aria-label={t("Export progress")}>
                <span class="block h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${state()?.progress ?? 0}%` }} />
              </span>
              <span class="text-xs leading-4 text-muted-foreground">{t("It's added to the post when it's done. Posting or scheduling waits for it.")}</span>
            </>
          }
        >
          {(run) => (
            <>
              <span class="text-xs text-foreground">{t("Couldn't export the video")}</span>
              <span class="line-clamp-2 text-xs leading-4 text-muted-foreground">{t(run().error ?? "")}</span>
            </>
          )}
        </Show>
      </div>
      <div class="flex shrink-0 items-center gap-1.5">
        <Show when={failed()}>
          <button type="button" class={dropZoneAction} onClick={() => exportLinkedProject(props.projectKey)}>
            <span class="cap-centered">{t("Retry")}</span>
          </button>
        </Show>
        <button
          type="button"
          class={dropZoneAction}
          title={t("Use a video file instead of the project's export")}
          onClick={props.onPick}
        >
          <span class="cap-centered">{failed() ? t("Choose video") : t("Use a file")}</span>
        </button>
      </div>
    </div>
  );
}

function CropNote(props: { slot: MediaSlot }) {
  const by = () => croppedBy(props.slot);
  return (
    <Show when={by().length}>
      <p class="text-xs leading-4 text-muted-foreground">
        {t("{count, plural, one {{names} cuts the first picture from the middle.} other {{names} cut the first picture from the middle.}}", {
          count: by().length,
          names: listNames(by()),
        })}{" "}
        <button
          type="button"
          class="rounded-sm text-foreground underline-offset-2 hover:underline focus-ring"
          onClick={() => setEditingPicture({ slot: props.slot, item: props.slot.items()[0]! })}
        >
          {t("Crop it")}
        </button>
      </p>
    </Show>
  );
}

function MediaProblems(props: { slot: MediaSlot }) {
  const problems = createMemo(() => mediaProblems(props.slot.items()));
  const video = () => props.slot.items()[0]?.kind === "video";
  const fixable = () => video() && (props.slot.platform || !post.project);

  return (
    <Show when={problems().length}>
      <div class="flex flex-col gap-1 text-xs">
        <For each={problems()}>
          {(problem, index) => (
            <span class="flex items-start gap-2 text-foreground">
              <span class="mt-1.5 size-1.5 shrink-0 rounded-full bg-destructive/80" />
              <span class="min-w-0 flex-1">
                {t(problem)}
                <Show when={fixable() && index() === problems().length - 1}>
                  {" "}
                  <button
                    type="button"
                    class="rounded-sm text-muted-foreground underline underline-offset-2 hover:text-foreground focus-ring"
                    onClick={() => setEditingVideo({ slot: props.slot, item: props.slot.items()[0]! })}
                  >
                    {t("Fix it")}
                  </button>
                </Show>
              </span>
            </span>
          )}
        </For>
        <Show when={video() && !fixable()}>
          <span class="pl-3.5 leading-4 text-muted-foreground">{t("Edit it in plan.video to trim or reframe it, then export again.")}</span>
        </Show>
      </div>
    </Show>
  );
}

function LinkedProjectRow() {
  return (
    <Show when={post.project}>
      {(project) => (
        <div class="flex items-center gap-2.5 border-t border-(--plane-border-subtle-1) pt-3">
          <CoverImage src={project().cover} class="h-8 w-12 rounded-md" />
          <div class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="truncate text-xs text-foreground">{project().name}</span>
            <span class="truncate text-xs text-muted-foreground">{t("Linked project · {edited}", { edited: formatEditedAt(project().modifiedAt) })}</span>
          </div>
          <ProjectPicker
            class={cx(buttonVariants({ variant: "ghost" }), "button-type text-muted-foreground")}
            placement="bottom-end"
            onPick={(next) => void attachProject(next)}
          >
            {t("Change")}
          </ProjectPicker>
          <Button variant="ghost" size="icon-square" aria-label={t("Unlink project")} onClick={() => setPost("project", null)}>
            <Icon name="close-remove" class="size-5 text-muted-foreground" />
          </Button>
        </div>
      )}
    </Show>
  );
}

const takesCover = (platform: PlatformId | undefined) =>
  platform
    ? !!socialPlatform(platform).customCover
    : !sharingMedia().length || sharingMedia().some((id) => socialPlatform(id).customCover);

/** "0:14.1": a cover can sit between whole seconds. */
const coverClock = (time: number) => `${formatDuration(Math.floor(time))}.${Math.floor((time % 1) * 10)}`;

function CoverPicker(props: { slot: MediaSlot; media: PostMedia }) {
  const cover = () => props.slot.cover();
  const [frames, setFrames] = createSignal<{ time: number; src: string }[]>([]);
  const [failed, setFailed] = createSignal(false);
  // The window over the strip has the video's own shape, kept between 9:16 and 16:9.
  const windowWidth = () =>
    Math.round(COVER_STRIP_HEIGHT * Math.min(16 / 9, Math.max(9 / 16, (props.media.width || 9) / (props.media.height || 16))));
  // As many frames as fit uncropped, so a vertical video doesn't show the same slice of every frame.
  const [count, setCount] = createSignal(0);
  let strip: HTMLDivElement | undefined;
  onMount(() => setCount(Math.min(24, Math.max(4, Math.round((strip?.clientWidth ?? 0) / windowWidth())))));

  createEffect(
    on(
      () => [props.media.id, count()] as const,
      ([, wanted]) => {
        if (!wanted) return;
        let current = true;
        setFrames([]);
        setFailed(false);
        void videoFrames(props.media, wanted)
          .then((next) => current && setFrames(next))
          .catch(() => current && setFailed(true));
        onCleanup(() => {
          current = false;
        });
      },
    ),
  );

  const ownCover = () =>
    props.slot.platform ? [] : sharingMedia().filter((id) => !socialPlatform(id).customCover && socialPlatform(id).maxVideoSeconds > 0);

  // Dragging asks for far more stills than the video can seek to, so one is
  // read at a time and only the latest time asked for waits its turn.
  let reading = false;
  let wanted: number | null = null;
  const sharpen = async (time: number) => {
    wanted = time;
    if (reading) return;
    reading = true;
    try {
      while (wanted !== null) {
        const next = wanted;
        wanted = null;
        try {
          const src = await videoStill(props.media, next);
          if (cover()?.time === next) props.slot.setCover({ time: next, src });
        } catch {
          // The last still stays.
        }
      }
    } finally {
      reading = false;
    }
  };

  const pickable = () => !failed() && frames().length > 0 && props.media.duration > 0;

  const scrub = (time: number) => {
    const nearest = frames().reduce<Cover | undefined>(
      (best, frame) => (!best || Math.abs(frame.time - time) < Math.abs(best.time - time) ? frame : best),
      undefined,
    );
    props.slot.setCover({ time, src: cover()?.src ?? nearest?.src ?? props.media.poster });
    void sharpen(time);
  };

  return (
    <div class="flex flex-col gap-1.5">
      <div class="flex h-5 items-center justify-between text-xs text-muted-foreground">
        <span>{t("Cover")}</span>
        <Show when={cover()}>
          {(chosen) => (
            <span class="flex items-center gap-1 tabular-nums">
              {t("From {time}", { time: coverClock(chosen().time) })}
              <button
                type="button"
                aria-label={t("Reset")}
                title={t("Reset")}
                class="grid size-5 place-items-center rounded-sm hover:text-foreground focus-ring"
                onClick={() => props.slot.setCover(null)}
              >
                <Icon name="close-remove" class="size-3.5" />
              </button>
            </span>
          )}
        </Show>
      </div>
      <Show
        when={!failed()}
        fallback={<span class="text-xs leading-4 text-muted-foreground">{t("Couldn't read frames from this video.")}</span>}
      >
        <div ref={strip} class="relative" style={{ height: `${COVER_STRIP_HEIGHT}px` }}>
          <div
            class="absolute inset-0 grid overflow-hidden rounded-md bg-black"
            style={{ "grid-template-columns": `repeat(${Math.max(1, frames().length)}, minmax(0, 1fr))` }}
          >
            <Show when={frames().length} fallback={<span class="col-span-full animate-pulse bg-accent" />}>
              <For each={frames()}>{(frame) => <img src={frame.src} alt="" class="size-full object-cover opacity-50" draggable={false} />}</For>
            </Show>
          </div>
          <Show when={pickable()}>
            <SliderPrimitive
              minValue={0}
              maxValue={props.media.duration}
              step={1 / 30}
              value={[cover()?.time ?? 0]}
              getValueLabel={({ values }) => coverClock(values[0] ?? 0)}
              onChange={([time]) => time !== undefined && scrub(time)}
              class="absolute inset-0 touch-none select-none"
              style={{ "padding-inline": `${windowWidth() / 2}px` }}
            >
              <SliderPrimitive.Label class="sr-only">{t("Cover time")}</SliderPrimitive.Label>
              <SliderPrimitive.Track class="relative h-full cursor-pointer">
                <SliderPrimitive.Thumb
                  class="top-0 block h-full cursor-grab rounded-md border-2 bg-black bg-cover bg-center shadow-md outline-none focus-ring active:cursor-grabbing"
                  classList={{ "border-white": !!cover(), "border-white/40": !cover() }}
                  style={{ width: `${windowWidth()}px`, "background-image": `url("${cover()?.src ?? frames()[0]?.src ?? props.media.poster}")` }}
                >
                  <SliderPrimitive.Input />
                </SliderPrimitive.Thumb>
              </SliderPrimitive.Track>
            </SliderPrimitive>
          </Show>
        </div>
      </Show>
      <Show when={ownCover().length}>
        <p class="text-xs leading-4 text-muted-foreground">
          {t("{count, plural, one {{names} picks its own cover.} other {{names} pick their own cover.}}", { count: ownCover().length, names: listNames(ownCover()) })}
        </p>
      </Show>
    </div>
  );
}

function ImageGrid(props: {
  slot: MediaSlot;
  onAdd(): void;
  onRemove(id: string): void;
  onEdit(item: PostMedia): void;
}) {
  const [moving, setMoving] = createSignal<number | null>(null);

  const moveTo = (from: number, to: number) => {
    if (from === to) return;
    const list = [...props.slot.items()];
    const [item] = list.splice(from, 1);
    if (item) list.splice(to, 0, item);
    props.slot.setItems(list);
  };

  return (
    <div class="grid grid-cols-5 gap-2">
      <For each={props.slot.items()}>
        {(item, index) => (
          <div
            draggable={true}
            onDragStart={(event) => {
              setMoving(index());
              event.dataTransfer?.setData("text/plain", item.id);
            }}
            onDragOver={(event) => {
              const from = moving();
              if (from === null) return;
              event.preventDefault();
              event.stopPropagation();
              moveTo(from, index());
              setMoving(index());
            }}
            onDrop={(event) => {
              if (moving() === null) return;
              event.preventDefault();
              setMoving(null);
            }}
            onDragEnd={() => setMoving(null)}
            onClick={() => props.onEdit(item)}
            class="group relative aspect-square cursor-grab overflow-hidden rounded-md bg-black active:cursor-grabbing"
            classList={{ "opacity-40": moving() === index() }}
          >
            <img src={item.url} alt="" class="size-full object-cover" draggable={false} />
            <span class="absolute left-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-black/70 px-1 text-xs font-medium text-white tabular-nums">
              {index() + 1}
            </span>
            <button
              type="button"
              aria-label={t("Remove picture")}
              class="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-black/70 text-white opacity-0 press hover:bg-black group-hover:opacity-100 focus-visible:opacity-100 focus-ring"
              onClick={(event) => {
                event.stopPropagation();
                props.onRemove(item.id);
              }}
            >
              <Icon name="close-remove-small" class="size-4" />
            </button>
            <EditPictureButton class="absolute bottom-1 right-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100" onClick={() => props.onEdit(item)} />
          </div>
        )}
      </For>
      <Show when={props.slot.items().length < maxFor(props.slot)}>
        <button
          type="button"
          aria-label={t("Add pictures")}
          class="grid aspect-square place-items-center rounded-md border border-dashed border-(--border-input) text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-ring"
          onClick={() => props.onAdd()}
        >
          <Icon name="plus-add" class="size-6" />
        </button>
      </Show>
    </div>
  );
}

function EditPictureButton(props: { class: string; onClick(): void }) {
  return (
    <button
      type="button"
      aria-label={t("Edit picture")}
      title={t("Edit picture")}
      class={cx(
        "grid size-5 place-items-center rounded-full bg-black/70 text-white press hover:bg-black focus-ring",
        props.class,
      )}
      onClick={(event) => {
        event.stopPropagation();
        props.onClick();
      }}
    >
      <Icon name="crop" class="size-4" />
    </button>
  );
}

function TemplatesMenu(props: { canSave: boolean }) {
  const auth = useAuth();
  const [, setParams] = useSearchParams();
  const askToUpgrade = useAskToUpgrade();
  const [saving, setSaving] = createSignal(false);
  createEffect(() => loadTemplates(auth.ownerId()));
  const shown = () => sortTemplates(postTemplates()).slice(0, 8);

  return (
    <>
      <DropdownMenu placement="bottom-end">
        <DropdownMenuTrigger as={PlaneButton} variant="ghost" size="lg" class="gap-1 pr-1.5">
          {t("Templates")}
          <PlaneIcon name="chevron-down" class="size-3.5 text-(--plane-text-placeholder)" />
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent class="w-64">
            <Show when={shown().length}>
              <DropdownMenuGroup>
                <DropdownMenuGroupLabel>{t("Start from")}</DropdownMenuGroupLabel>
                <For each={shown()}>
                  {(template) => (
                    <DropdownMenuItem tone="neutral" onSelect={() => applyTemplate(template)}>
                      <span class="min-w-0 flex-1 truncate">{template.name}</span>
                      <PlatformLogos ids={template.platforms} max={3} logoClass="size-3.5" />
                    </DropdownMenuItem>
                  )}
                </For>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
            </Show>
            <DropdownMenuItem tone="neutral" disabled={!props.canSave} onSelect={() => (paidToolsLocked() ? askToUpgrade(t("New templates come with a paid plan.")) : setSaving(true))}>
              {t("Save as template…")}
            </DropdownMenuItem>
            <DropdownMenuItem tone="neutral" onSelect={() => setParams({ dashboard: "templates", date: undefined, view: undefined })}>
              {postTemplates().length ? t("Manage templates") : t("About templates")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenu>
      <Show when={saving()}>
        <SaveTemplateDialog onClose={() => setSaving(false)} />
      </Show>
    </>
  );
}

function SaveTemplateDialog(props: { onClose(): void }) {
  const [name, setName] = createSignal("");
  const [keepTime, setKeepTime] = createSignal(true);
  const [error, setError] = createSignal<string | null>(null);
  let input: HTMLInputElement | undefined;
  const repeats = () => (post.repeat ? cadencePhrase(post.repeat, post.day) : null);

  const kept = () => {
    const parts: string[] = [];
    if (post.platforms.length) parts.push(listNames(post.platforms));
    if (post.caption.trim()) parts.push(t("the caption"));
    const own = Object.keys(post.overrides).length;
    if (own) parts.push(t("{count, plural, one {# caption of its own} other {# captions of their own}}", { count: own }));
    if (platformsWithSettings(post.kind, post.platforms).length) parts.push(t("platform settings"));
    if (post.when === "queue") parts.push(t("auto-schedule"));
    return parts;
  };

  const save = () => {
    const made = createTemplate(templateDraft(name(), keepTime()));
    if ("error" in made) return setError(made.error);
    track("post_template_saved", { platforms: post.platforms.length });
    toast.success(t("Saved as a template"), { description: post.media.length || post.project ? t("The media is left out, so the next post brings its own.") : undefined });
    props.onClose();
  };

  return (
    <Dialog open preventScroll={false} onOpenChange={(open) => !open && props.onClose()}>
      <DialogPortal>
        <DialogContent
          showCloseButton={false}
          class="flex w-[440px] max-w-11/12 flex-col gap-0 overflow-hidden rounded-xl border-border p-0"
          onKeyDown={(event: KeyboardEvent) => {
            event.stopPropagation();
            if (event.key === "Enter" && !event.isComposing) {
              event.preventDefault();
              save();
            }
          }}
          onOpenAutoFocus={(event: Event) => {
            event.preventDefault();
            input?.focus();
          }}
        >
          <div class="flex h-11 items-center gap-2 border-b border-border pl-4 pr-1.5">
            <p class="min-w-0 flex-1 truncate text-xs text-foreground">{t("Save as template")}</p>
            <Button size="icon-square" variant="ghost" aria-label={t("Close")} onClick={() => props.onClose()}>
              <Icon name="close-remove" class="text-foreground" />
            </Button>
          </div>
          <div class="flex flex-col gap-4 px-4 py-4">
            <label class="flex flex-col gap-1">
              <span class="text-xs text-muted-foreground">{t("Name")}</span>
              <input
                ref={input}
                class={fieldControl}
                placeholder={t("Weekly clip")}
                value={name()}
                onInput={(event) => {
                  setName(event.currentTarget.value);
                  setError(null);
                }}
              />
            </label>
            <Show when={post.when === "schedule"}>
              <Toggle checked={keepTime()} onChange={setKeepTime} class="flex items-center gap-4">
                <SwitchLabel class="min-w-0 flex-1 cursor-pointer text-xs font-normal">
                  <span class="block text-foreground">{t("Keep the time")}</span>
                  <span class="mt-0.5 block text-xs text-muted-foreground">
                    {repeats()
                      ? t("Posts from it go out at {time}, {repeats}.", { time: post.time, repeats: repeats() })
                      : t("Posts from it go out at {time}.", { time: post.time })}
                  </span>
                </SwitchLabel>
                <SwitchInput aria-label={t("Keep the time")} />
                <SwitchControl variant="compact">
                  <SwitchThumb variant="compact" />
                </SwitchControl>
              </Toggle>
            </Show>
            <p class="text-xs leading-4 text-muted-foreground">
              {kept().length
                ? t("Keeps {items}. The media and the day stay with this post.", { items: listItems(kept()) })
                : t("The media and the day stay with this post.")}
            </p>
            <Show when={error()}>
              <p class="text-xs text-destructive">{t(error() ?? "")}</p>
            </Show>
          </div>
          <div class="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
            <Button variant="secondary" onClick={() => props.onClose()}>
              {t("Cancel")}
            </Button>
            <Button class="px-3" disabled={!name().trim()} onClick={save}>
              {t("Save template")}
            </Button>
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

const ITEM_LIST = localized((locale) => new Intl.ListFormat(locale, { type: "conjunction" }), "en-GB");

function listItems(parts: readonly string[]): string {
  return ITEM_LIST().format(parts);
}

function TitleSection() {
  const titled = () =>
    post.platforms.filter((id) => socialPlatform(id).title && (post.kind === "text" || socialPlatform(id).kinds.includes(post.kind)));
  return (
    <Show when={titled().length}>
      <section class={cx(formPanel, "flex gap-3 px-3 focus-within:border-(--plane-border-strong)")}>
        <h2 class="flex h-10 shrink-0 items-center text-sm font-semibold text-foreground">{t("Title")}</h2>
        <div class="flex min-w-0 flex-1 flex-col">
        <For each={titled()}>
          {(id) => {
            const value = () => platformTitle(post.settings, id);
            return (
              <div class="flex h-10 items-center gap-2.5">
                <PlatformLogo id={id} class="size-4 shrink-0" />
                <input
                  class="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
                  aria-label={titled().length > 1 ? `${t("Title")} · ${socialPlatform(id).name}` : t("Title")}
                  placeholder={id === "youtube" ? t("What's the video called?") : t("Give the pin a title")}
                  value={value()}
                  onInput={(event) => setPost("settings", id as "youtube" | "pinterest", "title", event.currentTarget.value)}
                  onKeyDown={(event) => event.stopPropagation()}
                />
                <Show when={value()}>
                  <CharCount count={captionLength(value())} limit={socialPlatform(id).title!.limit} />
                </Show>
              </div>
            );
          }}
        </For>
        </div>
      </section>
    </Show>
  );
}

/** The box grows with the words. `short` starts it lower, beside the media. */
function CaptionSection(props: { short: boolean }) {
  const auth = useAuth();

  createEffect(() => loadVault(auth.ownerId()));

  onMount(() => {
    const waiting = takeVaultInsert();
    if (waiting) setPost("caption", insertVaultText(post.caption, waiting));
  });
  const active = () => {
    const current = editing();
    return current !== "all" && post.platforms.includes(current) ? current : "all";
  };

  const value = () => {
    const id = active();
    return id === "all" ? post.caption : captionFor(id);
  };

  const write = (text: string) => {
    const id = active();
    if (id === "all") setPost("caption", text);
    else setPost("overrides", id, text);
  };

  const takeVideoWords = () => write([linkedProjectWords(), value().trim()].filter(Boolean).join("\n\n"));

  const resetOverride = (id: PlatformId) =>
    setPost(
      "overrides",
      produce((overrides) => {
        delete overrides[id];
      }),
    );

  const limit = () => {
    const id = active();
    if (id !== "all") return { id, limit: socialPlatform(id).captionLimit, name: socialPlatform(id).name };
    const sharing = post.platforms.filter((platform) => post.overrides[platform] === undefined);
    const tightest = sharing.map(socialPlatform).sort((a, b) => a.captionLimit - b.captionLimit)[0];
    return tightest ? { id: tightest.id, limit: tightest.captionLimit, name: tightest.name } : null;
  };

  const signed = () => appendSignature(value(), signatureText());
  const tags = () => hashtagCount(signed());
  const isDescription = () => active() === "youtube" || (active() === "all" && post.platforms.length === 1 && post.platforms[0] === "youtube");
  const alsoDescription = () =>
    active() === "all" && post.platforms.length > 1 && post.platforms.includes("youtube") && post.overrides.youtube === undefined;

  const saveToVault = () => {
    const made = createVaultItem({ kind: "caption", title: "", body: value() });
    if ("error" in made) toast.error(t("Could not save it to your library"), { description: t(made.error) });
    else toast.success(t("Saved to your library"));
  };

  let field: HTMLTextAreaElement | undefined;

  return (
    <FormSection
      field
      grow
      title={isDescription() ? t("Description") : t("Caption")}
      hint={
        active() !== "all"
          ? t("Only for {platform}", { platform: socialPlatform(active() as PlatformId).name })
          : alsoDescription()
            ? t("Also the description on YouTube")
            : undefined
      }
      action={
        <span class="-mr-1 flex items-center gap-2">
          <Show when={active() !== "all" && post.overrides[active() as PlatformId] !== undefined}>
            <Button variant="link" size="small" class="text-xs" onClick={() => resetOverride(active() as PlatformId)}>
              {t("Use the shared caption")}
            </Button>
          </Show>
          <Show when={linkedProjectWords() && !value().includes(linkedProjectWords())}>
            <Button variant="link" size="small" class="text-xs" onClick={takeVideoWords}>
              {t("Use the video's words")}
            </Button>
          </Show>
          <Show when={value().trim()}>
            <Button variant="link" size="small" class="text-xs" onClick={saveToVault}>
              {t("Save to library")}
            </Button>
          </Show>
        </span>
      }
    >
      <div class="-mb-1.5 flex flex-1 flex-col">
        <textarea
          ref={field}
          class="field-sizing-content w-full flex-1 resize-y bg-transparent pb-1 text-[13px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground supports-[field-sizing:content]:resize-none"
          classList={{ "min-h-30 max-h-72": props.short, "min-h-40 max-h-[max(32rem,65dvh)]": !props.short }}
          placeholder={
            isDescription()
              ? t("What's the video about?")
              : active() === "all"
                ? t("Write a caption. Add #hashtags and @mentions.")
                : t("Write a caption just for this platform.")
          }
          value={value()}
          onInput={(event) => write(event.currentTarget.value)}
          onKeyDown={(event) => {
            event.stopPropagation();
            captionShortcut(event);
          }}
        />
        <Show when={vaultSignature()}>
          {(signature) => (
            <div class="flex items-start gap-3 border-t border-(--plane-border-subtle-1) py-2">
              <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                <span class="text-xs text-muted-foreground">
                  {post.signature ? t("Ends with your signature") : t("Signature left off this post")} · {signature().title}
                </span>
                <p
                  class="line-clamp-3 whitespace-pre-line break-words text-xs leading-relaxed transition-opacity"
                  classList={{ "text-foreground/70": post.signature, "text-muted-foreground/50 line-through": !post.signature }}
                >
                  {signature().body}
                </p>
              </div>
              <Button variant="ghost" size="small" class="shrink-0 text-xs text-muted-foreground" onClick={() => setPost("signature", !post.signature)}>
                {post.signature ? t("Leave off") : t("Add it back")}
              </Button>
            </div>
          )}
        </Show>
        <div class="@container -ml-1.5 flex h-8 items-center gap-3 text-xs">
          <CaptionTools field={() => field} onVaultPick={(item) => write(insertVaultText(value(), item))} />
          <span class="flex-1" />
          <Show when={tags()}>
            <span class="hidden shrink-0 whitespace-nowrap text-muted-foreground @md:inline">{t("{count, plural, one {# hashtag} other {# hashtags}}", { count: tags() })}</span>
          </Show>
          <Show when={value().trim() ? limit() : null}>
            {(current) => (
              <span class="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                <Show when={active() === "all" && post.platforms.length > 1}>
                  <span class="hidden text-muted-foreground @xs:inline">{current().name}</span>
                </Show>
                <CharCount count={captionLengthOn(current().id, signed())} limit={current().limit} />
              </span>
            )}
          </Show>
        </div>
      </div>
    </FormSection>
  );
}

const ADD_REPLY =
  "flex shrink-0 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground press hover:bg-accent hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-50";

function ThreadSection() {
  const networks = () => threadPlatforms(post.platforms);
  const others = () => post.platforms.filter((id) => !THREAD_PLATFORMS.includes(id));
  const limit = () => {
    const tightest = [...networks()].sort((a, b) => replyLimit(a) - replyLimit(b))[0];
    return tightest ? { id: tightest, limit: replyLimit(tightest), name: socialPlatform(tightest).name } : null;
  };
  const hint = () => {
    const replying = networks().filter((id) => id !== "linkedin");
    const commenting = networks().includes("linkedin");
    if (replying.length && commenting) return t("Replies under the post on {names}, comments on LinkedIn", { names: listNames(replying) });
    if (replying.length) return t("Replies under the post on {names}", { names: listNames(replying) });
    if (commenting) return t("Comments on the post on LinkedIn");
    return t("Only X, LinkedIn and Bluesky post threads");
  };
  let focusNext = false;
  const add = () => {
    focusNext = true;
    setPost("thread", (list) => [...list, { id: newId(), text: "", delay: 0, media: [] }]);
  };
  const remove = (index: number) => {
    const gone = post.thread[index]?.media ?? [];
    setPost("thread", (list) => list.filter((_, at) => at !== index));
    releaseUnused(gone);
  };

  return (
    <Show when={networks().length || post.thread.length}>
      <FormSection
        title={t("Thread")}
        hint={hint()}
        action={
          <Show when={!post.thread.length}>
            <button type="button" class={cx(ADD_REPLY, "-mr-2 h-6")} onClick={add}>
              <Icon name="plus-add" class="size-5" />
              {t("Add a follow-up")}
            </button>
          </Show>
        }
      >
        <For each={post.thread}>
          {(reply, index) => (
            <div class="flex flex-col overflow-hidden rounded-md border border-transparent bg-accent transition-colors focus-within:border-(--plane-border-strong)">
              <textarea
                ref={(field) => {
                  if (!focusNext) return;
                  focusNext = false;
                  queueMicrotask(() => field.focus());
                }}
                class="field-sizing-content max-h-[32rem] min-h-20 w-full resize-y bg-transparent px-2.5 pt-2.5 pb-1 text-[13px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground supports-[field-sizing:content]:resize-none"
                aria-label={t("Follow-up {number}", { number: index() + 1 })}
                placeholder={index() === 0 ? t("Write what goes under the post, like a link or the next part.") : t("Write the next part.")}
                value={reply.text}
                onInput={(event) => setPost("thread", index(), "text", event.currentTarget.value)}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  captionShortcut(event);
                }}
              />
              <ReplyMedia index={index()} />
              <div class="flex h-9 items-center gap-1 px-1 text-xs">
                <ReplyMediaButton index={index()} />
                <DelaySelect value={reply.delay} first={index() === 0} onChange={(minutes) => setPost("thread", index(), "delay", minutes)} />
                <span class="flex-1" />
                <Show when={reply.text.trim() ? limit() : null}>
                  {(current) => (
                    <span class="mr-1 flex items-center gap-1.5">
                      <Show when={networks().length > 1}>
                        <span class="text-muted-foreground">{current().name}</span>
                      </Show>
                      <CharCount count={captionLengthOn(current().id, reply.text.trim())} limit={current().limit} />
                    </span>
                  )}
                </Show>
                <Tooltip>
                  <TooltipTrigger
                    as={Button}
                    variant="ghost"
                    size="icon-square"
                    class="text-muted-foreground"
                    aria-label={t("Remove {name}", { name: t("Follow-up {number}", { number: index() + 1 }) })}
                    onClick={() => remove(index())}
                  >
                    <Icon name="trash" class="size-5" />
                  </TooltipTrigger>
                  <TooltipContent>{t("Remove")}</TooltipContent>
                </Tooltip>
              </div>
            </div>
          )}
        </For>
        <Show when={post.thread.length && post.thread.length < MAX_REPLIES}>
          <button type="button" class={cx(ADD_REPLY, "-mx-2 h-8 w-fit")} disabled={!networks().length} onClick={add}>
            <Icon name="plus-add" class="size-5" />
            {t("Add a follow-up")}
          </button>
        </Show>
        <Show when={post.thread.length && others().length}>
          <p class="text-xs text-muted-foreground">
            {t("{count, plural, one {{names} gets the post alone.} other {{names} get the post alone.}}", { count: others().length, names: listNames(others()) })}
          </p>
        </Show>
      </FormSection>
    </Show>
  );
}

/** One video or up to 4 pictures; a video replaces what was there, and so do pictures after a video. */
async function addReplyMedia(index: number, files: readonly File[]) {
  const reply = post.thread[index];
  if (!reply || !files.length) return;
  const video = files.find((file) => mediaKind(file) === "video");
  const pictures = files.filter((file) => mediaKind(file) === "image");
  const unusable = pictures.map(imageFileProblem).find(Boolean);
  if (unusable) toast.error(unusable);
  const usable = pictures.filter((file) => !imageFileProblem(file));
  const keep = video || reply.media.some((item) => item.kind === "video") ? [] : reply.media;
  const room = MAX_REPLY_PICTURES - keep.length;
  if (!video && usable.length > room) toast(t("A follow-up takes up to {count} pictures.", { count: MAX_REPLY_PICTURES }));
  const chosen = video ? [video] : usable.slice(0, Math.max(0, room));
  if (!chosen.length) return;
  let read: PostMedia[];
  try {
    read = await Promise.all(chosen.map(readMedia));
  } catch (error) {
    toast.error(t("Could not open those files"), { description: (error as Error).message });
    return;
  }
  // The follow-up may have gone, or moved, while the files were read.
  const at = post.thread.findIndex((item) => item.id === reply.id);
  if (at === -1) {
    for (const item of read) releaseMedia(item);
    return;
  }
  const replaced = post.thread[at]!.media.filter((item) => !keep.includes(item));
  setPost("thread", at, "media", [...keep, ...read]);
  releaseUnused(replaced);
}

function ReplyMedia(props: { index: number }) {
  const media = () => post.thread[props.index]?.media ?? [];
  const [editing, setEditing] = createSignal<PostMedia | null>(null);
  const remove = (id: string) => {
    const gone = media().filter((item) => item.id === id);
    setPost("thread", props.index, "media", (list) => list.filter((item) => item.id !== id));
    releaseUnused(gone);
  };
  const replace = (old: PostMedia, next: PostMedia) => {
    const reply = post.thread[props.index];
    if (!reply?.media.some((item) => item.id === old.id)) return false;
    setPost("thread", props.index, "media", (list) => list.map((item) => (item.id === old.id ? next : item)));
    releaseUnused([old]);
    return true;
  };
  return (
    <Show when={media().length}>
      <div class="flex flex-wrap gap-2 px-2.5 pb-2.5">
        <For each={media()}>
          {(item) => (
            <div
              class="group/tile relative size-16 overflow-hidden rounded-md border border-(--border-input) bg-accent"
              classList={{ "cursor-pointer": item.kind === "image" }}
              onClick={() => item.kind === "image" && setEditing(item)}
            >
              <img src={item.kind === "image" ? item.url : item.poster} alt="" class="size-full object-cover" draggable={false} />
              <Show when={item.kind === "video"}>
                <span class="absolute bottom-1 left-1 rounded-sm bg-black/70 px-1 text-[10px] font-medium text-white tabular-nums">{formatDuration(item.duration)}</span>
              </Show>
              <RemoveButton
                label={t("Remove {name}", { name: baseName(item.file) })}
                class="absolute top-1 right-1 opacity-0 group-hover/tile:opacity-100 focus-visible:opacity-100"
                onClick={(event) => {
                  event.stopPropagation();
                  remove(item.id);
                }}
              />
              <Show when={item.kind === "image"}>
                <EditPictureButton class="absolute right-1 bottom-1 opacity-0 group-hover/tile:opacity-100 focus-visible:opacity-100" onClick={() => setEditing(item)} />
              </Show>
            </div>
          )}
        </For>
      </div>
      <Show when={editing()}>
        {(item) => <EditPicture item={item()} onReplace={(next) => replace(item(), next)} onClose={() => setEditing(null)} />}
      </Show>
    </Show>
  );
}

function ReplyMediaButton(props: { index: number }) {
  const takes = () => REPLY_MEDIA_PLATFORMS.some((id) => post.platforms.includes(id));
  const full = () => {
    const media = post.thread[props.index]?.media ?? [];
    return media.some((item) => item.kind === "video") || media.length >= MAX_REPLY_PICTURES;
  };
  const pick = async () => addReplyMedia(props.index, await pickFiles({ accept: POSTABLE_FILES }));
  return (
    <Show when={takes()}>
      <Tooltip>
        <TooltipTrigger
          as={Button}
          variant="ghost"
          size="icon-square"
          class="text-muted-foreground"
          aria-label={full() ? t("Replace the media") : t("Add pictures or a video")}
          onClick={() => void pick()}
        >
          <Icon name="all-media-types" class="size-5" />
        </TooltipTrigger>
        <TooltipContent>{full() ? t("Replace the media") : t("Add pictures or a video")}</TooltipContent>
      </Tooltip>
    </Show>
  );
}

type DelayChoice = { id: string; minutes: number; label: string };

function delayLabel(minutes: number, label: string, first: boolean) {
  if (!minutes) return first ? t("Right after the post") : t("Right after the one before");
  return first ? t("{delay} after the post", { delay: t(label) }) : t("{delay} after the one before", { delay: t(label) });
}

function DelaySelect(props: { value: number; first: boolean; onChange(minutes: number): void }) {
  const options = (): DelayChoice[] => REPLY_DELAYS.map((option) => ({ id: String(option.minutes), minutes: option.minutes, label: option.label }));
  return (
    <Select<DelayChoice>
      options={options()}
      value={options().find((option) => option.minutes === props.value) ?? options()[0]}
      onChange={(option) => option && props.onChange(option.minutes)}
      optionValue="id"
      optionTextValue="label"
      gutter={4}
      itemComponent={(itemProps) => <SelectItem item={itemProps.item}>{t(itemProps.item.rawValue.label)}</SelectItem>}
    >
      <SelectTrigger
        aria-label={props.first ? t("When it goes out after the post") : t("When it goes out after the follow-up before")}
        class="w-auto bg-transparent pl-2 hover:bg-accent"
      >
        <SelectValue<DelayChoice>>
          {(state) => (
            <span class="text-muted-foreground">{delayLabel(state.selectedOption()?.minutes ?? 0, state.selectedOption()?.label ?? "", props.first)}</span>
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectPortal>
        <SelectContent />
      </SelectPortal>
    </Select>
  );
}

function EditingTabs() {
  const active = () => {
    const current = editing();
    return current !== "all" && post.platforms.includes(current) ? current : "all";
  };
  const what = () => (post.kind === "story" ? t("media for") : post.kind === "text" ? t("caption for") : t("media and caption for"));
  const pick = (id: PlatformId | "all") => {
    setEditing(id);
    if (id !== "all") setPreviewing(id);
  };

  return (
    <Show when={post.platforms.length > 1}>
      <div class={cx(TAB_LIST, "pt-2")} role="tablist" aria-label={what()}>
        <PlatformTab selected={active() === "all"} onClick={() => pick("all")}>
          {t("All platforms")}
        </PlatformTab>
        <For each={post.platforms}>
          {(id) => (
            <PlatformTab selected={active() === id} onClick={() => pick(id)}>
              <PlatformLogo id={id} class="size-4" />
              {socialPlatform(id).name}
              <Show when={post.ownMedia[id] || post.overrides[id] !== undefined}>
                <span class="size-1.5 rounded-full bg-primary" title={t("Changed for this platform")} />
              </Show>
            </PlatformTab>
          )}
        </For>
      </div>
    </Show>
  );
}

const TAB_LIST = "flex w-fit max-w-full flex-wrap items-center gap-0.5";

function PlatformTab(props: { selected: boolean; onClick(): void; children: JSX.Element; class?: string; label?: string }) {
  const label = capCentered(() => props.children);
  return (
    <button
      type="button"
      role="tab"
      aria-selected={props.selected}
      aria-label={props.label}
      class={cx("flex h-7 items-center gap-1.5 rounded-md px-2.5 text-sm press focus-ring", props.class)}
      classList={{
        "bg-(--plane-layer-transparent-active) text-foreground": props.selected,
        "text-muted-foreground hover:bg-accent hover:text-foreground": !props.selected,
      }}
      onClick={() => props.onClick()}
    >
      {label()}
    </button>
  );
}

const footerButton =
  "h-8 gap-1.5 rounded-lg px-3.5 max-md:px-2.5 disabled:bg-secondary disabled:bg-none disabled:shadow-none disabled:text-(--plane-text-placeholder) disabled:opacity-100";

function PlatformSettingsSection() {
  const settings = (...args: unknown[]) => (setPost as (...path: unknown[]) => void)("settings", ...args);
  const shown = () => platformsWithSettings(post.kind, post.platforms);
  const current = () => (shown().includes(previewing()) ? previewing() : shown()[0]!);
  const blocked = (id: PlatformId) => {
    let found = false;
    if (post.kind !== "story") settingsIssues(id, post.settings, (level) => (found ||= level === "error"));
    return found;
  };
  const youtubeChannels = () => accountsFor("youtube", post.accounts).map(accountLabel).filter(Boolean).join(", ");
  const [open, setOpen] = createSignal(false);
  return (
    <Show when={shown().length}>
      <section class={cx(formPanel, "flex flex-col")}>
        <button
          type="button"
          aria-expanded={open()}
          class="group flex h-10 items-center gap-3 rounded-lg px-3 text-left focus-ring"
          onClick={() => setOpen(!open())}
        >
          <span class="shrink-0 text-sm font-semibold text-foreground">{t("Platform settings")}</span>
          <Show when={!open() || shown().length === 1}>
            <PlatformLogos ids={shown()} max={9} class="gap-2" logoClass="size-4" />
          </Show>
          <Show when={open() && shown().length === 1 && current() === "youtube"}>
            <span class="-ml-1 min-w-0 truncate text-xs text-muted-foreground">{youtubeChannels()}</span>
          </Show>
          <span class="flex-1" />
          <span class="shrink-0 text-xs" classList={{ "text-destructive": shown().some(blocked), "text-muted-foreground": !shown().some(blocked) }}>
            {shown().some(blocked) ? t("Needs a look") : t("All set")}
          </span>
          <Icon name="chevron-down" class={cx("-ml-1 size-5 shrink-0 text-muted-foreground transition-[rotate,color] group-hover:text-foreground", !open() && "-rotate-90")} />
        </button>
        <Show when={open()}>
        <div class="flex flex-col gap-3 px-3 pb-3">
        <Show when={shown().length > 1}>
          <div class="flex flex-wrap items-center justify-between gap-2">
          <div class={TAB_LIST} role="tablist" aria-label={t("Settings for")}>
            <For each={shown()}>
              {(id) => (
                <PlatformTab selected={current() === id} onClick={() => setPreviewing(id)}>
                  <PlatformLogo id={id} class="size-4" />
                  {socialPlatform(id).name}
                  <Show when={blocked(id)}>
                    <span class="size-1.5 rounded-full bg-destructive" title={t("Needs something before it can post")} />
                  </Show>
                </PlatformTab>
              )}
            </For>
          </div>
          <Show when={current() === "youtube"}>
            <span class="min-w-0 truncate text-xs text-muted-foreground">{youtubeChannels()}</span>
          </Show>
          </div>
        </Show>
        <PlatformSettingsFields
          kind={post.kind}
          platforms={post.platforms}
          only={current()}
          settings={post.settings}
          onChange={settings as SetStoreFunction<PlatformSettings>}
          tiktokAccount={() => accountsFor("tiktok", post.accounts).find((account) => account.tiktok)}
        />
        </div>
        </Show>
      </section>
    </Show>
  );
}

function WhenButton(props: { problem: string | null; queuedAt: Date | null }) {
  const later = () => (post.when === "queue" ? "queue" : "schedule");
  const label = () => {
    if (later() === "queue") return props.queuedAt ? t("Auto-schedule · {date}", { date: formatWhen(props.queuedAt) }) : t("Auto-schedule");
    const at = atLocal(post.day, post.time);
    return at ? formatWhen(at) : t("Pick a time");
  };
  let content: HTMLDivElement | undefined;
  return (
    <Popover placement="top-start">
      <PopoverTrigger
        as="button"
        type="button"
        aria-label={t("When it goes out: {when}", { when: label() })}
        class="flex h-8 min-w-0 items-center gap-1.5 rounded-lg border bg-secondary pl-2 pr-1.5 text-xs font-450 text-foreground press hover:bg-secondary-hover data-[expanded]:bg-secondary-hover focus-ring max-md:pr-1 max-md:pl-1.5"
        classList={{ "border-destructive/60": !!props.problem, "border-transparent": !props.problem }}
      >
        <Icon name="calendar" class="size-5 shrink-0 text-muted-foreground" />
        <span class="cap-centered truncate">{label()}</span>
        <Show when={later() === "schedule" && post.repeat}>
          <span class="cap-centered shrink-0 text-xs text-muted-foreground">· {t("Repeats")}</span>
        </Show>
        <Icon name="chevron-down" class="size-5 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          ref={content}
          tabIndex={-1}
          class="flex max-h-[min(36rem,var(--kb-popper-content-available-height))] w-[22rem] flex-col overflow-y-auto rounded-xl p-0 shadow-none"
          onOpenAutoFocus={(event: Event) => {
            event.preventDefault();
            content?.focus();
          }}
        >
          <WhenFields problem={props.problem} queuedAt={props.queuedAt} />
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

function WhenFields(props: { problem: string | null; queuedAt: Date | null }) {
  const openQueueSettings = useOpenQueueSettings();
  const choose = (at: Date) =>
    batch(() => {
      setPost("when", "schedule");
      setPost("day", localDateKey(at));
      setPost("time", timeOf(at));
    });

  const [now, setNow] = createSignal(new Date());
  const clock = setInterval(() => setNow(new Date()), 30_000);
  onCleanup(() => clearInterval(clock));

  const earliestTime = (day: string) => (day === localDateKey(now()) ? timeOf(new Date(now().getTime() + 60_000)) : undefined);
  const at = () => nextSeriesRun() ?? atLocal(post.day, post.time);
  const queued = () => post.when === "queue";

  return (
    <>
      <div class="p-1">
        <WhenOptions
          platforms={post.platforms}
          picked={at()}
          now={now()}
          onChoose={choose}
          queue={{
            at: props.queuedAt,
            hasSlots: queueSlots().length > 0,
            selected: queued(),
            onChoose: () => setPost("when", "queue"),
            onSetUp: openQueueSettings,
          }}
        />
      </div>
      <Show when={!queued() || queueSlots().length || props.problem}>
        <div class="h-px bg-border" />
        <div class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 p-3">
          <Show
            when={!queued()}
            fallback={
              <Show when={queueSlots().length}>
                <span class="whitespace-nowrap text-xs text-foreground">{t("Auto-schedule")}</span>
                <span class="flex h-7 min-w-0 items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span class="truncate">
                    {describeQueue()} · {timeZoneName()}
                  </span>
                  <Button variant="link" size="small" class="h-4 shrink-0" onClick={openQueueSettings}>
                    {t("Edit times")}
                  </Button>
                </span>
              </Show>
            }
          >
            <span class="whitespace-nowrap text-xs text-foreground">{t("Date and time")}</span>
            <DateTimePicker
              label={t("Date and time")}
              day={post.day}
              time={post.time}
              minDay={localDateKey(now())}
              maxDay={localDateKey(latestSchedule())}
              minTime={earliestTime}
              onChange={(day, time) =>
                batch(() => {
                  setPost("day", day);
                  setPost("time", time);
                })
              }
            />
            <Show when={!post.vod}>
              <span class="self-start pt-1.5 whitespace-nowrap text-xs text-foreground">{t("Repeat")}</span>
              <RepeatField value={post.repeat} day={post.day} onChange={(repeat) => setPost("repeat", repeat)} />
            </Show>
            <Show when={post.repeat}>
              <span class="self-start pt-1.5 whitespace-nowrap text-xs text-foreground">{t("Ends")}</span>
              <RepeatEndField value={post.repeatEnd} repeat={post.repeat} day={post.day} onChange={(end) => setPost("repeatEnd", end)} />
            </Show>
          </Show>
          <Show when={props.problem}>{(problem) => <p class="col-span-2 text-xs text-destructive">{t(problem())}</p>}</Show>
        </div>
      </Show>
    </>
  );
}

const PREVIEW_PANEL = "relative hidden w-[320px] shrink-0 flex-col overflow-hidden rounded-lg bg-(--plane-surface-1) @3xl:flex @5xl:w-[clamp(320px,27.5%,600px)]";
const PREVIEW_MIN = 240;
const FORM_MIN = 440;
/** A dragged width. Absent until the divider moves, so the column stays responsive. */
const [previewWidth, setPreviewWidth] = createSignal<number | null>(null);

function clampPreview(width: number, container: number): number {
  const max = Math.max(PREVIEW_MIN, container - FORM_MIN);
  return Math.round(Math.min(max, Math.max(PREVIEW_MIN, width)));
}

function PreviewAside(props: { children: JSX.Element }) {
  let aside!: HTMLElement;
  const [resizing, setResizing] = createSignal(false);
  let restoreDrag: (() => void) | undefined;
  onCleanup(() => restoreDrag?.());

  onMount(() => {
    const parent = aside.parentElement;
    if (!parent) return;
    const observer = new ResizeObserver(() => {
      const current = previewWidth();
      if (current == null) return;
      const next = clampPreview(current, parent.clientWidth);
      if (next !== current) setPreviewWidth(next);
    });
    observer.observe(parent);
    onCleanup(() => observer.disconnect());
  });

  const startResize = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = aside.getBoundingClientRect().width;
    setResizing(true);
    const previousCursor = document.body.style.cursor;
    const previousSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const move = (ev: PointerEvent) => {
      if (!handle.hasPointerCapture(ev.pointerId)) return;
      const container = aside.parentElement?.clientWidth ?? startWidth;
      setPreviewWidth(clampPreview(startWidth + (startX - ev.clientX), container));
    };
    const end = () => {
      restoreDrag = undefined;
      setResizing(false);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousSelect;
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
    };
    restoreDrag = end;
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  };

  const nudge = (event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const container = aside.parentElement?.clientWidth ?? aside.clientWidth;
    const step = event.shiftKey ? 48 : 16;
    const delta = event.key === "ArrowLeft" ? step : -step;
    setPreviewWidth(clampPreview(aside.getBoundingClientRect().width + delta, container));
  };

  return (
    <aside
      ref={aside}
      class={PREVIEW_PANEL}
      style={previewWidth() != null ? { width: `${previewWidth()}px` } : undefined}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t("Resize preview")}
        aria-valuemin={PREVIEW_MIN}
        aria-valuenow={previewWidth() ?? undefined}
        tabIndex={0}
        class="group absolute inset-y-0 left-0 z-10 w-3 -translate-x-1/2 cursor-col-resize touch-none focus-ring"
        onPointerDown={startResize}
        onKeyDown={nudge}
      >
        <div
          class="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-colors group-hover:bg-primary"
          classList={{ "bg-primary": resizing() }}
        />
      </div>
      {props.children}
    </aside>
  );
}

const PHONE = { width: 286, height: 588 };

function PreviewStage(props: { children: JSX.Element }) {
  const [scale, setScale] = createSignal(1);
  let stage!: HTMLDivElement;
  onMount(() => {
    const observer = new ResizeObserver(() => {
      if (stage.clientWidth <= 0 || stage.clientHeight <= 0) return;
      const fit = Math.min((stage.clientWidth - 48) / PHONE.width, (stage.clientHeight - 48) / PHONE.height);
      setScale(Math.max(previewWidth() == null ? 0.8 : 0.45, fit));
    });
    observer.observe(stage);
    onCleanup(() => observer.disconnect());
  });
  return (
    <div ref={stage} class="flex min-h-0 flex-1 flex-col overflow-auto p-6">
      <div class="m-auto w-[272px]" style={{ zoom: String(scale()) }}>
        {props.children}
      </div>
    </div>
  );
}

function IssueList(props: { issues: PostIssue[]; names?: boolean; class?: string }) {
  return (
    <ul class={cx("flex flex-col gap-1", props.class)}>
      <For each={props.issues}>
        {(issue) => (
          <li class="flex items-start gap-2 text-xs text-muted-foreground">
            <span class={cx("mt-1.5 size-1.5 shrink-0 rounded-full", issue.level === "error" ? "bg-destructive/80" : "bg-meter-yellow/80")} />
            <span class="min-w-0 flex-1">
              <Show when={props.names}>
                <span class="text-foreground">{socialPlatform(issue.platform).name}</span> ·{" "}
              </Show>
              {t(issue.message)}
            </span>
          </li>
        )}
      </For>
    </ul>
  );
}

function PreviewPanel(props: { issues: PostIssue[] }) {
  const platform = () => (post.platforms.includes(previewing()) ? previewing() : (post.platforms[0] ?? PLATFORM_IDS.find((id) => connectionsFor(id).length > 0) ?? platformsFor(post.kind)[0]!));
  const [previewAccountId, setPreviewAccountId] = createSignal<string>();
  const previewAccounts = () => accountsFor(platform(), post.accounts);
  const previewAccount = () => previewAccounts().find((account) => account.id === previewAccountId()) ?? previewAccounts()[0];
  const issuesOf = (id: PlatformId) => props.issues.filter((issue) => issue.platform === id);
  const band = () => issuesOf(platform()).filter((issue) => !issue.crop);
  /** Kept for every network while one has something to say, so the phone stays one size from tab to tab. */
  const hasBand = () => props.issues.some((issue) => !issue.crop && post.platforms.includes(issue.platform));

  return (
    <PreviewAside>
      <div class="flex h-10 shrink-0 items-center justify-center gap-3 px-3">
        <Show when={post.platforms.length} fallback={<span class="text-sm font-semibold text-foreground">{t("Preview")}</span>}>
          <div class={cx(TAB_LIST, "min-w-0 flex-nowrap overflow-x-auto [scrollbar-width:none]")} role="tablist" aria-label={t("Preview platform")}>
            <For each={post.platforms}>
              {(id) => (
                <PlatformTab selected={platform() === id} class="relative shrink-0 px-1.5" label={socialPlatform(id).name} onClick={() => setPreviewing(id)}>
                  <PlatformLogo id={id} class="size-4" />
                  <Show when={platform() === id}>
                    <span class="pr-0.5">{socialPlatform(id).name}</span>
                  </Show>
                  <Show when={issuesOf(id).some((issue) => issue.level === "error")}>
                    <span class="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-destructive" />
                  </Show>
                </PlatformTab>
              )}
            </For>
          </div>
        </Show>
        <Show when={previewAccounts().length > 1}>
          <div
            class="flex min-w-0 shrink items-center gap-0.5 overflow-x-auto border-l border-(--plane-border-subtle-1) pl-3 [scrollbar-width:none]"
            role="tablist"
            aria-label={t("Preview account")}
          >
            <For each={previewAccounts()}>
              {(account) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewAccount()?.id === account.id}
                  class="cap-trim h-6 max-w-24 shrink-0 truncate rounded-md px-2 text-xs press focus-ring"
                  classList={{
                    "bg-(--plane-layer-transparent-active) text-foreground": previewAccount()?.id === account.id,
                    "text-muted-foreground hover:bg-accent hover:text-foreground": previewAccount()?.id !== account.id,
                  }}
                  onClick={() => setPreviewAccountId(account.id)}
                >
                  {accountLabel(account)}
                </button>
              )}
            </For>
          </div>
        </Show>
      </div>

      <PreviewStage>
        <PostPreview
          platform={platform()}
          account={previewAccount()?.id}
          media={mediaFor(platform())}
          story={post.kind === "story"}
          format={post.vod ? "video" : undefined}
          caption={post.kind === "story" ? "" : sentCaption(platform())}
          thread={
            post.kind !== "story" && THREAD_PLATFORMS.includes(platform())
              ? keptReplies().map((reply) => ({ text: reply.text, media: REPLY_MEDIA_PLATFORMS.includes(platform()) ? reply.media : [] }))
              : undefined
          }
          title={platformTitle(post.settings, platform())}
          cover={
            (post.vod ? vodCover(post.vod) : undefined) ??
            coverFor(platform())?.src ??
            (post.ownMedia[platform()] || post.media.length ? undefined : (post.project?.cover ?? undefined))
          }
        />
      </PreviewStage>

      <Show when={hasBand()}>
        <IssueList issues={band()} class={cx("min-h-14 shrink-0 justify-center border-t py-3 pl-5 pr-16", band().length ? "border-(--plane-border-subtle)" : "border-transparent")} />
      </Show>
    </PreviewAside>
  );
}
