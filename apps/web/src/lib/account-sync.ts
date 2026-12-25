/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Posts have their own table (lib/post-sync.ts), files are in cloud storage, and projects sync on their own.

import type { RealtimeChannel } from "@supabase/supabase-js";
import { createSignal } from "solid-js";

import { readCalendarSnapshot, writeWorkspaceCalendars, type CalendarRead } from "@/components/calendar/store";
import type { Calendar, StoredEvent } from "@/components/calendar/types";
import { reloadAccountGroups } from "@/lib/account-groups";
import { t } from "@/lib/i18n";
import { isFolderRow, isPlaceRow, isTrashRow, readLibraryRows, reloadLibraryFolders, writeLibraryRows, type FolderRow, type PlaceRow, type TrashRow } from "@/lib/library-folders";
import { readLibrarySnapshot, writeLibrarySnapshot, type LibraryItem } from "@/lib/media-library";
import { bumpNotifications, onAccountEdited, setAccountApplying, setAccountRead, setAccountSyncPending, waitForAccountSync } from "@/lib/account-sync-bus";
import { reloadPinterestBoards } from "@/lib/pinterest-boards";
import { reloadPlugs } from "@/lib/plugs";
import { isProjectFolder, projectFoldersKey, reloadProjectFolders, type ProjectFolder } from "@/lib/project-folders";
import { gradePresetsKey, isGradePreset, reloadGradePresets, type GradePreset } from "@/lib/grade-presets";
import { isStreamChannel, reloadStreamChannels, streamChannelsKey, type StreamChannel } from "@/lib/stream-channels";
import { chatCommandsKey, clipWordsKey, isChatCommand, isClipWord, reloadClipWords, type ClipWord } from "@/lib/clip-words";
import { clipTemplatesKey, isClipTemplateRow, reloadClipTemplates, type ClipTemplateRow } from "@/lib/clip-templates";
import { readWorkflow, reloadWorkflows, workflowsKey, type Workflow } from "@/lib/workflows";
import { reloadTemplates } from "@/lib/post-templates";
import { reloadCaptionStyles } from "@/lib/caption-brand";
import { reloadQueueSlots } from "@/lib/queue-slots";
import { reloadSocialConnections, shareableConnections } from "@/lib/social-connections";
import { supabase } from "@/lib/supabase";
import { adoptAccountZone, reloadTimeZone, setTimeZoneOwner, timeZoneKey } from "@/lib/time-zone";
import { reloadVault } from "@/lib/vault";
import {
  DEFAULT_WORKSPACE,
  asWorkspaceIcon,
  asWorkspaceShape,
  isAutomaticWorkspaceName,
  newDefaultWorkspace,
  reloadWorkspaces,
  storageKeyFor,
  type Workspace,
  type WorkspaceMember,
} from "@/lib/workspaces";

type Notes = { read: string[]; cleared: string[]; seen: Record<string, number> };

/** A shared workspace syncs with its members on its own (lib/team-sync.ts). */
export type Slice = {
  connections: unknown[];
  groups: unknown[];
  queue: unknown[];
  boards: string[];
  vault: unknown[];
  signatureId: string | null;
  templates: unknown[];
  plugs: unknown[];
  captionStyles: unknown[];
  calendars: Calendar[];
  /** Only items whose files are in cloud storage, and not in the Trash. */
  library: LibraryItem[];
  libraryFolders: FolderRow[];
  libraryPlaces: PlaceRow[];
  libraryTrash: TrashRow[];
};

type Body = {
  workspaces: { active: string; list: Workspace[] };
  timeZone: string | null;
  notifications: Notes;
  /** Projects are a person's, not a workspace's. */
  projectFolders: ProjectFolder[];
  gradePresets: GradePreset[];
  workflows: Workflow[];
  /** Stream Clipper's channels. */
  streamChannels: StreamChannel[];
  /** Stream Clipper's clip words. */
  clipWords: ClipWord[];
  /** Stream Clipper's chat commands. */
  chatCommands: ClipWord[];
  /** Stream Clipper's templates, and which one new clips start with. */
  clipTemplates: ClipTemplateRow[];
  slices: Record<string, Slice>;
};

type Payload = Body & { revision: string };

const EMPTY_NOTES: Notes = { read: [], cleared: [], seen: {} };

/** From a tab predating library sync. It says nothing about the library, which must not read as every item deleted. */
const UNKNOWN_LIBRARY: LibraryItem[] = [];
/** Likewise from before the Library had folders and a Trash: one for all three lists. */
const UNKNOWN_FILING: never[] = [];
const FILING = ["libraryFolders", "libraryPlaces", "libraryTrash"] as const;
/** Likewise from before project folders synced: it must not read as every folder deleted. */
const UNKNOWN_FOLDERS: ProjectFolder[] = [];
/** Likewise from before saved grades synced. */
const UNKNOWN_GRADES: GradePreset[] = [];
/** Likewise from before workflows synced. */
const UNKNOWN_WORKFLOWS: Workflow[] = [];
/** Likewise from before Stream Clipper's channels synced. */
const UNKNOWN_CHANNELS: StreamChannel[] = [];
/** Likewise from before clip words synced. */
const UNKNOWN_CLIP_WORDS: ClipWord[] = [];
/** Likewise from before chat commands synced. */
const UNKNOWN_CHAT_COMMANDS: ClipWord[] = [];
/** Likewise from before clip templates synced. */
const UNKNOWN_CLIP_TEMPLATES: ClipTemplateRow[] = [];
/** The table isn't there (before its migration), so the account copy is off for this visit. */
let missing = false;

/** Longer each time in a row. */
const RETRY_MS = [5_000, 15_000, 60_000, 5 * 60_000];
let failures = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

const [syncProblem, setSyncProblem] = createSignal<{ message: string; since: number } | null>(null);

export const accountSyncProblem = syncProblem;

let currentUser: string | undefined;
let ready = false;
let dirty = false;
let reconciling = false;
let localRevision = "";
let channel: RealtimeChannel | null = null;
let startedFor: string | undefined;
let stopListening: (() => void) | null = null;
let pushTimer: ReturnType<typeof setTimeout> | undefined;

onAccountEdited(() => {
  if (missing || !currentUser) return;
  if (!ready || reconciling) {
    dirty = true;
    return;
  }
  schedule();
});

function schedule() {
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = undefined;
    if (currentUser) void reconcile(currentUser);
  }, 400);
}

/** False when the account couldn't be reached, so the server would read an older copy. */
export async function flushAccountSync(): Promise<boolean> {
  const userId = currentUser;
  if (!userId || missing || !supabase) return true;
  await waitForAccountSync();
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = undefined;
  }
  // A save already running may have started before the latest change.
  for (let waited = 0; reconciling && waited < 15_000; waited += 100) await new Promise((resolve) => setTimeout(resolve, 100));
  return reconcile(userId);
}

export function retryAccountSync() {
  if (currentUser && ready && !reconciling) void reconcile(currentUser);
}

/** A second call with the same id does nothing. */
export function beginAccountSync(userId: string | undefined) {
  const key = userId ?? "";
  if (startedFor === key) return;
  startedFor = key;
  stopListening?.();
  stopListening = null;
  ready = false;
  dirty = false;
  currentUser = userId;
  setTimeZoneOwner(userId ?? null);
  failures = 0;
  clearTimeout(retryTimer);
  retryTimer = undefined;
  setSyncProblem(null);
  setAccountRead(false);
  if (channel && supabase) void supabase.removeChannel(channel);
  channel = null;
  if (!userId || !supabase) {
    setAccountSyncPending(Promise.resolve());
    ready = true;
    setAccountRead(true);
    return;
  }
  const person = userId;
  const onFocus = () => {
    if (ready && !reconciling && !pushTimer) void reconcile(person);
  };
  // Saved now, rather than after a pause the page may not live through.
  const onHide = () => {
    if (document.visibilityState !== "hidden" || !ready || !pushTimer) return;
    clearTimeout(pushTimer);
    pushTimer = undefined;
    void reconcile(person);
  };
  window.addEventListener("focus", onFocus);
  window.addEventListener("online", onFocus);
  document.addEventListener("visibilitychange", onHide);
  stopListening = () => {
    window.removeEventListener("focus", onFocus);
    window.removeEventListener("online", onFocus);
    document.removeEventListener("visibilitychange", onHide);
  };
  const promise = run(person);
  setAccountSyncPending(promise);
}

async function run(userId: string) {
  try {
    await reconcile(userId);
  } catch (error) {
    console.error("[account] Could not sync this account", error);
  } finally {
    // Someone else signed in while this ran, and their own run takes it from here.
    if (userId === currentUser) {
      ready = true;
      // Hands any login still in this browser to the server.
      reloadSocialConnections(userId);
      subscribe(userId);
      if (dirty) {
        dirty = false;
        schedule();
      }
    }
  }
}

function subscribe(userId: string) {
  if (!supabase) return;
  channel = supabase
    .channel(`account-state-${userId}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "account_state", filter: `user_id=eq.${userId}` },
      (payload) => {
        const next = asPayload((payload.new as { payload?: unknown } | undefined)?.payload);
        if (!next || next.revision === localRevision) return;
        void reconcile(userId);
      },
    )
    .subscribe();
}

/** True when both copies agree afterwards. */
async function reconcile(userId: string): Promise<boolean> {
  if (!supabase || missing) return false;
  if (reconciling) {
    dirty = true;
    return false;
  }
  reconciling = true;
  try {
    for (let attempt = 1; ; attempt++) {
      const remote = await fetchPayload(userId);
      if (remote === "missing") {
        missing = true;
        setAccountRead(true);
        return false;
      }
      if (remote === "failed") return failed(userId);
      // Posts as read now: what changes here before the merged copy is written back is kept.
      const reads = new Map<string, CalendarRead>();
      if (remote) adoptAccountZone(userId, remote.timeZone ?? null);
      const local = await readLocal(userId, reads);
      const baseline = readBaseline(userId);
      const next = canonicalize(choose(remote, local, baseline, readKnown(userId), readKnownWorkspaces(userId)));
      const changedHere = stable(next) !== stable(local);
      const changedThere = !remote || stable(next) !== stable(strip(remote));
      // Another tab may already have written the newer copy, so storage is unchanged, but this tab's stores still
      // show the older one: they're read again.
      const movedOn = !!remote && !!baseline && remote.revision !== baseline.revision;
      // A post changed here while this ran stays as it is, and is saved by the run this asks for.
      if ((changedHere || movedOn) && (await writeLocal(userId, { ...next, revision: remote?.revision ?? "" }, reads))) dirty = true;
      // A save refused below merges the newer copy against this one, not the older one.
      if (remote) remember(userId, withLibrary(remote, baseline ?? local));
      let revision = remote?.revision ?? "";
      if (changedThere) {
        revision = crypto.randomUUID();
        const saved: Payload = { ...next, revision };
        // `base` names the copy this merged with: if the account moved on (a team member saved), the server refuses
        // and this merges with the newer copy.
        const { error } = await supabase.from("account_state").upsert(
          { user_id: userId, payload: { ...saved, base: remote?.revision ?? null }, updated_at: new Date().toISOString() },
          { onConflict: "user_id" },
        );
        if (error?.code === "PT409" && attempt < 4) continue;
        if (error) {
          console.error("[account] Could not save account state", error);
          return failed(userId);
        }
        remember(userId, saved);
        return synced(userId, next);
      }
      remember(userId, { ...next, revision });
      return synced(userId, next);
    }
  } catch (error) {
    console.error("[account] Could not sync this account", error);
    return failed(userId);
  } finally {
    reconciling = false;
    if (dirty && ready) {
      dirty = false;
      schedule();
    }
  }
}

function synced(userId: string, body: Body): true {
  failures = 0;
  clearTimeout(retryTimer);
  retryTimer = undefined;
  rememberKnown(userId, body);
  if (userId === currentUser) setAccountRead(true);
  if (syncProblem()) setSyncProblem(null);
  return true;
}

/** Retried on its own, soon at first, and on focus or when the connection comes back. */
function failed(userId: string): false {
  failures++;
  const message = navigator.onLine === false ? t("This browser is offline") : t("plan.video can't reach your account right now");
  setSyncProblem((current) => (current?.message === message ? current : { message, since: current?.since ?? Date.now() }));
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    retryTimer = undefined;
    if (currentUser === userId) void reconcile(userId);
  }, RETRY_MS[Math.min(failures, RETRY_MS.length) - 1]);
  return false;
}

function choose(saved: Payload | null, local: Body, baseline: Payload | null, known: Known | null, knownWorkspaces?: Record<string, string>): Body {
  if (!saved) return local;
  const remote = withLibrary(saved, baseline ?? local);
  if (!baseline && !hasContent(local)) return strip(remote);
  if (!baseline) return unionBody(strip(remote), local, known, knownWorkspaces);
  if (remote.revision === baseline.revision) return local;
  return mergeBody(strip(baseline), local, strip(remote));
}

/** A copy from a tab before library sync, or before its folders, says nothing about them: fills in the ones known. */
export function fillLibrary(slice: Slice, known: Slice | undefined): Slice {
  return {
    ...slice,
    library: slice.library === UNKNOWN_LIBRARY ? (known?.library ?? []) : slice.library,
    libraryFolders: slice.libraryFolders === UNKNOWN_FILING ? (known?.libraryFolders ?? []) : slice.libraryFolders,
    libraryPlaces: slice.libraryPlaces === UNKNOWN_FILING ? (known?.libraryPlaces ?? []) : slice.libraryPlaces,
    libraryTrash: slice.libraryTrash === UNKNOWN_FILING ? (known?.libraryTrash ?? []) : slice.libraryTrash,
  };
}

/** Fills in what an older tab left out with the last ones known. */
function withLibrary(remote: Payload, known: Body): Payload {
  const slices: Record<string, Slice> = {};
  for (const [id, slice] of Object.entries(remote.slices)) {
    slices[id] = fillLibrary(slice, known.slices[id]);
  }
  const projectFolders = remote.projectFolders === UNKNOWN_FOLDERS ? known.projectFolders : remote.projectFolders;
  const gradePresets = remote.gradePresets === UNKNOWN_GRADES ? known.gradePresets : remote.gradePresets;
  const workflows = remote.workflows === UNKNOWN_WORKFLOWS ? known.workflows : remote.workflows;
  const streamChannels = remote.streamChannels === UNKNOWN_CHANNELS ? known.streamChannels : remote.streamChannels;
  const clipWords = remote.clipWords === UNKNOWN_CLIP_WORDS ? known.clipWords : remote.clipWords;
  const chatCommands = remote.chatCommands === UNKNOWN_CHAT_COMMANDS ? known.chatCommands : remote.chatCommands;
  const clipTemplates = remote.clipTemplates === UNKNOWN_CLIP_TEMPLATES ? known.clipTemplates : remote.clipTemplates;
  return { ...remote, projectFolders, gradePresets, workflows, streamChannels, clipWords, chatCommands, clipTemplates, slices };
}

/** Null when it has none yet. "failed" is retried; "missing" means the table isn't there at all. */
async function fetchPayload(userId: string): Promise<Payload | null | "missing" | "failed"> {
  const { data, error } = await supabase!.from("account_state").select("payload").eq("user_id", userId).maybeSingle();
  if (error) {
    if (error.code === "PGRST205" || error.code === "42P01") return "missing";
    console.error("[account] Could not read account state", error);
    return "failed";
  }
  if (!data) return null;
  return asPayload((data as { payload: unknown }).payload);
}

/** True when posts changed here since `reads` were kept as they are, so the sync must run again. */
async function writeLocal(userId: string, payload: Payload, reads?: ReadonlyMap<string, CalendarRead>): Promise<boolean> {
  setAccountApplying(true);
  try {
    const body = strip(payload);
    writeJson(`plan.video.workspaces.${userId}`, body.workspaces);
    localStorage.setItem(timeZoneKey(userId), body.timeZone ?? "");
    writeJson(`plan.video.notifications.${userId}`, body.notifications);
    writeJson(projectFoldersKey(userId), body.projectFolders);
    writeJson(gradePresetsKey(userId), body.gradePresets);
    writeJson(workflowsKey(userId), body.workflows);
    writeJson(streamChannelsKey(userId), body.streamChannels);
    writeJson(clipWordsKey(userId), body.clipWords);
    writeJson(chatCommandsKey(userId), body.chatCommands);
    writeJson(clipTemplatesKey(userId), body.clipTemplates);
    let kept = false;
    for (const [workspaceId, slice] of Object.entries(body.slices)) {
      if (await writeSlice(userId, workspaceId, slice, reads?.get(workspaceId))) kept = true;
    }
    // Someone else signed in while this was being written, and what's on screen is theirs.
    if (userId !== currentUser) return kept;
    reloadWorkspaces(userId);
    reloadWorkspaceStores(userId);
    reloadTimeZone();
    reloadProjectFolders(userId);
    reloadGradePresets(userId);
    reloadWorkflows(userId);
    reloadStreamChannels(userId);
    reloadClipWords(userId);
    reloadClipTemplates(userId);
    bumpNotifications();
    return kept;
  } finally {
    setAccountApplying(false);
  }
}

/** Call between setAccountApplying(true) and (false). With `read`, posts changed here since are kept; true when any were. */
export async function writeSlice(userId: string, workspaceId: string, slice: Slice, read?: CalendarRead): Promise<boolean> {
  writeJson(storageKeyFor("plan.video.connections", userId, workspaceId), slice.connections);
  writeJson(storageKeyFor("plan.video.groups", userId, workspaceId), slice.groups);
  writeJson(storageKeyFor("plan.video.queue", userId, workspaceId), slice.queue);
  writeJson(storageKeyFor("plan.video.pinterest-boards", userId, workspaceId), slice.boards);
  writeJson(storageKeyFor("plan.video.vault", userId, workspaceId), slice.vault);
  const signature = storageKeyFor("plan.video.vault", userId, workspaceId).replace("plan.video.vault", "plan.video.signature");
  if (slice.signatureId) localStorage.setItem(signature, slice.signatureId);
  else localStorage.removeItem(signature);
  writeJson(storageKeyFor("plan.video.templates", userId, workspaceId), slice.templates);
  writeJson(storageKeyFor("plan.video.plugs", userId, workspaceId), slice.plugs);
  writeJson(storageKeyFor("plan.video.caption-styles", userId, workspaceId), slice.captionStyles);
  const kept = await writeWorkspaceCalendars(userId, workspaceId, slice.calendars, read);
  writeLibraryRows(userId, workspaceId, { folders: slice.libraryFolders, places: slice.libraryPlaces, trash: slice.libraryTrash });
  await writeLibrarySnapshot(userId, workspaceId, [...slice.library, ...trashedItems(slice)]);
  return kept;
}

function trashedItems(slice: Slice): LibraryItem[] {
  return slice.libraryTrash.flatMap((row) => (row.kind === "media" ? (asLibraryItem(row.item) ?? []) : []));
}

export function reloadWorkspaceStores(userId: string) {
  reloadSocialConnections(userId);
  reloadAccountGroups(userId);
  reloadQueueSlots(userId);
  reloadPinterestBoards(userId);
  reloadVault(userId);
  reloadTemplates(userId);
  reloadLibraryFolders();
  reloadPlugs(userId);
  reloadCaptionStyles(userId);
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: this browser keeps the previous copy.
  }
}

/** `reads`, when given, gets each workspace's posts as read, for `writeLocal`. */
async function readLocal(userId: string, reads?: Map<string, CalendarRead>): Promise<Body> {
  const saved = readJson<{ active?: unknown; list?: unknown }>(`plan.video.workspaces.${userId}`);
  const list = Array.isArray(saved?.list) ? saved.list.map(asWorkspace).filter((row): row is Workspace => !!row) : [];
  const workspaces = list.length ? list : [personalWorkspace()];
  const active = typeof saved?.active === "string" && workspaces.some((row) => row.id === saved.active) ? saved.active : workspaces[0]!.id;
  const slices: Record<string, Slice> = {};
  for (const workspace of workspaces) slices[workspace.id] = await readSlice(userId, workspace.id, reads);
  return canonicalize({
    workspaces: { active, list: workspaces },
    timeZone: localStorage.getItem(timeZoneKey(userId)) || null,
    notifications: readNotes(userId),
    projectFolders: readArray(projectFoldersKey(userId)).filter(isProjectFolder),
    gradePresets: readArray(gradePresetsKey(userId)).filter(isGradePreset),
    workflows: readWorkflows(readArray(workflowsKey(userId))),
    streamChannels: readArray(streamChannelsKey(userId)).filter(isStreamChannel),
    clipWords: readArray(clipWordsKey(userId)).filter(isClipWord),
    chatCommands: readArray(chatCommandsKey(userId)).filter(isChatCommand),
    clipTemplates: readArray(clipTemplatesKey(userId)).filter(isClipTemplateRow),
    slices,
  });
}

/** `reads`, when given, gets the workspace's calendars as read, for `writeSlice`. */
export async function readSlice(userId: string, workspaceId: string, reads?: Map<string, CalendarRead>): Promise<Slice> {
  // Logins' tokens go to the publisher, never into the account's copy.
  const connections = shareableConnections(readArray(storageKeyFor("plan.video.connections", userId, workspaceId)));
  const groups = readArray(storageKeyFor("plan.video.groups", userId, workspaceId));
  const queue = readArray(storageKeyFor("plan.video.queue", userId, workspaceId));
  const boards = readArray(storageKeyFor("plan.video.pinterest-boards", userId, workspaceId)).filter(
    (name): name is string => typeof name === "string" && !!name,
  );
  const vault = readArray(storageKeyFor("plan.video.vault", userId, workspaceId));
  const signatureKey = storageKeyFor("plan.video.vault", userId, workspaceId).replace("plan.video.vault", "plan.video.signature");
  const signatureId = localStorage.getItem(signatureKey);
  const templates = readArray(storageKeyFor("plan.video.templates", userId, workspaceId));
  const plugs = readArray(storageKeyFor("plan.video.plugs", userId, workspaceId));
  const captionStyles = readArray(storageKeyFor("plan.video.caption-styles", userId, workspaceId));
  const calendar = await readCalendarSnapshot(userId, workspaceId);
  if (!calendar) throw new Error("Could not read posts");
  reads?.set(workspaceId, calendar.read);
  const posts = onePostsCalendar(calendar.calendars, []);
  const filing = readLibraryRows(userId, workspaceId);
  const files = new Map((await readLibrarySnapshot(userId, workspaceId)).map((item) => [item.id, item]));
  // A file is known here once it's on the account, or from the account when this browser's copy was cleared.
  const libraryTrash = filing.trash.map((row) => (row.kind === "media" && files.has(row.id) ? { ...row, item: files.get(row.id) } : row));
  for (const row of filing.trash) files.delete(row.id);
  return {
    connections,
    groups,
    queue,
    boards,
    vault,
    signatureId,
    templates,
    plugs,
    captionStyles,
    calendars: posts.calendars,
    library: [...files.values()],
    libraryFolders: filing.folders,
    libraryPlaces: filing.places,
    libraryTrash,
  };
}

/** One id, so two browsers don't each keep their own; its posts follow it (lib/post-sync.ts). */
export function onePostsCalendar(calendars: Calendar[], events: StoredEvent[]) {
  const only = calendars.length === 1 ? calendars[0] : undefined;
  if (!only || only.id === "posts" || only.name !== "Posts") return { calendars, events };
  return {
    calendars: [{ ...only, id: "posts" }],
    events: events.map((event) => (event.calendarId === only.id ? { ...event, calendarId: "posts" } : event)),
  };
}

function readNotes(userId: string): Notes {
  const parsed = readJson<Partial<Notes>>(`plan.video.notifications.${userId}`);
  const seen = parsed?.seen && typeof parsed.seen === "object" ? parsed.seen : {};
  return {
    read: strings(parsed?.read),
    cleared: strings(parsed?.cleared),
    seen: Object.fromEntries(Object.entries(seen).filter((entry): entry is [string, number] => typeof entry[1] === "number")),
  };
}

function readArray(key: string): unknown[] {
  const parsed = readJson<unknown>(key);
  return Array.isArray(parsed) ? parsed : [];
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/**
 * Per tab. Baselines saved before per-person posts databases would read a new, empty one as every post
 * deleted, so those are left behind.
 */
function baselineKey(userId: string) {
  return `plan.video.account-baseline-2.${userId}`;
}

function readBaseline(userId: string): Payload | null {
  try {
    return asPayload(JSON.parse(sessionStorage.getItem(baselineKey(userId)) ?? "null"));
  } catch {
    return null;
  }
}

function remember(userId: string, payload: Payload) {
  localRevision = payload.revision;
  try {
    sessionStorage.setItem(baselineKey(userId), JSON.stringify(payload));
  } catch {
    // The next visit merges without a baseline, which keeps both sides.
  }
}

function readWorkflows(rows: unknown[]): Workflow[] {
  return rows.map(readWorkflow).filter((row): row is Workflow => row !== null);
}

function strip(payload: Payload): Body {
  return {
    workspaces: payload.workspaces,
    timeZone: payload.timeZone,
    notifications: payload.notifications,
    projectFolders: payload.projectFolders,
    gradePresets: payload.gradePresets,
    workflows: payload.workflows,
    streamChannels: payload.streamChannels,
    clipWords: payload.clipWords,
    chatCommands: payload.chatCommands,
    clipTemplates: payload.clipTemplates,
    slices: payload.slices,
  };
}

function hasContent(body: Body): boolean {
  if (body.notifications.read.length || body.notifications.cleared.length) return true;
  if (body.projectFolders.length) return true;
  if (body.gradePresets.length) return true;
  if (body.workflows.length) return true;
  if (body.streamChannels.length) return true;
  if (body.clipWords.length) return true;
  if (body.chatCommands.length) return true;
  if (body.clipTemplates.length) return true;
  if (body.workspaces.list.length > 1) return true;
  if (body.workspaces.list.some((row) => !isAutomaticWorkspaceName(row.name) || row.members.length > 0)) return true;
  return Object.values(body.slices).some(sliceHasContent);
}

/** Beyond the calendar every workspace starts with. */
export function sliceHasContent(slice: Slice): boolean {
  return (
    slice.connections.length > 0 ||
    slice.groups.length > 0 ||
    slice.queue.length > 0 ||
    slice.boards.length > 0 ||
    slice.vault.length > 0 ||
    slice.templates.length > 0 ||
    slice.plugs.length > 0 ||
    slice.captionStyles.length > 0 ||
    slice.library.length > 0 ||
    FILING.some((list) => slice[list].length > 0) ||
    slice.calendars.some((calendar) => calendar.id !== "posts") ||
    !!slice.signatureId
  );
}

function unionBody(remote: Body, local: Body, known: Known | null, knownWorkspaces?: Record<string, string>): Body {
  // A workspace unchanged here since the account last had it takes the account's version, or stays deleted.
  const list = withAccountMembers(unionKnown(remote.workspaces.list, local.workspaces.list, knownWorkspaces), remote.workspaces.list, local.workspaces.list);
  const active = [local.workspaces.active, remote.workspaces.active, list[0]?.id].find((id) => list.some((row) => row.id === id)) ?? DEFAULT_WORKSPACE;
  return {
    workspaces: { active, list: list.length ? list : [personalWorkspace()] },
    timeZone: local.timeZone ?? remote.timeZone,
    notifications: mergeNotes(remote.notifications, local.notifications),
    projectFolders: unionById(remote.projectFolders, local.projectFolders),
    gradePresets: unionById(remote.gradePresets, local.gradePresets),
    workflows: unionById(remote.workflows, local.workflows),
    streamChannels: unionById(remote.streamChannels, local.streamChannels),
    clipWords: unionById(remote.clipWords, local.clipWords),
    chatCommands: unionById(remote.chatCommands, local.chatCommands),
    clipTemplates: unionById(remote.clipTemplates, local.clipTemplates),
    slices: unionSlices(remote, local, list, known),
  };
}

function mergeBody(base: Body, local: Body, remote: Body): Body {
  const list = withAccountMembers(mergeById(base.workspaces.list, local.workspaces.list, remote.workspaces.list), remote.workspaces.list, local.workspaces.list);
  const wanted = local.workspaces.active !== base.workspaces.active ? local.workspaces.active : remote.workspaces.active;
  const active = list.some((row) => row.id === wanted) ? wanted : (list[0]?.id ?? DEFAULT_WORKSPACE);
  const slices: Record<string, Slice> = {};
  for (const workspace of list) {
    const id = workspace.id;
    slices[id] = mergeSlice(base.slices[id] ?? emptySlice(), local.slices[id] ?? emptySlice(), remote.slices[id] ?? emptySlice());
  }
  return {
    workspaces: { active, list: list.length ? list : [personalWorkspace()] },
    timeZone: local.timeZone !== base.timeZone ? local.timeZone : remote.timeZone,
    notifications: mergeNotes(remote.notifications, local.notifications),
    projectFolders: mergeById(base.projectFolders, local.projectFolders, remote.projectFolders),
    gradePresets: mergeById(base.gradePresets, local.gradePresets, remote.gradePresets),
    workflows: mergeById(base.workflows, local.workflows, remote.workflows),
    streamChannels: mergeById(base.streamChannels, local.streamChannels, remote.streamChannels),
    clipWords: mergeById(base.clipWords, local.clipWords, remote.clipWords),
    chatCommands: mergeById(base.chatCommands, local.chatCommands, remote.chatCommands),
    clipTemplates: mergeById(base.clipTemplates, local.clipTemplates, remote.clipTemplates),
    slices,
  };
}

/**
 * Legacy invites from before the server handled them: a browser can only take them away, so a stale tab
 * can't put back someone the account no longer has.
 */
function withAccountMembers(list: Workspace[], remote: readonly Workspace[], local: readonly Workspace[]): Workspace[] {
  return list.map((row) => {
    const account = remote.find((other) => other.id === row.id)?.members ?? [];
    const here = local.find((other) => other.id === row.id);
    const members = here ? account.filter((member) => here.members.some((kept) => kept.email === member.email)) : account;
    return stable(members) === stable(row.members) ? row : { ...row, members };
  });
}

function unionSlices(remote: Body, local: Body, list: Workspace[], known: Known | null): Record<string, Slice> {
  const slices: Record<string, Slice> = {};
  for (const workspace of list) {
    const id = workspace.id;
    slices[id] = unionSlice(remote.slices[id] ?? emptySlice(), local.slices[id] ?? emptySlice(), known?.[id]);
  }
  return slices;
}

/**
 * For a copy with no shared base, as in a new tab. With `known`, a row unchanged here takes the account's version
 * and one deleted there stays deleted; without, this browser's wins. A row missing here is never deleted this way.
 */
export function unionSlice(remote: Slice, local: Slice, known?: KnownSlice): Slice {
  return {
    connections: unionKnown(idRows(remote.connections), idRows(local.connections), known?.connections),
    groups: unionKnown(idRows(remote.groups), idRows(local.groups), known?.groups),
    queue: unionKnown(idRows(remote.queue), idRows(local.queue), known?.queue),
    boards: mergeBoards(local.boards, remote.boards),
    vault: unionKnown(idRows(remote.vault), idRows(local.vault), known?.vault),
    signatureId: local.signatureId ?? remote.signatureId,
    templates: unionKnown(idRows(remote.templates), idRows(local.templates), known?.templates),
    plugs: unionKnown(idRows(remote.plugs), idRows(local.plugs), known?.plugs),
    captionStyles: unionKnown(idRows(remote.captionStyles), idRows(local.captionStyles), known?.captionStyles),
    calendars: unionKnown(remote.calendars, local.calendars, known?.calendars),
    library: unionKnown(remote.library, local.library, known?.library),
    libraryFolders: unionKnown(remote.libraryFolders, local.libraryFolders, known?.libraryFolders),
    libraryPlaces: unionKnown(remote.libraryPlaces, local.libraryPlaces, known?.libraryPlaces),
    libraryTrash: unionKnown(remote.libraryTrash, local.libraryTrash, known?.libraryTrash),
  };
}

function unionKnown<T extends { id: string }>(remote: readonly T[], local: readonly T[], known?: Record<string, string>): T[] {
  if (!known) return unionById(remote, local);
  const rows = new Map(remote.map((row) => [row.id, row]));
  for (const row of local) {
    const was = known[row.id];
    const changedHere = was === undefined || was !== fingerprint(row);
    // Unchanged here since the last copy both had: the account's, or its delete, is the newer.
    if (changedHere) rows.set(row.id, row);
  }
  return [...rows.values()];
}

// Row fingerprints of what this browser and the account last agreed on, shared by every tab:
// a new tab has no last copy of its own and merges against these.

const KNOWN_LISTS = ["connections", "groups", "queue", "vault", "templates", "plugs", "captionStyles", "calendars", "library", ...FILING] as const;

/** Kept for post-sync's first run (legacyKnownPosts). */
const LEGACY_LISTS = ["events", "media"] as const;

type KnownSlice = Partial<Record<(typeof KNOWN_LISTS)[number] | (typeof LEGACY_LISTS)[number], Record<string, string>>>;
type Known = Record<string, KnownSlice>;

const knownKey = (userId: string) => `plan.video.account-known.${userId}`;
/** Kept apart from the slices', whose keys are workspace ids. */
const knownWorkspacesKey = (userId: string) => `plan.video.account-known-workspaces.${userId}`;

/** FNV-1a of the row as stored. */
function fingerprint(row: unknown): string {
  const text = stable(row);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function rememberKnown(userId: string, body: Body) {
  const before = readKnown(userId);
  const known: Known = {};
  for (const [workspaceId, slice] of Object.entries(body.slices)) {
    const lists: KnownSlice = {};
    for (const list of LEGACY_LISTS) if (before?.[workspaceId]?.[list]) lists[list] = before[workspaceId][list];
    for (const list of KNOWN_LISTS) {
      // An older tab's copy that says nothing of the library leaves it unknown.
      if (slice[list] === UNKNOWN_LIBRARY || slice[list] === UNKNOWN_FILING) continue;
      lists[list] = Object.fromEntries(idRows<{ id: string }>(slice[list] as unknown[]).map((row) => [row.id, fingerprint(row)]));
    }
    known[workspaceId] = lists;
  }
  writeJson(knownKey(userId), known);
  writeJson(knownWorkspacesKey(userId), Object.fromEntries(body.workspaces.list.map((row) => [row.id, fingerprint(row)])));
}

function readKnown(userId: string): Known | null {
  const parsed = readJson<unknown>(knownKey(userId));
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Known) : null;
}

/** What post-sync's first run measures changes here against. */
export function legacyKnownPosts(userId: string, workspaceId: string): Record<string, string> | null {
  return readKnown(userId)?.[workspaceId]?.events ?? null;
}

export const legacyFingerprint = (event: StoredEvent) => fingerprint(event);

function readKnownWorkspaces(userId: string): Record<string, string> | undefined {
  const parsed = readJson<unknown>(knownWorkspacesKey(userId));
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, string>) : undefined;
}

export function mergeSlice(base: Slice, local: Slice, remote: Slice): Slice {
  return {
    connections: mergeById(idRows(base.connections), idRows(local.connections), idRows(remote.connections)),
    groups: mergeById(idRows(base.groups), idRows(local.groups), idRows(remote.groups)),
    queue: mergeById(idRows(base.queue), idRows(local.queue), idRows(remote.queue)),
    boards: stable(local.boards) !== stable(base.boards) ? local.boards : remote.boards,
    vault: mergeById(idRows(base.vault), idRows(local.vault), idRows(remote.vault)),
    signatureId: local.signatureId !== base.signatureId ? local.signatureId : remote.signatureId,
    templates: mergeById(idRows(base.templates), idRows(local.templates), idRows(remote.templates)),
    plugs: mergeById(idRows(base.plugs), idRows(local.plugs), idRows(remote.plugs)),
    captionStyles: mergeById(idRows(base.captionStyles), idRows(local.captionStyles), idRows(remote.captionStyles)),
    calendars: mergeById(base.calendars, local.calendars, remote.calendars),
    library: mergeById(base.library, local.library, remote.library),
    libraryFolders: mergeById(base.libraryFolders, local.libraryFolders, remote.libraryFolders),
    libraryPlaces: mergeById(base.libraryPlaces, local.libraryPlaces, remote.libraryPlaces),
    libraryTrash: mergeById(base.libraryTrash, local.libraryTrash, remote.libraryTrash),
  };
}

/** `local` wins when both have the id. */
function unionById<T extends { id: string }>(remote: readonly T[], local: readonly T[]): T[] {
  const map = new Map<string, T>();
  for (const item of remote) map.set(item.id, item);
  for (const item of local) map.set(item.id, item);
  return [...map.values()];
}

/**
 * Three-way merge: a row changed on one side takes that side's; changed on both keeps this browser's.
 * A delete sticks unless the other side edited that row.
 */
function mergeById<T extends { id: string }>(base: readonly T[], local: readonly T[], remote: readonly T[]): T[] {
  const baseBy = new Map(base.map((item) => [item.id, stable(item)]));
  const localBy = new Map(local.map((item) => [item.id, item]));
  const remoteBy = new Map(remote.map((item) => [item.id, item]));
  const ids = new Set([...baseBy.keys(), ...localBy.keys(), ...remoteBy.keys()]);
  const out: T[] = [];
  for (const id of ids) {
    const here = localBy.get(id);
    const there = remoteBy.get(id);
    const before = baseBy.get(id);
    const hereSame = !!here && before !== undefined && stable(here) === before;
    const thereSame = !!there && before !== undefined && stable(there) === before;
    if (here && there) {
      out.push(hereSame && !thereSame ? there : here);
      continue;
    }
    if (here) {
      if (hereSame) continue;
      out.push(here);
      continue;
    }
    if (there && !thereSame) out.push(there);
  }
  return out;
}

function mergeBoards(local: string[], remote: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of [...local, ...remote]) {
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out.slice(0, 8);
}

function mergeNotes(remote: Notes, local: Notes): Notes {
  const seen = { ...remote.seen };
  for (const [id, at] of Object.entries(local.seen)) seen[id] = Math.max(seen[id] ?? 0, at);
  return {
    read: [...new Set([...remote.read, ...local.read])],
    cleared: [...new Set([...remote.cleared, ...local.cleared])],
    seen,
  };
}

function idRows<T extends { id: string }>(rows: unknown[]): T[] {
  return rows.filter((row): row is T => !!row && typeof row === "object" && typeof (row as { id?: unknown }).id === "string");
}

export function emptySlice(): Slice {
  return { connections: [], groups: [], queue: [], boards: [], vault: [], signatureId: null, templates: [], plugs: [], captionStyles: [], calendars: [], library: [], libraryFolders: [], libraryPlaces: [], libraryTrash: [] };
}

function personalWorkspace(): Workspace {
  return newDefaultWorkspace(new Date(0).toISOString());
}

function asPayload(value: unknown): Payload | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<Payload>;
  if (typeof row.revision !== "string") return null;
  const workspaces = row.workspaces;
  const list = Array.isArray(workspaces?.list) ? workspaces.list.map(asWorkspace).filter((item): item is Workspace => !!item) : [];
  if (!list.length) return null;
  const active = typeof workspaces?.active === "string" && list.some((item) => item.id === workspaces.active) ? workspaces.active : list[0]!.id;
  const slices: Record<string, Slice> = {};
  const rawSlices = row.slices && typeof row.slices === "object" ? row.slices : {};
  for (const workspace of list) slices[workspace.id] = asSlice((rawSlices as Record<string, unknown>)[workspace.id]);
  return canonicalize({
    revision: row.revision,
    workspaces: { active, list },
    timeZone: typeof row.timeZone === "string" ? row.timeZone : null,
    notifications: asNotes(row.notifications),
    projectFolders: Array.isArray(row.projectFolders) ? row.projectFolders.filter(isProjectFolder) : UNKNOWN_FOLDERS,
    gradePresets: Array.isArray(row.gradePresets) ? row.gradePresets.filter(isGradePreset) : UNKNOWN_GRADES,
    workflows: Array.isArray(row.workflows) ? readWorkflows(row.workflows) : UNKNOWN_WORKFLOWS,
    streamChannels: Array.isArray(row.streamChannels) ? row.streamChannels.filter(isStreamChannel) : UNKNOWN_CHANNELS,
    clipWords: Array.isArray(row.clipWords) ? row.clipWords.filter(isClipWord) : UNKNOWN_CLIP_WORDS,
    chatCommands: Array.isArray(row.chatCommands) ? row.chatCommands.filter(isChatCommand) : UNKNOWN_CHAT_COMMANDS,
    clipTemplates: Array.isArray(row.clipTemplates) ? row.clipTemplates.filter(isClipTemplateRow) : UNKNOWN_CLIP_TEMPLATES,
    slices,
  });
}

/** Anything that doesn't hold up is left out. */
export function asSlice(value: unknown): Slice {
  const row = value && typeof value === "object" ? (value as Partial<Slice>) : {};
  return {
    connections: Array.isArray(row.connections) ? row.connections : [],
    groups: Array.isArray(row.groups) ? row.groups : [],
    queue: Array.isArray(row.queue) ? row.queue : [],
    boards: Array.isArray(row.boards) ? row.boards.filter((name): name is string => typeof name === "string") : [],
    vault: Array.isArray(row.vault) ? row.vault : [],
    signatureId: typeof row.signatureId === "string" ? row.signatureId : null,
    templates: Array.isArray(row.templates) ? row.templates : [],
    plugs: Array.isArray(row.plugs) ? row.plugs : [],
    captionStyles: Array.isArray(row.captionStyles) ? row.captionStyles : [],
    calendars: Array.isArray(row.calendars) ? row.calendars.filter(isCalendar) : [],
    library: Array.isArray(row.library) ? row.library.map(asLibraryItem).filter((item): item is LibraryItem => !!item) : UNKNOWN_LIBRARY,
    libraryFolders: Array.isArray(row.libraryFolders) ? row.libraryFolders.filter(isFolderRow) : UNKNOWN_FILING,
    libraryPlaces: Array.isArray(row.libraryPlaces) ? row.libraryPlaces.filter(isPlaceRow) : UNKNOWN_FILING,
    libraryTrash: Array.isArray(row.libraryTrash) ? row.libraryTrash.filter(isTrashRow) : UNKNOWN_FILING,
  };
}

const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

function asLibraryItem(value: unknown): LibraryItem | null {
  if (!value || typeof value !== "object") return null;
  const row = value as LibraryItem;
  const cloud = row.cloud;
  if (typeof row.id !== "string" || !cloud || typeof cloud.key !== "string") return null;
  // By its type first: an older tab writes back every kind it doesn't know as a video.
  const kind = typeof row.type === "string" && row.type.startsWith("audio/") ? "audio" : row.kind === "image" ? "image" : "video";
  return {
    id: row.id,
    name: typeof row.name === "string" && row.name ? row.name : { image: "picture.jpg", audio: "audio.mp3", video: "video.mp4" }[kind],
    kind,
    type: typeof row.type === "string" && row.type ? row.type : kind === "image" ? "image/jpeg" : "video/mp4",
    size: number(row.size),
    width: number(row.width),
    height: number(row.height),
    duration: number(row.duration),
    fingerprint: typeof row.fingerprint === "string" ? row.fingerprint : row.id,
    lastModified: number(row.lastModified),
    createdAt: typeof row.createdAt === "string" ? row.createdAt : new Date(0).toISOString(),
    uses: number(row.uses),
    lastUsedAt: typeof row.lastUsedAt === "string" ? row.lastUsedAt : null,
    cloud: { key: cloud.key, at: typeof cloud.at === "string" ? cloud.at : new Date(0).toISOString() },
    cloudPoster: true,
  };
}

function isCalendar(value: unknown): value is Calendar {
  if (!value || typeof value !== "object") return false;
  const row = value as Calendar;
  return typeof row.id === "string" && typeof row.name === "string" && typeof row.color === "string";
}

function asNotes(value: unknown): Notes {
  if (!value || typeof value !== "object") return EMPTY_NOTES;
  const row = value as Partial<Notes>;
  const seen = row.seen && typeof row.seen === "object" ? row.seen : {};
  return {
    read: strings(row.read),
    cleared: strings(row.cleared),
    seen: Object.fromEntries(Object.entries(seen).filter((entry): entry is [string, number] => typeof entry[1] === "number")),
  };
}

function asWorkspace(value: unknown): Workspace | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Workspace;
  if (typeof row.id !== "string" || typeof row.name !== "string" || !row.name) return null;
  const icon = asWorkspaceIcon(row.icon);
  const shape = asWorkspaceShape(row.shape);
  return {
    id: row.id,
    name: row.name,
    color: row.color || "sky",
    // Left out when unset, so a browser that never chose one writes the same row.
    ...(icon ? { icon } : {}),
    ...(shape ? { shape } : {}),
    createdAt: typeof row.createdAt === "string" ? row.createdAt : new Date(0).toISOString(),
    members: Array.isArray(row.members) ? row.members.filter(isMember) : [],
  };
}

function isMember(value: unknown): value is WorkspaceMember {
  if (!value || typeof value !== "object") return false;
  const row = value as WorkspaceMember;
  return typeof row.email === "string" && (row.role === "admin" || row.role === "member") && typeof row.invitedAt === "string";
}

/** Same rows in the same order on every browser, so a save doesn't bounce forever. */
function canonicalize<T extends Body | Payload>(body: T): T {
  const slices: Record<string, Slice> = {};
  for (const [id, slice] of Object.entries(body.slices)) slices[id] = canonicalSlice(slice);
  return {
    ...body,
    notifications: {
      read: body.notifications.read.slice().sort(),
      cleared: body.notifications.cleared.slice().sort(),
      seen: body.notifications.seen,
    },
    projectFolders: body.projectFolders === UNKNOWN_FOLDERS ? UNKNOWN_FOLDERS : byId(body.projectFolders),
    gradePresets: body.gradePresets === UNKNOWN_GRADES ? UNKNOWN_GRADES : byId(body.gradePresets),
    workflows: body.workflows === UNKNOWN_WORKFLOWS ? UNKNOWN_WORKFLOWS : byId(body.workflows),
    streamChannels: body.streamChannels === UNKNOWN_CHANNELS ? UNKNOWN_CHANNELS : byId(body.streamChannels),
    clipWords: body.clipWords === UNKNOWN_CLIP_WORDS ? UNKNOWN_CLIP_WORDS : byId(body.clipWords),
    chatCommands: body.chatCommands === UNKNOWN_CHAT_COMMANDS ? UNKNOWN_CHAT_COMMANDS : byId(body.chatCommands),
    clipTemplates: body.clipTemplates === UNKNOWN_CLIP_TEMPLATES ? UNKNOWN_CLIP_TEMPLATES : byId(body.clipTemplates),
    slices,
  };
}

export function canonicalSlice(slice: Slice): Slice {
  return {
    ...slice,
    connections: byId(idRows(slice.connections)),
    groups: byId(idRows(slice.groups)),
    queue: byId(idRows(slice.queue)),
    vault: byId(idRows(slice.vault)),
    templates: byId(idRows(slice.templates)),
    plugs: byId(idRows(slice.plugs)),
    captionStyles: byId(idRows(slice.captionStyles)),
    calendars: byId(slice.calendars),
    library: slice.library === UNKNOWN_LIBRARY ? UNKNOWN_LIBRARY : byId(slice.library),
    libraryFolders: slice.libraryFolders === UNKNOWN_FILING ? UNKNOWN_FILING : byId(slice.libraryFolders),
    libraryPlaces: slice.libraryPlaces === UNKNOWN_FILING ? UNKNOWN_FILING : byId(slice.libraryPlaces),
    libraryTrash: slice.libraryTrash === UNKNOWN_FILING ? UNKNOWN_FILING : byId(slice.libraryTrash),
  };
}

function byId<T extends { id: string }>(rows: readonly T[]): T[] {
  return rows.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
