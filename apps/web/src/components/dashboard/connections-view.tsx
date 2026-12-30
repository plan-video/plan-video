/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { For, Show, createEffect, createSignal } from "solid-js";
import { toast } from "somoto";

import { PLATFORMS, platformName } from "@/components/calendar/utils";
import { PUBLISHING_PLATFORMS } from "@/lib/social";
import { PlatformLogo } from "@/components/publish/controls";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { TextField, TextFieldInput, TextFieldLabel } from "@/components/ui/text-field";
import { useAuth } from "@/context/auth";
import { AvatarPhoto } from "@/hooks/use-avatar";
import { cx } from "@/lib/cva";
import { rich, t } from "@/lib/i18n";
import { PAID_NETWORKS, accountsLimit } from "@/lib/plans";
import { fillMissingAvatars } from "@/lib/account-avatars";
import { finishPendingConnection } from "@/lib/connect-return";
import { askForAccount } from "@/lib/guest";
import { signInToBluesky } from "@/lib/bluesky";
import { beginBlueskySignIn, blueskySignInAvailable } from "@/lib/bluesky-oauth";
import {
  accountLabel,
  accountsFull,
  connectBluesky,
  connectSocial,
  connectionsFor,
  disconnectSocial,
  loadSocialConnections,
  loginReady,
  socialConnections,
} from "@/lib/social-connections";
import { LINKEDIN_PAGES, linkedinAuthorizeUrl, linkedinNeedsRenewal, rememberLinkedInState } from "@/lib/linkedin";
import { META_NAMES, isMetaNetwork, metaAuthorizeUrl, rememberMetaState, type MetaNetwork } from "@/lib/meta";
import { forgetLogin } from "@/lib/publishing";
import { rememberXState, xAuthorizeUrl } from "@/lib/x";
import { rememberTikTokState, tiktokAuthorizeUrl } from "@/lib/tiktok";
import { rememberYouTubeState, youtubeAuthorizeUrl } from "@/lib/youtube";
import { activeScope, activeShared } from "@/lib/workspaces";

import { AccountGroupsSection } from "./account-groups";
import { ClientLinkSection } from "./client-link";
import { DashboardGroupLabel } from "./page-header";
import {
  DashboardDividedStack,
  DashboardFormModal,
  DashboardScrollView,
  DashboardSurfaceCard,
} from "./shared";

const FILTER_FROM = 8;

type ConnectedAccount = ReturnType<typeof connectionsFor>[number];

function AccountList(props: { accounts: ConnectedAccount[]; onRemove?(accountId: string): void }) {
  const [query, setQuery] = createSignal("");

  const shown = () => {
    const needle = query().trim().replace(/^@/, "").toLowerCase();
    return needle ? props.accounts.filter((account) => account.handle.toLowerCase().includes(needle)) : props.accounts;
  };

  return (
    <div class="flex flex-col gap-2">
      <Show when={props.accounts.length > FILTER_FROM}>
        <TextField>
          <TextFieldInput
            uiSize="compact"
            value={query()}
            placeholder={t("{count, plural, one {Filter # account} other {Filter # accounts}}", { count: props.accounts.length })}
            aria-label={t("Filter accounts")}
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
        </TextField>
      </Show>
      <ul class="flex max-h-[8.5rem] flex-wrap content-start gap-1.5 overflow-y-auto">
        <For each={shown()} fallback={<li class="text-xs leading-7 text-muted-foreground">{t("No accounts match")}</li>}>
          {(account) => (
            <li class="group/chip flex h-7 max-w-full items-center gap-1.5 rounded-full border border-(--border-input) bg-accent/40 pr-0.5 pl-1">
              <AvatarPhoto
                url={account.avatarUrl || null}
                class="size-5 shrink-0 rounded-full object-cover"
                fallback={
                  <span class="grid size-5 shrink-0 place-items-center rounded-full bg-accent text-xxs font-medium text-foreground uppercase">
                    {account.handle.charAt(0)}
                  </span>
                }
              />
              <span class={cx("min-w-0 truncate text-xs text-foreground", !props.onRemove && "pr-2")}>{accountLabel(account)}</span>
              <Show when={props.onRemove}>
                {(remove) => (
                  <button
                    type="button"
                    aria-label={t("Remove {handle}", { handle: accountLabel(account) })}
                    class="grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground/60 press group-hover/chip:text-muted-foreground hover:bg-secondary hover:text-foreground! focus-ring"
                    onClick={() => remove()(account.id)}
                  >
                    <Icon name="close-remove" class="size-3.5" />
                  </button>
                )}
              </Show>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}

/** What Connections and the setup guide share, so an account connects the same way from both. */
export function createConnectFlow(options: { onUpgrade?(): void } = {}) {
  const auth = useAuth();
  const [, setParams] = useSearchParams();
  const upgrade = () => (options.onUpgrade ? options.onUpgrade() : setParams({ dashboard: "billing" }));
  /** A shared workspace is on its owner's plan, which has a team, so it's paid. */
  const locked = (id: string) => PAID_NETWORKS.has(id) && !auth.isPro() && !activeScope();
  const [platform, setPlatform] = createSignal<string | null>(null);
  const [handle, setHandle] = createSignal("");
  /** Bluesky's app password, held only until the sign-in finishes. */
  const [appPassword, setAppPassword] = createSignal("");
  const [signingIn, setSigningIn] = createSignal(false);
  const [withAppPassword, setWithAppPassword] = createSignal(!blueskySignInAvailable());

  const beginTikTok = async () => {
    const url = await tiktokAuthorizeUrl(rememberTikTokState());
    window.location.assign(url);
  };

  const beginYouTube = async () => {
    const url = await youtubeAuthorizeUrl(rememberYouTubeState());
    window.location.assign(url);
  };

  const beginLinkedIn = async (forPages = false) => {
    const url = await linkedinAuthorizeUrl(rememberLinkedInState(forPages));
    window.location.assign(url);
  };

  const beginX = async () => {
    const url = await xAuthorizeUrl(rememberXState());
    window.location.assign(url);
  };

  const beginMeta = async (network: MetaNetwork) => {
    const url = await metaAuthorizeUrl(network, rememberMetaState(network));
    window.location.assign(url);
  };

  createEffect(() => {
    loadSocialConnections(auth.user()?.id);
  });

  createEffect(() => {
    const id = auth.user()?.id;
    if (id) fillMissingAvatars(id, socialConnections());
  });

  createEffect(() => {
    const id = auth.user()?.id;
    if (id) void finishPendingConnection(id);
  });

  const userId = () => auth.user()?.id;

  const refuseWhenFull = () => {
    const id = userId();
    // A shared workspace's accounts count against its owner's plan, which the server checks.
    if (!id || activeScope() || !accountsFull(id)) return false;
    toast.error(t("All your social accounts are in use"), {
      description: t("Your plan connects {count} social accounts. Disconnect one, or get more to connect another.", { count: accountsLimit()! }),
      action: { label: auth.accessLevel() >= 4 ? t("Add accounts") : t("Upgrade"), onClick: upgrade },
    });
    return true;
  };
  const open = () => PLATFORMS.find((item) => item.id === platform());

  const close = () => {
    setPlatform(null);
    setHandle("");
    setAppPassword("");
    setWithAppPassword(!blueskySignInAvailable());
  };

  const signInBluesky = async (id: string) => {
    if (signingIn()) return;
    setSigningIn(true);
    try {
      const account = await signInToBluesky(handle(), appPassword());
      const problem = connectBluesky(id, account);
      if (problem) throw new Error(t(problem));
      toast.success(t("Connected {handle}", { handle: `@${account.handle}` }));
      close();
    } catch (error) {
      toast.error(t("Couldn't connect Bluesky"), { description: error instanceof Error ? error.message : t("Try again in a moment.") });
    } finally {
      setSigningIn(false);
    }
  };

  const save = () => {
    const id = userId();
    const current = platform();
    if (!id || !current || locked(current)) return;
    if (current === "bluesky") {
      if (withAppPassword()) void signInBluesky(id);
      else {
        setSigningIn(true);
        void beginBlueskySignIn(handle().trim()).catch((error: unknown) => {
          setSigningIn(false);
          toast.error(t("Couldn't start Bluesky sign-in"), { description: error instanceof Error ? error.message : t("Try again in a moment.") });
        });
      }
      return;
    }
    const problem = connectSocial(id, current, handle());
    if (problem) {
      toast.error(t(problem));
      return;
    }
    close();
  };

  /** `again` signs in again to an account already here, which doesn't take another. */
  const start = (id: string, again = false) => {
    // A guest has no account to keep the login.
    if (auth.isGuest()) return askForAccount({ reason: "connect", platform: id });
    if (!again && refuseWhenFull()) return;
    if (id === "tiktok") {
      void beginTikTok().catch((error: unknown) => {
        toast.error(error instanceof Error ? error.message : t("Couldn't start {network} login.", { network: "TikTok" }));
      });
      return;
    }
    if (id === "youtube") {
      void beginYouTube().catch((error: unknown) => {
        toast.error(error instanceof Error ? error.message : t("Couldn't start {network} login.", { network: "YouTube" }));
      });
      return;
    }
    if (id === "linkedin") {
      void beginLinkedIn().catch((error: unknown) => {
        toast.error(error instanceof Error ? error.message : t("Couldn't start {network} login.", { network: "LinkedIn" }));
      });
      return;
    }
    if (id === "x") {
      void beginX().catch((error: unknown) => {
        toast.error(error instanceof Error ? error.message : t("Couldn't start {network} login.", { network: "X" }));
      });
      return;
    }
    if (isMetaNetwork(id)) {
      void beginMeta(id).catch((error: unknown) => {
        toast.error(error instanceof Error ? error.message : t("Couldn't start {network} login.", { network: META_NAMES[id] }));
      });
      return;
    }
    setHandle("");
    setPlatform(id);
  };

  const modal = () => (
    <DashboardFormModal
      open={platform() !== null}
      title={open() ? t("Add {network} account", { network: open()!.name }) : t("Connect")}
      onClose={close}
      footer={
        <Button
          disabled={
            signingIn() ||
            (platform() === "bluesky" ? withAppPassword() && (!handle().trim() || !appPassword().trim()) : !handle().trim())
          }
          onClick={save}
        >
          {signingIn() ? t("Connecting…") : platform() === "bluesky" && !withAppPassword() ? t("Sign in with Bluesky") : t("Connect")}
        </Button>
      }
    >
      <div class="flex flex-col gap-3 px-2">
        <Show
          when={platform() === "bluesky"}
          fallback={
            <p class="text-xs text-muted-foreground">
              {t("A post that includes {network} goes out from one of these accounts.", { network: open()?.name ?? t("this network") })}
            </p>
          }
        >
          <Show
            when={withAppPassword()}
            fallback={
              <p class="text-xs text-muted-foreground">
                {t(
                  "You'll approve plan.video on Bluesky and come back here. Enter your handle if your account isn't on bsky.social, or leave it empty.",
                )}
              </p>
            }
          >
            <p class="text-xs text-muted-foreground">
              {rich(
                "Sign in with an app password, not your Bluesky password. Make one in <link>Bluesky's settings</link>. plan.video keeps the login Bluesky gives back, not the password.",
                {
                  link: (text) => (
                    <a class="text-foreground underline" href="https://bsky.app/settings/app-passwords" target="_blank" rel="noreferrer">
                      {text}
                    </a>
                  ),
                },
              )}
            </p>
          </Show>
        </Show>
        <TextField>
          <TextFieldLabel uiSize="compact" class="text-muted-foreground">
            {platform() === "bluesky" ? (withAppPassword() ? t("Handle") : t("Handle (optional)")) : t("Account name")}
          </TextFieldLabel>
          <TextFieldInput
            uiSize="compact"
            value={handle()}
            placeholder={platform() === "bluesky" ? "yourname.bsky.social" : "yourname"}
            onInput={(event) => setHandle(event.currentTarget.value)}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Enter") save();
            }}
          />
        </TextField>
        <Show when={platform() === "bluesky" && withAppPassword()}>
          <TextField>
            <TextFieldLabel uiSize="compact" class="text-muted-foreground">
              {t("App password")}
            </TextFieldLabel>
            <TextFieldInput
              uiSize="compact"
              type="password"
              autocomplete="off"
              value={appPassword()}
              placeholder="xxxx-xxxx-xxxx-xxxx"
              onInput={(event) => setAppPassword(event.currentTarget.value)}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === "Enter") save();
              }}
            />
          </TextField>
        </Show>
        <Show when={platform() === "bluesky" && blueskySignInAvailable()}>
          <button
            type="button"
            class="self-start text-xs text-muted-foreground underline hover:text-foreground focus-ring"
            onClick={() => setWithAppPassword((on) => !on)}
          >
            {withAppPassword() ? t("Sign in with Bluesky instead") : t("Use an app password instead")}
          </button>
        </Show>
      </div>
    </DashboardFormModal>
  );

  return { locked, start, upgrade, modal, beginLinkedIn, refuseWhenFull };
}

export function DashboardConnectionsView() {
  const auth = useAuth();
  const flow = createConnectFlow();
  const { locked, start, upgrade, beginLinkedIn, refuseWhenFull } = flow;
  /** In a workspace someone shared, only its admins connect and remove accounts. */
  const canManage = () => activeShared()?.role !== "member";

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <DashboardScrollView>
        <section class="flex flex-col gap-3.5">
          <div class="flex flex-col gap-1">
            <DashboardGroupLabel large>{t("Networks")}</DashboardGroupLabel>
            <Show when={!canManage()}>
              <p class="text-[13px] leading-5 text-muted-foreground">
                {t("The accounts {workspace}'s posts go out from. Only its owner and admins can connect or remove them.", { workspace: activeShared()!.name })}
              </p>
            </Show>
          </div>
          <DashboardSurfaceCard class="px-5 py-3">
          <DashboardDividedStack spacing="loose">
            <For each={PLATFORMS}>
              {(item) => {
                const accounts = () => connectionsFor(item.id);
                /** LinkedIn logins run out after 60 days and can't be renewed in the background. */
                const renewing = (forPages: boolean) => accounts().some((account) => account.linkedin && !!account.linkedin.organizationId === forPages && linkedinNeedsRenewal(account.linkedin));
                const renew = () => renewing(false);
                const pageCount = () => accounts().filter((account) => account.linkedin?.organizationId).length;
                const hasPages = () => pageCount() > 0;
                /**
                 * An older "Sign in with Bluesky" stays in the browser that made it, and an Instagram, Facebook or
                 * Threads account added by name before it could sign in has no login, so posts can't go out from the server.
                 */
                const moved = () =>
                  accounts().some(
                    (account) => (account.bluesky?.oauth && !account.bluesky.server) || (!auth.isGuest() && isMetaNetwork(account.platform) && !account[account.platform]),
                  );
                return (
                  <div class="flex flex-col gap-2 py-1">
                    <div class="flex items-center gap-3">
                      <PlatformLogo id={item.id} class="size-9 rounded-lg" />
                      <div class="flex min-w-0 flex-1 flex-col">
                        <p class="truncate text-[14px] leading-5 text-foreground">{item.name}</p>
                        <p class="flex items-center gap-1.5 text-[13px] leading-5 text-muted-foreground">
                          <Show when={accounts().length > 0} fallback={locked(item.id) ? t("Paid plans only") : t("Not connected")}>
                            <Show
                              when={renew() || renewing(true) || moved()}
                              fallback={
                                <>
                                  <span class="size-1.5 rounded-full bg-meter-green" />
                                  {hasPages()
                                    ? [
                                        accounts().length > pageCount() && t("{count, plural, one {# profile} other {# profiles}}", { count: accounts().length - pageCount() }),
                                        t("{count, plural, one {# Page} other {# Pages}}", { count: pageCount() }),
                                      ]
                                        .filter(Boolean)
                                        .join(" · ")
                                    : t("{count, plural, one {# account} other {# accounts}}", { count: accounts().length })}
                                </>
                              }
                            >
                              <span class="size-1.5 rounded-full bg-meter-yellow" />
                              {moved() ? t("Sign in again to post on schedule") : t("Login runs out soon")}
                            </Show>
                          </Show>
                        </p>
                      </div>
                      <Show when={canManage()}>
                      <Show
                        when={!locked(item.id)}
                        fallback={
                          <Button
                            class="gap-0 pl-0 pr-2"
                            onClick={() => (auth.isGuest() ? askForAccount({ reason: "account" }) : upgrade())}
                          >
                            <span class="grid h-7 w-6 place-items-center overflow-clip">
                              <Icon name="upgrade" class="size-6" />
                            </span>
                            {t("Upgrade")}
                          </Button>
                        }
                      >
                        <Show when={PUBLISHING_PLATFORMS.includes(item.id)} fallback={<span class="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">{t("Soon")}</span>}>
                        <Show
                          when={item.id === "linkedin" && (LINKEDIN_PAGES || hasPages())}
                          fallback={
                            <Button
                              variant="secondary"
                              onClick={() => {
                                start(item.id, renew() || moved());
                              }}
                            >
                              {renew() || moved() ? t("Reconnect") : accounts().length ? t("Add account") : t("Connect")}
                            </Button>
                          }
                        >
                          <DropdownMenu placement="bottom-end">
                            <DropdownMenuTrigger as={Button} variant="secondary" class="gap-1 pr-1.5">
                              {renew() || renewing(true) ? t("Reconnect") : accounts().length ? t("Add account") : t("Connect")}
                              <Icon name="chevron-down" class="size-4 text-muted-foreground" />
                            </DropdownMenuTrigger>
                            <DropdownMenuPortal>
                              <DropdownMenuContent class="w-64">
                                <DropdownMenuItem tone="neutral" class="h-auto flex-col items-start gap-0.5 py-1.5" onSelect={() => start(item.id, renew())}>
                                  <span class="text-foreground">{renew() ? t("Reconnect your profile") : t("Your profile")}</span>
                                  <span class="text-muted-foreground">{t("Post as yourself")}</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  tone="neutral"
                                  class="h-auto flex-col items-start gap-0.5 py-1.5"
                                  onSelect={() => {
                                    if (auth.isGuest()) return askForAccount({ reason: "connect", platform: item.id });
                                    if (!renewing(true) && refuseWhenFull()) return;
                                    void beginLinkedIn(true).catch((error: unknown) => {
                                      toast.error(error instanceof Error ? error.message : t("Couldn't start {network} login.", { network: "LinkedIn" }));
                                    });
                                  }}
                                >
                                  <span class="text-foreground">{renewing(true) ? t("Reconnect your Pages") : t("A company Page")}</span>
                                  <span class="text-muted-foreground">{t("Post as a business Page you manage")}</span>
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenuPortal>
                          </DropdownMenu>
                        </Show>
                        </Show>
                      </Show>
                      </Show>
                    </div>
                    <Show when={accounts().length > 0}>
                      <div class="pl-11">
                        <AccountList
                          accounts={accounts()}
                          onRemove={!canManage() ? undefined : (accountId) => {
                            const id = auth.ownerId();
                            if (!id) return;
                            const removed = accounts().find((account) => account.id === accountId);
                            // Read now, in case another workspace opens before the server hears of the removal.
                            const team = activeScope();
                            disconnectSocial(id, accountId);
                            if (auth.isGuest()) return;
                            const network = removed ? platformName(removed.platform) : t("the network");
                            // After any login still on its way there, so the server doesn't keep it afterwards.
                            void loginReady(accountId)
                              .catch(() => undefined)
                              .then(() => forgetLogin(accountId, team))
                              .then((revoked) => {
                                if (revoked) return;
                                // Meta has no way for an app to end its own access to one account, and a LinkedIn Page shares its login with its member's other Pages: the login is deleted here, and the rest is the person's to do.
                                if (removed && (isMetaNetwork(removed.platform) || removed.linkedin?.organizationId)) {
                                  toast(t("Disconnected {network}", { network }), {
                                    description: t("plan.video deleted its login. To remove plan.video from {network} too, remove it from the apps connected in {network}'s settings.", { network }),
                                  });
                                  return;
                                }
                                toast.error(t("Couldn't confirm that plan.video's access ended at {network}. Remove it in {network}'s settings.", { network }));
                              })
                              .catch((error: unknown) => {
                                toast.error(error instanceof Error ? error.message : t("Couldn't end plan.video's access at {network}.", { network }));
                              });
                          }}
                        />
                      </div>
                    </Show>
                  </div>
                );
              }}
            </For>
          </DashboardDividedStack>
          </DashboardSurfaceCard>
        </section>
        <Show when={canManage() && !auth.isGuest()}>
          <ClientLinkSection />
        </Show>
        <AccountGroupsSection />
      </DashboardScrollView>

      {flow.modal()}
    </div>
  );
}
