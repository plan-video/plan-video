/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate, useSearchParams } from "@solidjs/router";
import ChevronsLeft from "lucide-solid/icons/chevrons-left";
import Menu from "lucide-solid/icons/menu";
import { For, Match, Show, Suspense, Switch, createEffect, createMemo, createRenderEffect, createResource, createSignal, lazy, on, onCleanup, onMount } from "solid-js";
import { toast } from "somoto";
import { DashboardSectionView } from "@/components/dashboard/section-view";

const DashboardHomeView = lazy(() => import("@/components/dashboard/home-view").then((module) => ({ default: module.DashboardHomeView })));
const DashboardCalendarView = lazy(() => import("@/components/calendar/calendar-view").then((module) => ({ default: module.DashboardCalendarView })));
const DashboardConnectionsView = lazy(() => import("@/components/dashboard/connections-view").then((module) => ({ default: module.DashboardConnectionsView })));
const DashboardAnalyticsView = lazy(() => import("@/components/dashboard/analytics-view").then((module) => ({ default: module.DashboardAnalyticsView })));
const DashboardClipsView = lazy(() => import("@/components/clips/clips-view").then((module) => ({ default: module.DashboardClipsView })));
const ClipStudioLists = lazy(() => import("@/components/clips/studio-sidebar").then((module) => ({ default: module.ClipStudioLists })));
const DashboardEmotesView = lazy(() => import("@/components/emotes/emote-maker").then((module) => ({ default: module.DashboardEmotesView })));
const DashboardVodsView = lazy(() => import("@/components/vods/vods-view").then((module) => ({ default: module.DashboardVodsView })));
const WhyNoClip = lazy(() => import("@/components/clips/why-no-clip").then((module) => ({ default: module.WhyNoClip })));
const DashboardPlugsView = lazy(() => import("@/components/dashboard/plugs-view").then((module) => ({ default: module.DashboardPlugsView })));
const DashboardPlugChannels = lazy(() => import("@/components/dashboard/plugs-view").then((module) => ({ default: module.DashboardPlugChannels })));
const DashboardAgentView = lazy(() => import("@/components/dashboard/agent-view").then((module) => ({ default: module.DashboardAgentView })));
const DashboardAssistantNewChat = lazy(() => import("@/components/dashboard/agent-view").then((module) => ({ default: module.DashboardAssistantNewChat })));
const DashboardAssistantChats = lazy(() => import("@/components/dashboard/agent-view").then((module) => ({ default: module.DashboardAssistantChats })));
const AssistantLauncher = lazy(() => import("@/components/dashboard/assistant-panel").then((module) => ({ default: module.AssistantLauncher })));
const DashboardLibraryView = lazy(() => import("@/components/dashboard/library-view").then((module) => ({ default: module.DashboardLibraryView })));
const LibraryTrash = lazy(() => import("@/components/dashboard/library-trash").then((module) => ({ default: module.LibraryTrash })));
const LibrarySidebar = lazy(() => import("@/components/dashboard/library-sidebar").then((module) => ({ default: module.LibrarySidebar })));
const DashboardNewPostView = lazy(() => import("@/components/dashboard/new-post-view").then((module) => ({ default: module.DashboardNewPostView })));
const DashboardBulkToolsView = lazy(() => import("@/components/dashboard/bulk-tools-view").then((module) => ({ default: module.DashboardBulkToolsView })));
const DashboardQueueView = lazy(() => import("@/components/dashboard/queue-view").then((module) => ({ default: module.DashboardQueueView })));
const DashboardAccountView = lazy(() => import("@/components/dashboard/account-view").then((module) => ({ default: module.DashboardAccountView })));
const DashboardEmailsView = lazy(() => import("@/components/dashboard/emails-view").then((module) => ({ default: module.DashboardEmailsView })));
const DashboardBillingView = lazy(() => import("@/components/dashboard/billing-view").then((module) => ({ default: module.DashboardBillingView })));
const DashboardHelpView = lazy(() => import("@/components/dashboard/help-view").then((module) => ({ default: module.DashboardHelpView })));
const DashboardMcpView = lazy(() => import("@/components/dashboard/mcp-view").then((module) => ({ default: module.DashboardMcpView })));
const DashboardProjectsView = lazy(() => import("@/components/dashboard/projects-view").then((module) => ({ default: module.DashboardProjectsView })));
const DashboardTrashView = lazy(() => import("@/components/dashboard/trash-view").then((module) => ({ default: module.DashboardTrashView })));
const DashboardSettingsView = lazy(() => import("@/components/dashboard/settings-view").then((module) => ({ default: module.DashboardSettingsView })));
const DashboardAdminView = lazy(() => import("@/components/dashboard/admin-view").then((module) => ({ default: module.DashboardAdminView })));
const DashboardUsageView = lazy(() => import("@/components/dashboard/usage-view").then((module) => ({ default: module.DashboardUsageView })));
const VodSettingsView = lazy(() => import("@/components/vods/vod-settings").then((module) => ({ default: module.VodSettingsView })));
const TwitchBotSettingsView = lazy(() => import("@/components/clips/twitch-bot").then((module) => ({ default: module.TwitchBotSettingsView })));
const DashboardStorageView = lazy(() => import("@/components/dashboard/storage-view").then((module) => ({ default: module.DashboardStorageView })));
const DashboardWorkspaceView = lazy(() => import("@/components/dashboard/workspace-view").then((module) => ({ default: module.DashboardWorkspaceView })));
const DashboardNotificationsView = lazy(() => import("@/components/dashboard/notifications-view").then((module) => ({ default: module.DashboardNotificationsView })));
const DashboardAnalyticsAccounts = lazy(() => import("@/components/dashboard/analytics-accounts").then((module) => ({ default: module.AnalyticsAccounts })));
const DashboardOnboardingView = lazy(() => import("@/components/dashboard/onboarding-view").then((module) => ({ default: module.DashboardOnboardingView })));
const DashboardCalendarSidebar = lazy(() => import("@/components/calendar/calendar-sidebar").then((module) => ({ default: module.CalendarSidebar })));
import { createNotifications, needsAttention } from "@/components/dashboard/notifications";
import {
  DashboardIconRailItem,
  DashboardSidebarItem,
  DashboardSidebarNav,
  DashboardSidebarSection,
  DashboardSidebarUser,
} from "@/components/dashboard/sidebar";
import { DashboardSidebarSearch } from "@/components/dashboard/sidebar-search";
import { DashboardSupportButton } from "@/components/dashboard/support-form";
import { DashboardPageHistory, useRecentlyViewed, type RecentProject } from "@/components/dashboard/page-history";
import { DashboardSidebarFolders } from "@/components/dashboard/sidebar-folders";
import { POSTED_FOLDER, filePostedProjects, loadProjectFolders, moveProjectsToFolder, offerStarterFolders, projectFolder } from "@/lib/project-folders";
import { PageSkeleton, skeletonFor } from "@/components/dashboard/page-skeleton";
import { playEnter, smoothly } from "@/lib/motion";
import { LibraryStorageMeter } from "@/components/dashboard/sidebar-usage";
import { accountSyncProblem } from "@/lib/account-sync";
import { waitForAccountSync } from "@/lib/account-sync-bus";
import { deleteExpired } from "@/lib/library-files";
import { libraryFolder } from "@/lib/library-folders";
import { loadMediaLibrary } from "@/lib/media-library";
import { loadTemplates } from "@/lib/post-templates";
import { teamSyncProblem } from "@/lib/team-sync";
import { loadVault } from "@/lib/vault";
import { allPosts, hydrateCalendar, loadError as calendarLoadError, loaded as calendarLoaded, setStatusFilter, statusFilter, waitingOf } from "@/components/calendar/store";
import { defaultCalendarView, isCalendarView } from "@/components/calendar/default-view";
import { loadOwnPreviews, ownPreviews, syncOwnPreviews } from "@/lib/post-previews";
import { useDeliveries } from "@/components/publish/deliveries";
import { hasFailed, isGoingOut } from "@/components/publish/publisher";
import { WorkspaceSwitcher } from "@/components/dashboard/workspace-switcher";
import { useAuth } from "@/context/auth";
import { finishOnboarding, onboardingDue, onboardingStep } from "@/lib/onboarding";
import { TEAM_LEVEL, refreshTeam, showInvite, teamInvites } from "@/lib/team";
import { beginSyncing } from "@/lib/sync-start";
import { activeWorkspaceId, firstNameFrom, loadWorkspaces, setWorkspaceOwnerName, sharedWorkspaces, switchWorkspace } from "@/lib/workspaces";
import { TeamInviteDialog } from "@/components/dashboard/team-invite";
import { fillMissingAvatars } from "@/lib/account-avatars";
import { loadSocialConnections, socialConnections } from "@/lib/social-connections";
import "@/lib/app-theme";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { dashboardRailLabels, dashboardSidebarHidden, dashboardTheme, setDashboardRailLabels, setDashboardSidebarHidden } from "@/lib/dashboard-theme";
import { analyticsSectionOf } from "@/components/dashboard/analytics-state";
import { parseTimestamp } from "@/components/dashboard/utils";
import { EditorOpening, createEditorOpening } from "@/components/dashboard/editor-opening";
import { DashboardProjectThumbnail, createNewProject } from "@/components/dashboard/shared";
import { CALENDAR_COLOR_PRESETS, colorHex } from "@/components/calendar/utils";
import { projectRoute, useReturnHere } from "@/hooks/use-project-route";
import { track } from "@/lib/analytics";
import { DashboardCrumbsProvider, DashboardPageHeader, DashboardSidebarStandInProvider, type DashboardCrumb } from "@/components/dashboard/page-header";
import { PlaneButton } from "@/components/dashboard/plane-button";
import { PlaneIcon, type PlaneIconName } from "@/components/dashboard/plane-icons";
import { listProjects, projectKey, projectsRevision, type ProjectInfo } from "@/projects";
import { cx } from "@/lib/cva";
import { isAdmin } from "@/lib/admin";
import { awaitingApproval, canApprove, loadWorkspaceRules } from "@/lib/approval-state";
import { intlLocale, msg, t } from "@/lib/i18n";
import { paidToolsLocked } from "@/lib/paid-tools";
import { isPhone } from "@/lib/phone";
import { planOfLevel } from "@/lib/plans";
import { loadStreamChannels } from "@/lib/stream-channels";

import { CLOSED_VIEWS, type DashboardView, type PostsTab } from "@/components/dashboard/types";
import { canEdit } from "@/components/unsupported-browser";
import { ALL_STREAMS, pageFilled, studioListName } from "@/components/clips/studio";
import { openReadyStream, readyStream, resumeScan, setStreamOpener } from "@/components/clips/scan-ready";
import { openVodNews, seenVodNews, setVodOpener, vodNews, watchVodNews } from "@/components/vods/vod-news";

const DASHBOARD_VIEWS: readonly DashboardView[] = [
  "home",
  "projects",
  "clips",
  "vods",
  "emotes",
  "vod-settings",
  "twitch-bot",
  "trash",
  "templates",
  "billing",
  "account",
  "emails",
  "settings",
  "storage",
  "usage",
  "mcp",
  "preferences",
  "help",
  "search",
  "notifications",
  "new-post",
  "bulk-tools",
  "queue",
  "calendar",
  "posts",
  "scheduled",
  "posted",
  "drafts",
  "approvals",
  "failed",
  "connections",
  "workspace",
  "analytics",
  "analytics-posts",
  "analytics-platforms",
  "analytics-times",
  "vault",
  "plugs",
  "media",
  "agent",
  "admin",
];

const SECTION_PAGES: Partial<Record<DashboardView, { description: string }>> = {
  search: {
    description: msg("Search across your projects and posts."),
  },
};

const POST_LISTS: Partial<Record<DashboardView, PostsTab>> = {
  posts: "all",
  scheduled: "scheduled",
  posted: "posted",
  drafts: "draft",
  approvals: "approval",
  failed: "failed",
};

/** The List view by status, as rivals list their queue, drafts and sent posts. */
const POST_PAGES: readonly { view: DashboardView; tab: PostsTab; label: string; icon: PlaneIconName }[] = [
  { view: "scheduled", tab: "scheduled", label: msg("Scheduled"), icon: "clock" },
  { view: "drafts", tab: "draft", label: msg("Drafts"), icon: "draft" },
  { view: "approvals", tab: "approval", label: msg("Needs approval"), icon: "inbox" },
  { view: "posted", tab: "posted", label: msg("Posted"), icon: "check" },
  { view: "failed", tab: "failed", label: msg("Failed"), icon: "alert" },
];

const SETTINGS_VIEWS: readonly DashboardView[] = [
  "account",
  "emails",
  "workspace",
  "connections",
  "twitch-bot",
  "vod-settings",
  "settings",
  "storage",
  "usage",
  "mcp",
  "billing",
  "help",
  "admin",
];

/** Pages that need an account; guest mode sends them to Preferences. */
const GUEST_HIDDEN: readonly DashboardView[] = ["account", "emails", "billing", "usage", "admin", "twitch-bot", "vod-settings"];

function parseView(value: string | string[] | undefined): DashboardView {
  const raw = Array.isArray(value) ? value[0] : value;
  return DASHBOARD_VIEWS.find((v) => v === raw) ?? "home";
}

function isSettingsView(view: DashboardView): boolean {
  return SETTINGS_VIEWS.includes(view);
}

type DashboardRail = "home" | "work" | "agent" | "clips" | "vods" | "library" | "analytics" | "plugs" | "settings";

const RAIL_LABELS: Record<DashboardRail, string> = {
  home: msg("Home"),
  work: msg({ message: "Schedule", context: "noun" }),
  agent: msg("Assistant"),
  clips: "Clip Studio",
  vods: "VOD Studio",
  library: msg("Library"),
  analytics: msg("Analytics"),
  plugs: msg("Plugs"),
  settings: msg("Settings"),
};

const RAIL_HOME: Record<DashboardRail, DashboardView> = {
  home: "home",
  work: "calendar",
  agent: "agent",
  clips: "clips",
  vods: "vods",
  library: "media",
  analytics: "analytics",
  plugs: "plugs",
  settings: "account",
};

const PAGES: Partial<Record<DashboardView, { label: string; icon: PlaneIconName }>> = {
  home: { label: msg("Home"), icon: "home" },
  calendar: { label: msg("Calendar"), icon: "calendar" },
  notifications: { label: msg("Inbox"), icon: "inbox" },
  "new-post": { label: msg("New post"), icon: "draft" },
  "bulk-tools": { label: msg("Bulk tools"), icon: "layers" },
  queue: { label: msg("Auto-schedule"), icon: "queue" },
  agent: { label: msg("Assistant"), icon: "agent" },
  projects: { label: msg("Projects"), icon: "project" },
  clips: { label: "Clip Studio", icon: "clips" },
  vods: { label: "VOD Studio", icon: "vods" },
  emotes: { label: msg("Emote Maker"), icon: "emote" },
  trash: { label: msg("Trash"), icon: "trash" },
  media: { label: msg("My files"), icon: "library" },
  templates: { label: msg("Templates"), icon: "template" },
  vault: { label: msg({ message: "Captions", context: "posts' text, not video subtitles" }), icon: "text" },
  plugs: { label: msg("Plugs"), icon: "plug" },
  analytics: { label: msg("Overview"), icon: "analytics" },
  "analytics-posts": { label: msg("Posts"), icon: "video-file" },
  "analytics-platforms": { label: msg("Platforms"), icon: "layers" },
  "analytics-times": { label: msg("Best times"), icon: "clock" },
  account: { label: msg("Profile"), icon: "user-circle" },
  emails: { label: msg("Emails"), icon: "mail" },
  settings: { label: msg("Preferences"), icon: "preferences" },
  connections: { label: msg("Connections"), icon: "link" },
  "twitch-bot": { label: msg("Twitch bot"), icon: "clips" },
  "vod-settings": { label: "VOD Studio", icon: "vods" },
  workspace: { label: msg("General"), icon: "workspace" },
  storage: { label: msg("Storage"), icon: "archive" },
  usage: { label: msg("Usage"), icon: "gauge" },
  mcp: { label: "MCP & CLI", icon: "ai" },
  billing: { label: msg("Billing"), icon: "credit-card" },
  help: { label: msg("Help"), icon: "info" },
  admin: { label: msg("Admin"), icon: "analytics" },
  search: { label: msg("Search"), icon: "search" },
};

/** Names that stand on their own, for lists without the section around them. */
const PAGE_TITLES: Partial<Record<DashboardView, string>> = {
  analytics: msg("Analytics"),
  "analytics-posts": msg("Post analytics"),
  "analytics-platforms": msg("Platform analytics"),
  "analytics-times": msg("Best times to post"),
  workspace: msg("Workspace"),
};

function pageTitled(view: DashboardView) {
  const page = pageOf(view);
  return { ...page, label: PAGE_TITLES[view] ?? page.label };
}

function pageOf(view: DashboardView) {
  if (POST_LISTS[view]) return PAGES.calendar!;
  return PAGES[view] ?? { label: "plan.video", icon: "home" as const };
}

const OWN_HEADER = new Set<DashboardView>([
  "home",
  "calendar",
  "posts",
  "scheduled",
  "posted",
  "drafts",
  "approvals",
  "failed",
  "notifications",
  "new-post",
  "bulk-tools",
  "queue",
  "projects",
  "clips",
  "vods",
  "emotes",
  "vod-settings",
  "trash",
  "media",
  "templates",
  "vault",
  "analytics",
  "analytics-posts",
  "analytics-platforms",
  "analytics-times",
  "billing",
]);

function projectColor(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
  return CALENDAR_COLOR_PRESETS[hash % CALENDAR_COLOR_PRESETS.length]!;
}

function ProjectMark(props: { name: string; dir: string; cover: Blob | null }) {
  const color = () => colorHex(projectColor(props.name));
  return (
    <span
      aria-hidden="true"
      class="relative grid size-5 shrink-0 place-items-center overflow-hidden rounded-md text-xxs font-medium leading-none ring-1 ring-inset ring-(--plane-border-subtle-1)"
      style={{ color: color(), "background-color": `color-mix(in srgb, ${color()} 16%, transparent)` }}
    >
      {[...props.name.trim()][0]?.toUpperCase() ?? "P"}
      <DashboardProjectThumbnail cover={props.cover} cacheKey={props.dir} />
    </span>
  );
}

function railFor(view: DashboardView): DashboardRail {
  if (view === "home" || view === "emotes") return "home";
  if (isSettingsView(view)) return "settings";
  if (view === "agent") return "agent";
  if (view === "clips" || view === "projects" || view === "trash") return "clips";
  if (view === "vods") return "vods";
  if (view === "media" || view === "templates" || view === "vault") return "library";
  if (analyticsSectionOf(view)) return "analytics";
  if (view === "plugs") return "plugs";
  return "work";
}

export function DashboardPage() {
  const [params, setParams] = useSearchParams();
  const auth = useAuth();

  createEffect(() => {
    const user = auth.user();
    const userId = user?.id;
    // A first workspace still named after its owner is renamed "Personal".
    if (user) setWorkspaceOwnerName(user.id, firstNameFrom(user.user_metadata));
    loadWorkspaces(auth.ownerId());
    beginSyncing(userId);
  });

  createEffect(() => {
    const raw = Array.isArray(params.invite) ? params.invite[0] : params.invite;
    if (!raw || !auth.user()?.id) return;
    setParams({ invite: undefined }, { replace: true });
    void refreshTeam().then(() => {
      if (teamInvites().some((invite) => invite.id === raw)) return showInvite(raw);
      const joined = sharedWorkspaces().find((workspace) => workspace.membership === raw);
      if (joined) return switchWorkspace(joined.id);
      toast.error(t("This invite isn't open"), {
        description: t("It may have been taken back, or it's for another email. Sign in with the email it was sent to."),
      });
    });
  });

  createEffect(() => {
    const userId = auth.user()?.id;
    if (!userId) return;
    loadSocialConnections(userId);
    fillMissingAvatars(userId, socialConnections());
  });

  onMount(() => {
    const previous = document.title;
    document.title = "plan.video";
    onCleanup(() => {
      document.title = previous;
    });
  });

  const view = (): DashboardView => parseView(params.dashboard);
  const setView = (next: DashboardView, options?: { replace: boolean }) => {
    // From a status page, Calendar shows every post again rather than the month with that status alone.
    if (next === "calendar" && (listTab() ?? "all") !== "all") setStatusFilter("all");
    setParams({ dashboard: next, date: undefined, time: undefined, view: undefined, back: undefined, folder: undefined, from: undefined, type: undefined }, options);
  };
  const openFolder = () => (view() === "projects" && typeof params.folder === "string" ? projectFolder(params.folder) : undefined);
  const showFolder = (id: string | undefined, options?: { replace: boolean }) => setParams({ dashboard: "projects", folder: id, from: undefined }, options);

  // Projects and their folders belong to a person, not a workspace.
  createEffect(() => loadProjectFolders(auth.user()?.id));

  createEffect(() => {
    const tab = POST_LISTS[view()];
    if (!tab) return;
    setStatusFilter(tab);
    setParams({ dashboard: "calendar", view: "list", time: undefined }, { replace: true });
  });

  // Captions and templates had pages of their own before they became files in the Library.
  createEffect(() => {
    const type = view() === "vault" ? "text" : view() === "templates" ? "template" : undefined;
    if (type) setParams({ dashboard: "media", folder: undefined, type }, { replace: true });
  });

  const openProfile = () => setView("account");
  const [admin] = createResource(() => (!auth.isGuest() && auth.user()?.id) || undefined, () => isAdmin());

  /** Read now: the invite effect takes it off the address. Someone joining a team has that team's accounts already. */
  const cameByInvite = !!params.invite;
  /**
   * Read now too: Clip Studio takes these off the address. A stream link pasted on the homepage goes to its clips first,
   * as does a stream paid for at Checkout; the guide waits for the next visit.
   */
  const cameWithLink = typeof params.link === "string" || (params.dashboard === "clips" && params.checkout === "success");
  const onboarding = () => {
    const user = auth.user();
    if (!user || auth.isGuest() || cameWithLink) return false;
    if (onboardingStep(user.id)) return true;
    return !cameByInvite && !sharedWorkspaces().length && !teamInvites().length && onboardingDue(user);
  };
  const leaveOnboarding = (next?: DashboardView) =>
    smoothly(async () => {
      if (next) {
        setView(next);
        // The router commits a moment later: closing first would show the page they were on.
        await new Promise((done) => setTimeout(done));
      }
      const id = auth.user()?.id;
      if (id) finishOnboarding(id);
    });

  onMount(() => void hydrateCalendar());

  createEffect(() => {
    if (auth.isGuest() && GUEST_HIDDEN.includes(view())) setView("settings", { replace: true });
  });

  createEffect(() => {
    if (CLOSED_VIEWS.includes(view())) setView(RAIL_HOME.work, { replace: true });
  });

  useDeliveries(() => auth.user()?.id);

  createEffect(on([() => auth.user()?.id, activeWorkspaceId], () => void loadOwnPreviews()));
  createEffect(
    on([() => (auth.isGuest() ? undefined : auth.user()?.id), activeWorkspaceId, () => auth.accessLevel() >= TEAM_LEVEL], ([id, , team]) => void loadWorkspaceRules(id, team)),
  );
  let previewSync: ReturnType<typeof setTimeout> | undefined;
  createEffect(
    on([allPosts, calendarLoaded, ownPreviews], () => {
      if (!calendarLoaded() || !ownPreviews().length) return;
      clearTimeout(previewSync);
      // Read again when it fires: a workspace switch or failed load in between leaves no posts, which reads as all deleted.
      previewSync = setTimeout(() => {
        if (calendarLoaded() && !calendarLoadError()) void syncOwnPreviews(allPosts());
      }, 1500);
    }),
  );
  onCleanup(() => clearTimeout(previewSync));
  const failedCount = () => allPosts().filter((post) => hasFailed(post) && !isGoingOut(post)).length;
  const sendingBadge = () => (allPosts().some((post) => isGoingOut(post) && !waitingOf(post)) ? t("Sending") : undefined);
  const approvalCount = () => allPosts().filter(awaitingApproval).length;
  const countOf = (tab: PostsTab) => {
    if (tab === "failed") return failedCount();
    if (tab === "approval") return approvalCount();
    if (tab === "posted" || tab === "all") return 0;
    return allPosts().filter((post) => post.status === tab).length;
  };

  createEffect(() => {
    if (rail() !== "library") return;
    const userId = auth.ownerId();
    void loadMediaLibrary();
    loadTemplates(userId);
    loadVault(userId);
  });
  // Once the account's copy is in: another browser may have taken something back out of the Trash.
  createEffect(
    on([() => rail() === "library", activeWorkspaceId], async ([open, workspace]) => {
      if (!open) return;
      await waitForAccountSync();
      await loadMediaLibrary();
      if (accountSyncProblem() || teamSyncProblem() || activeWorkspaceId() !== workspace) return;
      await deleteExpired();
    }),
  );
  const countBadge = (count: number) => (count ? count.toLocaleString(intlLocale()) : undefined);

  let pageBox: HTMLDivElement | undefined;
  // The top bar is the same on every page, so only what's under it comes in.
  const enterPage = () => {
    const bar = pageBox?.querySelector("header");
    for (const part of bar ? [...bar.parentElement!.children].filter((child) => child !== bar) : [pageBox]) playEnter(part);
  };
  createEffect(on(view, enterPage, { defer: true }));

  const [drawerOpen, setDrawerOpen] = createSignal(false);
  const railLabels = () => isPhone() || dashboardRailLabels();
  // Free users reach the plans from every page; Home and Clip Studio hide the sidebar and its plan row.
  const upgradeInRail = () => !auth.isGuest() && !auth.isPro();
  createEffect(on(() => [params.dashboard, params.folder, params.view], () => setDrawerOpen(false), { defer: true }));

  const notifications = createNotifications(setView);
  const unreadNotices = () => notifications.unread().length;

  // A stream scan runs on the server; its clips come in wherever the person is.
  setStreamOpener((id) => setParams({ dashboard: "clips", vod: id, clip: undefined }));
  createEffect(() => {
    if (!auth.isGuest() && !CLOSED_VIEWS.includes("clips")) void resumeScan(auth.user()?.id);
  });

  const workspaceSwitcher = () => <WorkspaceSwitcher onSettings={() => setView("workspace")} />;

  const rail = () => railFor(view());

  // VOD Studio's streams are heard and its parts cut on the server; their news comes wherever the person is.
  setVodOpener((place) => (place ? setParams({ dashboard: "vods", channel: place.channel, stream: place.vod, tab: undefined, cut: undefined }) : openRail("vods")));
  createEffect(
    on(
      () => (auth.isGuest() || CLOSED_VIEWS.includes("vods") ? undefined : auth.user()?.id),
      (id) => {
        if (id) onCleanup(watchVodNews(id, () => rail() === "vods"));
      },
    ),
  );
  createEffect(() => {
    if (rail() === "vods") seenVodNews();
  });
  const wholePage = () => (view() === "clips" && (isPhone() || pageFilled())) || rail() === "vods" || rail() === "home" || ((view() === "new-post" || view() === "vod-settings") && params.thumbnail === "edit");
  const sidebarHidden = () => !wholePage() && !isPhone() && dashboardSidebarHidden();
  const openRail = (next: DashboardRail) => {
    if (next === rail() && sidebarHidden()) setDashboardSidebarHidden(false);
    if (next === "settings" && isSettingsView(view())) return;
    setView(next === "settings" && auth.isGuest() ? "settings" : RAIL_HOME[next]);
  };
  /** Clip Studio without a stream or clip open: Projects, or one of its lists. */
  const openStudio = (list?: string) => setParams({ dashboard: list ? "clips" : "projects", from: list, vod: undefined, clip: undefined, folder: undefined, view: undefined, date: undefined, time: undefined });
  const openClips = () => {
    if (rail() === "clips" && sidebarHidden()) setDashboardSidebarHidden(false);
    if (isPhone()) return openRail("clips");
    openStudio(ALL_STREAMS);
  };
  const studioList = () => (view() === "clips" ? (typeof params.from === "string" ? params.from : ALL_STREAMS) : undefined);
  const onCalendar = () => view() === "calendar" || !!POST_LISTS[view()];
  // The URL leaves out the view picked in Preferences, so the list may be shown with no `view` param.
  const listTab = (): PostsTab | undefined => {
    const tab = POST_LISTS[view()];
    if (tab) return tab;
    if (view() !== "calendar") return undefined;
    const raw = typeof params.view === "string" ? params.view : undefined;
    return isPhone() || (isCalendarView(raw) ? raw : defaultCalendarView()) === "list" ? statusFilter() : undefined;
  };
  const onCalendarHome = () => onCalendar() && (listTab() ?? "all") === "all";

  const skeletonKind = () => skeletonFor(view(), typeof params.view === "string" ? params.view : undefined, typeof params.vod === "string" ? params.vod : undefined, typeof params.stream === "string" ? params.stream : undefined, params.tab === "thumbnails" && typeof params.design === "string" ? params.design : undefined, typeof params.tab === "string" ? params.tab : undefined);
  /** An open stream, whose bar is the top of the picture's panel. */
  const onStream = () => skeletonKind() === "clip-stream" || skeletonKind() === "vod-stream";
  createEffect(() => loadStreamChannels(auth.user()?.id));
  const crumbs = (): DashboardCrumb[] => {
    const page = pageOf(view());
    if (view() === "clips" && !isPhone() && typeof params.vod !== "string") return [{ label: studioListName(studioList()) }];
    if (view() === "media" && params.folder === "starred") return [{ label: t("Starred"), icon: "star" }];
    if (view() === "media" && params.folder === "trash") return [{ label: t("Trash"), icon: "trash" }];
    const shelf = view() === "media" && typeof params.folder === "string" ? libraryFolder(params.folder) : undefined;
    if (shelf) return [{ label: t(page.label), icon: page.icon, onClick: () => setView("media") }, { label: shelf.name, icon: "folder" }];
    const folder = openFolder();
    if (folder) return [{ label: t(page.label), icon: page.icon, onClick: () => showFolder(undefined) }, { label: folder.name, icon: "folder" }];
    return [{ label: t(page.label), icon: page.icon }];
  };

  // Menus and dialogs mount on <body>, so the theme goes on <html>, before first paint so light never flashes dark.
  const root = document.documentElement;
  root.classList.add("dashboard-theme");
  createRenderEffect(() => {
    root.dataset.dashboardTheme = dashboardTheme();
  });
  onCleanup(() => {
    root.classList.remove("dashboard-theme");
    delete root.dataset.dashboardTheme;
  });

  const navigate = useNavigate();
  const returnHere = useReturnHere();
  // A signal, not a resource: a refetching resource here would hold the router's transition to the editor,
  // which then mounts while still off the page.
  const [projectList, setProjectList] = createSignal<Awaited<ReturnType<typeof listProjects>>>([]);
  createEffect(
    on(projectsRevision, () => {
      let current = true;
      onCleanup(() => {
        current = false;
      });
      listProjects()
        .then((list) => current && setProjectList(list))
        .catch(() => current && setProjectList([]));
    }),
  );
  const projectKeys = createMemo(() => new Set(projectList().flatMap((project) => (project.trashedAt ? [] : projectKey(project)))));
  createEffect(() => offerStarterFolders(projectKeys().size > 0));
  createEffect(() => calendarLoaded() && filePostedProjects(allPosts(), projectKeys()));
  const sidebarProjects = () =>
    projectList()
      .filter((project) => !project.trashedAt)
      .sort((a, b) => parseTimestamp(b.lastOpenedAt) - parseTimestamp(a.lastOpenedAt))
      .slice(0, 6);

  const recentProjects = (): RecentProject[] =>
    sidebarProjects().map((project) => ({
      key: projectKey(project),
      label: project.displayName,
      openedAt: parseTimestamp(project.lastOpenedAt),
      mark: () => <ProjectMark name={project.displayName} dir={project.dir} cover={project.cover} />,
      open: () => openListedProject(project),
    }));

  const recentlyViewed = useRecentlyViewed({
    get current() {
      return view();
    },
    get guest() {
      return auth.isGuest();
    },
    get projects() {
      return recentProjects();
    },
    hidden: (page) => !DASHBOARD_VIEWS.includes(page) || !!POST_LISTS[page] || (page === "admin" && !admin()) || CLOSED_VIEWS.includes(page) || (auth.isGuest() && GUEST_HIDDEN.includes(page)),
    pageOf: pageTitled,
    onOpen: (page) => setView(page),
  });

  // A clip opens the editor from a screen of its own.
  const [openingEditor, setOpeningEditor] = createEditorOpening(() => view() === "clips");
  const openListedProject = (project: ProjectInfo) => {
    setOpeningEditor(true);
    track("project_opened");
    navigate(projectRoute(projectKey(project)), { state: returnHere() });
  };
  const createFromSidebar = async () => {
    if (openingEditor()) return;
    // Clip Studio has a small editor for the browsers the full one refuses.
    if (!canEdit() && !CLOSED_VIEWS.includes("clips")) return void setParams({ dashboard: "clips", start: "project", from: undefined, vod: undefined, clip: undefined, folder: undefined });
    setOpeningEditor(true);
    try {
      const project = await createNewProject();
      if (!project) return void setOpeningEditor(false);
      const folder = openFolder();
      if (folder && folder.id !== POSTED_FOLDER) moveProjectsToFolder([projectKey(project)], folder.id);
      openListedProject(project);
    } catch (error) {
      setOpeningEditor(false);
      toast.error(t("Failed to create project"), { description: (error as Error).message });
    }
  };

  /** The sidebar's main button; quiet where the page has a blue one of its own. */
  const sidebarAction = () => {
    if (rail() === "work") return { icon: "edit" as const, label: t("New post"), quiet: view() === "new-post" || view() === "bulk-tools", run: () => setView("new-post") };
    if (rail() === "clips") return { icon: "plus" as const, label: t("New project"), quiet: view() === "clips", run: () => void createFromSidebar() };
  };

  /** Everything that moves when the sidebar hides or shows shares this timing, so it moves as one piece. */
  const SIDEBAR_MOTION = "md:duration-300 md:ease-[cubic-bezier(0.32,0.72,0,1)] md:motion-reduce:transition-none";

  const SidebarToggle = (props: { label: string; hidden?: boolean; class?: string; onClick(): void }) => (
    <Tooltip placement="bottom" openDelay={120}>
      <TooltipTrigger
        as="button"
        type="button"
        aria-label={props.label}
        class={cx("group/toggle grid size-7 shrink-0 place-items-center rounded-md text-(--plane-text-tertiary) outline-none press hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring max-md:hidden", props.class)}
        onClick={props.onClick}
      >
        {/* Lucide's panel-left; pointing at it brings in the arrow of its panel-left-close or -open. */}
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="size-4">
          <rect width="18" height="18" x="3" y="3" rx="2" />
          <path d="M9 3v18" />
          <path
            d={props.hidden ? "m14 9 3 3-3 3" : "m16 15-3-3 3-3"}
            class={cx(
              "opacity-0 transition-[translate,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover/toggle:translate-x-0 group-hover/toggle:opacity-100 group-focus-visible/toggle:translate-x-0 group-focus-visible/toggle:opacity-100 motion-reduce:transition-none",
              props.hidden ? "-translate-x-[4px]" : "translate-x-[4px]",
            )}
          />
        </svg>
      </TooltipTrigger>
      <TooltipContent>{props.label}</TooltipContent>
    </Tooltip>
  );

  const sidebarStandIn = {
    start: () => (
      // Closed, it takes back the header's gap too, so the title starts where it always did.
      <div
        class={cx("shrink-0 transition-[width,margin,opacity,visibility] max-md:hidden", SIDEBAR_MOTION, wholePage() && "hidden", sidebarHidden() ? "w-7" : "invisible -mr-3 w-0 opacity-0")}
      >
        <SidebarToggle hidden label={t("Show sidebar")} onClick={() => setDashboardSidebarHidden(false)} />
      </div>
    ),
    end: () => (
      <Show when={!wholePage() && !isPhone() && !sidebarAction()?.quiet && sidebarAction()}>
        {(action) => (
          <div class={cx("grid shrink-0 transition-[grid-template-columns,margin,opacity,visibility]", SIDEBAR_MOTION, sidebarHidden() ? "grid-cols-[1fr]" : "invisible -ml-2 grid-cols-[0fr] opacity-0")}>
            <div class="flex min-w-0">
              <PlaneButton size="lg" class="shrink-0 gap-1.5" onClick={() => action().run()}>
                <PlaneIcon name={action().icon} class="size-3.5" />
                {action().label}
              </PlaneButton>
            </div>
          </div>
        )}
      </Show>
    ),
  };

  const PageLink = (props: { view: DashboardView; badge?: string; badgeAlert?: boolean; count?: number }) => (
    <DashboardSidebarItem
      active={props.view === "calendar" ? onCalendarHome() : view() === props.view}
      onClick={() => setView(props.view)}
      icon={pageOf(props.view).icon}
      label={t(pageOf(props.view).label)}
      badge={props.badge}
      badgeAlert={props.badgeAlert}
      count={props.count}
    />
  );

  const shell = () => (
    <div
      class={cx("dashboard-shell flex w-full min-h-0 flex-col overflow-hidden", auth.isGuest() ? "h-full" : "h-dvh")}
      // Wide enough that the longest name (Polish "Harmonogram") stays inside its tile.
      style={{ "--rail-width": dashboardRailLabels() ? "5.25rem" : "3.25rem" }}
    >
      <header class="relative z-[27] flex min-h-10 w-full shrink-0 items-center bg-(--plane-canvas) px-3.5 max-md:h-12 max-md:gap-1 max-md:bg-(--plane-surface-1) max-md:px-2">
        <button
          type="button"
          aria-label={t("Menu")}
          aria-expanded={drawerOpen()}
          class={cx("size-9 shrink-0 place-items-center rounded-md text-(--plane-text-secondary) outline-none press focus-ring md:hidden", wholePage() ? "hidden" : "grid")}
          onClick={() => setDrawerOpen((open) => !open)}
        >
          <Show when={drawerOpen()} fallback={<Menu class="size-5" />}>
            <PlaneIcon name="close" class="size-5" />
          </Show>
        </button>
        <div class="flex min-w-0 flex-1 shrink-0">
          {/* On the rail's centre line: half the rail, less the header's 14px, the switcher's 4px and half the 28px badge. */}
          <div class="ml-[calc(var(--rail-width)/2-2rem)] flex min-w-0 max-md:ml-0">
            {workspaceSwitcher()}
          </div>
        </div>
        {/* The spacer mirrors the history buttons, so the search stays centred on the page. */}
        <div class="flex shrink-0 items-center gap-2">
          <div class="contents max-md:hidden">
            <DashboardPageHistory />
          </div>
          <DashboardSidebarSearch placeholder={t("Search")} recent={recentlyViewed()} onNavigate={setView} />
          <div aria-hidden="true" class="w-14.5 max-md:hidden" />
        </div>
        <div class="flex shrink-0 items-center justify-end gap-1 md:flex-1">
          <div class="contents max-md:hidden">
            <DashboardSupportButton />
          </div>
          {/* A guest's way to an account is on guest mode's frame instead. */}
          <Show when={!auth.isGuest()}>
            <DashboardIconRailItem
              icon="inbox"
              label={unreadNotices() ? t("{count, plural, other {Inbox, # unread}}", { count: unreadNotices() }) : t("Inbox")}
              showLabel={false}
              active={view() === "notifications"}
              onClick={() => setView("notifications")}
            >
              <Show when={unreadNotices() > 0}>
                <span
                  aria-hidden="true"
                  class="absolute right-1.5 top-1.5 size-2 rounded-full ring-2 ring-(--plane-canvas)"
                  classList={{
                    "bg-(--plane-danger-text)": notifications.unread().some(needsAttention),
                    "bg-(--plane-accent-primary)": !notifications.unread().some(needsAttention),
                  }}
                />
              </Show>
            </DashboardIconRailItem>
            <DashboardSidebarUser onClick={openProfile} onConnections={() => setView("connections")} onBilling={() => setView("billing")} onSupport={() => setView("help")} />
          </Show>
        </div>
      </header>

      <div class="relative flex min-h-0 flex-1 overflow-hidden max-md:flex-col-reverse">
        <nav
          aria-label={t("Apps")}
          class={cx(
            "group/rail z-[26] flex h-full w-(--rail-width) shrink-0 flex-col gap-2 bg-(--plane-canvas) px-2 pt-2 pb-2 [@media(max-height:760px)]:gap-0.5 max-md:h-15 max-md:w-full max-md:flex-row max-md:gap-0 max-md:border-t max-md:border-(--plane-border-subtle) max-md:bg-(--plane-surface-1) max-md:p-0 max-md:*:min-w-0 max-md:*:flex-1 max-md:*:gap-1 max-md:px-1",
            // Composing a post and editing a clip take the whole phone screen; both have their own way back.
            (view() === "new-post" || (view() === "clips" && typeof params.clip === "string")) && "max-md:hidden",
          )}
        >
          <DashboardIconRailItem showLabel={railLabels()} rail active={rail() === "home"} onClick={() => openRail("home")} icon="home" label={t(RAIL_LABELS.home)} />
          <DashboardIconRailItem showLabel={railLabels()} rail active={rail() === "work"} onClick={() => openRail("work")} icon="calendar" label={t(RAIL_LABELS.work)} />
          <Show when={!CLOSED_VIEWS.includes("clips")}>
            <DashboardIconRailItem showLabel={railLabels()} rail active={rail() === "clips"} onClick={() => (readyStream() ? openReadyStream(readyStream()!) : openClips())} icon="clips" label="Clip Studio">
              <Show when={readyStream()}>
                <span aria-hidden="true" class="absolute right-0.5 top-0.5 size-2 rounded-full bg-(--plane-accent-primary) ring-2 ring-(--plane-canvas)" />
              </Show>
            </DashboardIconRailItem>
          </Show>
          {/* Phones open VOD Studio from search; seven tabs don't fit the bar. */}
          <Show when={!CLOSED_VIEWS.includes("vods")}>
            <div class="contents max-md:hidden">
              <DashboardIconRailItem showLabel={railLabels()} rail active={rail() === "vods"} onClick={() => openVodNews(vodNews())} icon="vods" label="VOD Studio">
                <Show when={vodNews()}>
                  <span aria-hidden="true" class="absolute right-0.5 top-0.5 size-2 rounded-full bg-(--plane-accent-primary) ring-2 ring-(--plane-canvas)" />
                </Show>
              </DashboardIconRailItem>
            </div>
          </Show>
          <DashboardIconRailItem showLabel={railLabels()} rail active={rail() === "library"} onClick={() => openRail("library")} icon="library" label={t("Library")} />
          <DashboardIconRailItem showLabel={railLabels()} rail active={rail() === "agent"} onClick={() => openRail("agent")} icon="agent" label={t(RAIL_LABELS.agent)} />
          <DashboardIconRailItem showLabel={railLabels()} rail active={rail() === "analytics"} onClick={() => openRail("analytics")} icon="analytics" label={t("Analytics")} />
          <div class="min-h-0 flex-1 max-md:hidden" />
          <div class="contents max-md:hidden">
            <Tooltip placement="right" openDelay={120}>
              <TooltipTrigger
                as="button"
                type="button"
                aria-label={dashboardRailLabels() ? t("Hide names") : t("Show names")}
                class="grid h-7 w-full shrink-0 place-items-center rounded-md text-(--plane-text-placeholder) outline-none transition press group-hover/rail:opacity-100 pointer-fine:opacity-0 hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-visible:opacity-100 focus-ring"
                onClick={() => setDashboardRailLabels(!dashboardRailLabels())}
              >
                <ChevronsLeft class={cx("size-4", !dashboardRailLabels() && "rotate-180")} />
              </TooltipTrigger>
              <TooltipContent>{dashboardRailLabels() ? t("Hide names") : t("Show names")}</TooltipContent>
            </Tooltip>
          </div>
          <Show when={upgradeInRail()}>
            <div class="contents max-md:hidden">
              <DashboardIconRailItem showLabel={railLabels()} rail active={view() === "billing"} onClick={() => setView("billing")} icon="upgrade" label={t("Upgrade")} />
            </div>
          </Show>
          {/* Phones reach Settings from the avatar menu, which leaves room for Clip Studio. */}
          <div class="contents max-md:hidden">
            <DashboardIconRailItem showLabel={railLabels()} rail active={rail() === "settings" && !(upgradeInRail() && view() === "billing")} onClick={() => openRail("settings")} icon="settings" label={t("Settings")} />
          </div>
        </nav>

        <div class="relative min-h-0 min-w-0 flex-grow overflow-hidden pr-2 pb-2 max-md:p-0">
          <div class="relative flex size-full gap-2 overflow-hidden">
            <Show when={drawerOpen()}>
              <button type="button" aria-label={t("Close")} class="absolute inset-0 z-30 bg-black/50 md:hidden" onClick={() => setDrawerOpen(false)} />
            </Show>
            <aside
              class={cx("group/sidebar flex h-full w-60 shrink-0 flex-col overflow-hidden rounded-lg bg-(--plane-surface-1) max-md:absolute max-md:rounded-none max-md:border-r max-md:border-(--plane-border-subtle) max-md:inset-y-0 max-md:left-0 max-md:z-30 max-md:w-[min(85vw,300px)] max-md:transition-[translate,visibility] max-md:duration-200 md:transition-[margin,visibility]", SIDEBAR_MOTION)}
              classList={{
                "max-md:invisible max-md:-translate-x-full": !drawerOpen(),
                // Its page lists the channels and streams itself, so it takes the sidebar's room.
                hidden: wholePage(),
                // Its own width and the gap beside it: it slides out under the rail and the page takes the room.
                "invisible -ml-62": sidebarHidden(),
              }}
            >
              <div class="flex h-10 shrink-0 items-center gap-2 pr-2 pl-4">
                <h2 class="truncate text-sm leading-5 font-semibold text-(--plane-text-primary)">{t(RAIL_LABELS[rail()])}</h2>
                <Show when={rail() === "analytics"}>
                  <span class="shrink-0 rounded-md bg-(--plane-accent-subtle) px-1.5 py-0.5 text-xxs leading-[1.1] font-medium text-(--plane-accent-secondary)">
                    {t("Beta")}
                  </span>
                </Show>
                <div class="ml-auto">
                  <SidebarToggle label={t("Hide sidebar")} class="transition-opacity group-hover/sidebar:opacity-100 focus-visible:opacity-100 pointer-fine:opacity-0" onClick={() => setDashboardSidebarHidden(true)} />
                </div>
              </div>
              <Show when={sidebarAction()}>
                {(action) => (
                  <div class="shrink-0 px-2">
                    <PlaneButton variant={action().quiet ? "secondary" : "primary"} size="xl" aria-current={view() === "new-post" ? "page" : undefined} class="w-full gap-1.5" onClick={() => action().run()}>
                      <PlaneIcon name={action().icon} class="size-4" />
                      <span class="truncate text-sm font-medium">{action().label}</span>
                    </PlaneButton>
                  </div>
                )}
              </Show>
              <Show when={rail() === "agent"}>
                <div class="shrink-0 px-2">
                  <Suspense>
                    <DashboardAssistantNewChat />
                  </Suspense>
                </div>
              </Show>
              <DashboardSidebarNav
                footer={
                  <Show when={rail() === "library"}>
                    <LibraryStorageMeter onOpen={() => setView("storage")} />
                  </Show>
                }
              >
                <Show when={rail() === "work"}>
                  <DashboardSidebarSection>
                    <PageLink view="calendar" badge={sendingBadge()} />
                    <PageLink view="queue" />
                    <PageLink view="bulk-tools" />
                  </DashboardSidebarSection>
                  <DashboardSidebarSection title={t("Posts")}>
                    <For each={POST_PAGES}>
                      {(page) => (
                        <Show when={(page.tab !== "failed" && page.tab !== "approval") || countOf(page.tab) > 0 || listTab() === page.tab}>
                          <DashboardSidebarItem
                            active={listTab() === page.tab}
                            onClick={() => setView(page.view)}
                            icon={page.icon}
                            label={t(page.label)}
                            badge={page.tab === "failed" ? countBadge(failedCount()) : page.tab === "approval" && canApprove() ? countBadge(approvalCount()) : undefined}
                            badgeAlert={page.tab === "failed"}
                            count={countOf(page.tab)}
                          />
                        </Show>
                      )}
                    </For>
                  </DashboardSidebarSection>
                  <Show when={onCalendar()}>
                    <Suspense>
                      <DashboardCalendarSidebar />
                    </Suspense>
                  </Show>
                </Show>
                <Show when={rail() === "clips"}>
                  <Suspense>
                    <ClipStudioLists
                      list={studioList()}
                      onProjects={view() === "projects" && !openFolder()}
                      projects={projectList().filter((project) => !project.trashedAt).length}
                      onOpenProjects={() => openStudio()}
                      onOpenList={openStudio}
                    />
                  </Suspense>
                  <DashboardSidebarFolders
                    activeId={openFolder()?.id}
                    onOpen={showFolder}
                    onDeleted={(id) => params.folder === id && showFolder(undefined, { replace: true })}
                  />
                  <DashboardSidebarSection>
                    <PageLink view="trash" />
                  </DashboardSidebarSection>
                </Show>
                <Show when={rail() === "library"}>
                  <Suspense>
                    <LibrarySidebar />
                  </Suspense>
                </Show>
                <Show when={rail() === "analytics"}>
                  <DashboardSidebarSection>
                    <PageLink view="analytics" />
                    <PageLink view="analytics-posts" />
                    <PageLink view="analytics-platforms" />
                    <PageLink view="analytics-times" />
                  </DashboardSidebarSection>
                  <Suspense>
                    <DashboardAnalyticsAccounts />
                  </Suspense>
                </Show>
                <Show when={rail() === "agent"}>
                  <Suspense>
                    <DashboardAssistantChats />
                  </Suspense>
                </Show>
                <Show when={rail() === "plugs" && !paidToolsLocked()}>
                  <DashboardSidebarSection title={t("Channels")}>
                    <Suspense>
                      <DashboardPlugChannels />
                    </Suspense>
                  </DashboardSidebarSection>
                </Show>
                <Show when={rail() === "settings"}>
                  <DashboardSidebarSection title={t("Account")}>
                    <Show when={!auth.isGuest()}>
                      <PageLink view="account" />
                    </Show>
                    <PageLink view="settings" />
                    <Show when={!auth.isGuest()}>
                      <PageLink view="emails" />
                    </Show>
                    <PageLink view="connections" />
                    <Show when={!auth.isGuest() && !CLOSED_VIEWS.includes("twitch-bot")}>
                      <PageLink view="twitch-bot" />
                    </Show>
                    <Show when={!auth.isGuest() && !CLOSED_VIEWS.includes("vods")}>
                      <PageLink view="vod-settings" />
                    </Show>
                  </DashboardSidebarSection>
                  <DashboardSidebarSection title={t("Workspace")}>
                    <PageLink view="workspace" />
                    <PageLink view="storage" />
                    <Show when={!auth.isGuest()}>
                      <PageLink view="usage" />
                      <PageLink view="billing" />
                    </Show>
                  </DashboardSidebarSection>
                  <DashboardSidebarSection>
                    <PageLink view="help" />
                  </DashboardSidebarSection>
                  <Show when={admin()}>
                    <DashboardSidebarSection title={t("Staff")}>
                      <PageLink view="admin" />
                    </DashboardSidebarSection>
                  </Show>
                </Show>
              </DashboardSidebarNav>
              <Show when={auth.isGuest() || (upgradeInRail() && isPhone())}>
                <div class="flex h-12 shrink-0 items-center px-2">
                  <button
                    type="button"
                    class="flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left outline-none press hover:bg-(--plane-layer-transparent-hover) focus-ring"
                    onClick={() => (auth.isGuest() ? navigate("/signup") : setView("billing"))}
                  >
                    <span class="min-w-0 flex-1 truncate text-xs font-medium text-(--plane-text-secondary)">
                      {auth.isGuest() ? t("Guest mode") : t("{plan} plan", { plan: t(planOfLevel(auth.accessLevel()).name) })}
                    </span>
                    <span class="shrink-0 rounded-md bg-(--plane-accent-subtle) px-1.5 py-0.5 text-xxs leading-[1.1] font-medium text-(--plane-accent-secondary)">
                      {auth.isGuest() ? t("Sign up") : t("Upgrade")}
                    </span>
                  </button>
                </div>
              </Show>
            </aside>

            <main class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden rounded-lg bg-(--plane-surface-1) max-md:rounded-none">
              <DashboardSidebarStandInProvider value={sidebarStandIn}>
                <DashboardCrumbsProvider value={crumbs}>
                  <Show when={!OWN_HEADER.has(view())}>
                    <DashboardPageHeader />
                  </Show>
                  <div ref={pageBox} class="flex min-h-0 flex-1 flex-col">
                    <Suspense
                      fallback={
                        <>
                          <Show when={OWN_HEADER.has(view()) && view() !== "home" && !onStream()}>
                            <DashboardPageHeader bare={skeletonKind() === "vod-thumbnail"} />
                          </Show>
                          <PageSkeleton kind={skeletonKind()} head={onStream() ? () => <DashboardPageHeader bare docked /> : undefined} />
                        </>
                      }
                    >
                      <Switch>
                        <Match when={view() === "home"}>
                          <DashboardHomeView
                            projects={projectList()}
                            clipsOpen={!CLOSED_VIEWS.includes("clips")}
                            onOpen={setView}
                            onOpenProject={openListedProject}
                            onNewProject={() => void createFromSidebar()}
                          />
                        </Match>
                        <Match when={view() === "projects"}>
                          <DashboardProjectsView />
                        </Match>
                        <Match when={onCalendar()}>
                          <DashboardCalendarView />
                        </Match>
                        <Match when={view() === "new-post"}>
                          <DashboardNewPostView />
                        </Match>
                        <Match when={view() === "bulk-tools"}>
                          <DashboardBulkToolsView />
                        </Match>
                        <Match when={view() === "queue"}>
                          <DashboardQueueView />
                        </Match>
                        <Match when={view() === "connections"}>
                          <DashboardConnectionsView />
                        </Match>
                        <Match when={view() === "workspace"}>
                          <DashboardWorkspaceView onOpen={setView} />
                        </Match>
                        <Match when={view() === "plugs"}>
                          <DashboardPlugsView />
                        </Match>
                        <Match when={view() === "agent"}>
                          <DashboardAgentView />
                        </Match>
                        <Match when={view() === "media" && params.folder === "trash"}>
                          <LibraryTrash />
                        </Match>
                        <Match when={view() === "media"}>
                          <DashboardLibraryView />
                        </Match>
                        <Match when={view() === "trash"}>
                          <DashboardTrashView />
                        </Match>
                        <Match when={view() === "clips"}>
                          <DashboardClipsView />
                        </Match>
                        <Match when={view() === "vods"}>
                          <DashboardVodsView />
                        </Match>
                        <Match when={view() === "emotes"}>
                          <DashboardEmotesView />
                        </Match>
                        <Match when={view() === "billing"}>
                          <DashboardBillingView />
                        </Match>
                        <Match when={view() === "account"}>
                          <DashboardAccountView />
                        </Match>
                        <Match when={view() === "emails"}>
                          <DashboardEmailsView />
                        </Match>
                        <Match when={view() === "settings"}>
                          <DashboardSettingsView />
                        </Match>
                        <Match when={view() === "admin"}>
                          <DashboardAdminView />
                        </Match>
                        <Match when={view() === "storage"}>
                          <DashboardStorageView />
                        </Match>
                        <Match when={view() === "usage"}>
                          <DashboardUsageView />
                        </Match>
                        <Match when={view() === "vod-settings"}>
                          <VodSettingsView />
                        </Match>
                        <Match when={view() === "twitch-bot"}>
                          <TwitchBotSettingsView />
                        </Match>
                        <Match when={view() === "mcp"}>
                          <DashboardMcpView />
                        </Match>
                        <Match when={view() === "help"}>
                          <DashboardHelpView />
                        </Match>
                        <Match when={analyticsSectionOf(view())}>
                          {(section) => <DashboardAnalyticsView section={section()} onSection={setView} />}
                        </Match>
                        <Match when={view() === "notifications"}>
                          <DashboardNotificationsView notifications={notifications} />
                        </Match>
                        <Match when={SECTION_PAGES[view()]}>
                          {(page) => <DashboardSectionView description={t(page().description)} />}
                        </Match>
                      </Switch>
                    </Suspense>
                  </div>
                </DashboardCrumbsProvider>
              </DashboardSidebarStandInProvider>
              {/* The Assistant from any page; its own boundary, so the page never waits for it. */}
              <div class="contents max-md:hidden">
                <Suspense>
                  <AssistantLauncher page={pageOf(view()).label} hidden={view() === "agent" || view() === "clips" || view() === "vods" || ((view() === "new-post" || view() === "vod-settings") && params.thumbnail === "edit")} onExpand={() => setView("agent")} />
                </Suspense>
              </div>
              <Suspense>
                <WhyNoClip />
              </Suspense>
              <Show when={onCalendar() || view() === "queue"}>
                <button
                  type="button"
                  aria-label={t("New post")}
                  class="absolute right-4 bottom-4 z-20 grid size-14 place-items-center rounded-full bg-(--plane-accent-primary) text-white shadow-lg outline-none press focus-ring md:hidden"
                  onClick={() => setView("new-post")}
                >
                  <PlaneIcon name="plus" class="size-6" />
                </button>
              </Show>
            </main>
          </div>
        </div>
      </div>
      <TeamInviteDialog />
      <Show when={openingEditor()}>
        <EditorOpening />
      </Show>
    </div>
  );

  return (
    <Show when={onboarding()} fallback={shell()}>
      <Suspense fallback={<div class="h-dvh bg-(--plane-canvas)" />}>
        <DashboardOnboardingView onDone={leaveOnboarding} />
      </Suspense>
    </Show>
  );
}
