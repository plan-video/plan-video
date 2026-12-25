/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, type JSX } from "solid-js";
import { useNavigate } from "@solidjs/router";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PlaneIcon, type PlaneIconName } from "@/components/dashboard/plane-icons";
import { useAuth } from "@/context/auth";
import { dashboardTheme, setDashboardTheme, type DashboardTheme } from "@/lib/dashboard-theme";
import { AvatarPhoto, useAvatar } from "@/hooks/use-avatar";
import { cx } from "@/lib/cva";
import { intlLocale, msg, t } from "@/lib/i18n";
import { planOfLevel } from "@/lib/plans";

type DashboardSidebarItemProps = {
  icon: PlaneIconName;
  label: string;
  active?: boolean;
  badge?: string;
  badgeAlert?: boolean;
  /** A quiet count, as the account rows show theirs; `badge` wins when both are given. */
  count?: number;
  onClick?(): void;
  class?: string;
};

const NAV_ITEM =
  "group relative flex w-full cursor-pointer items-center justify-between gap-1.5 rounded-md px-2 py-[3px] text-left outline-none focus-ring";
const NAV_ITEM_ACTIVE = "bg-(--plane-layer-transparent-active) text-(--plane-text-primary)";
const NAV_ITEM_IDLE =
  "text-(--plane-text-secondary) hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) active:bg-(--plane-layer-transparent-active)";

export function navIconClass(active: boolean) {
  return active ? "text-(--plane-text-primary)" : "text-(--plane-text-tertiary) group-hover:text-(--plane-text-secondary)";
}

export function dashboardNavItemClass(active: boolean) {
  return cx(NAV_ITEM, active ? NAV_ITEM_ACTIVE : NAV_ITEM_IDLE);
}

/** Undoes a picked account, from the "Accounts" title; gone while every account shows. */
export function DashboardAllAccounts(props: { onClick(): void }) {
  return (
    <button
      type="button"
      class="ml-auto h-6 truncate rounded-md px-1.5 text-xs font-medium text-(--plane-text-secondary) outline-none press hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring"
      onClick={props.onClick}
    >
      {t("All accounts")}
    </button>
  );
}

export function DashboardIconRailItem(props: {
  icon: PlaneIconName;
  label: string;
  active?: boolean;
  showLabel?: boolean;
  /** In the side rail (a bar at the bottom on phones), not the top bar. */
  rail?: boolean;
  onClick(): void;
  children?: JSX.Element;
}) {
  const showLabel = () => props.showLabel ?? true;
  // One tile holds the icon and its name; phones and icons alone light up only the icon.
  const tile = () => props.rail && showLabel();
  return (
    <Tooltip placement={props.rail ? "right" : "bottom"} disabled={showLabel()} openDelay={120}>
      <TooltipTrigger
        as="button"
        type="button"
        aria-label={showLabel() ? undefined : props.label}
        aria-current={props.active ? "page" : undefined}
        onClick={props.onClick}
        class={cx(
          "group flex flex-col items-center justify-center gap-0.5 rounded-md outline-none press focus-ring",
          tile() && "transition-colors md:w-full md:gap-1 md:pt-1.5 md:pb-2",
          tile() && (props.active ? "md:bg-(--plane-layer-transparent-active)" : "md:hover:bg-(--plane-layer-transparent-hover)"),
        )}
      >
      <span
        class={cx(
          "relative flex items-center justify-center rounded-md transition-colors max-md:h-7 max-md:w-13 max-md:rounded-full",
          tile() ? "h-6 w-8 md:bg-transparent!" : props.rail ? "size-9" : "size-8",
          props.active
            ? "bg-(--plane-layer-transparent-active) text-(--plane-text-primary)"
            : "text-(--plane-text-tertiary) group-hover:bg-(--plane-layer-transparent-hover) group-hover:text-(--plane-text-primary) max-md:text-(--plane-text-secondary) max-md:group-hover:bg-transparent",
        )}
      >
        {/* Small with a firm line, so the rail stays quiet beside the page. */}
        <PlaneIcon name={props.icon} class={props.rail ? "size-4.5 stroke-[2.2]" : "size-5"} />
        {props.children}
      </span>
      <Show when={showLabel()}>
        {/* CJK would break a name between any two characters; it wraps between words instead. */}
        <span
          class={cx(
            tile() && props.label.length > 10 && !props.label.includes(" ") && "md:max-w-full md:hyphens-auto md:break-words md:text-[10px]!",
            "text-center text-xxs leading-[1.1] font-medium [word-break:keep-all] transition-colors max-md:max-w-full max-md:truncate max-md:text-[10px] max-md:leading-3",
            props.active ? "text-(--plane-text-primary)" : "text-(--plane-text-tertiary) group-hover:text-(--plane-text-secondary) max-md:text-(--plane-text-secondary)",
          )}
        >
          {props.label}
        </span>
      </Show>
      </TooltipTrigger>
      <TooltipContent>{props.label}</TooltipContent>
    </Tooltip>
  );
}

export function DashboardSidebarProjectItem(props: { label: string; mark: JSX.Element; onClick(): void }) {
  return (
    <button type="button" onClick={props.onClick} class={cx(NAV_ITEM, NAV_ITEM_IDLE)}>
      <span class="flex min-w-0 flex-grow items-center gap-2 py-px">
        {props.mark}
        <span class="min-w-0 truncate text-sm leading-5 font-medium">{props.label}</span>
      </span>
    </button>
  );
}

export function DashboardSidebarItem(props: DashboardSidebarItemProps) {
  return (
    <button
      type="button"
      aria-current={props.active ? "page" : undefined}
      onClick={props.onClick}
      class={cx(NAV_ITEM, props.active ? NAV_ITEM_ACTIVE : NAV_ITEM_IDLE, props.class)}
    >
      <span class="flex min-w-0 items-center gap-2 py-px">
        <PlaneIcon name={props.icon} class={cx("size-4 transition-colors", navIconClass(!!props.active))} />
        <span class="min-w-0 truncate text-sm leading-5 font-medium">{props.label}</span>
      </span>
      <Show
        when={props.badge}
        fallback={
          <Show when={props.count}>
            {(count) => <span class="shrink-0 text-xxs font-medium tabular-nums text-(--plane-text-placeholder)">{count().toLocaleString(intlLocale())}</span>}
          </Show>
        }
      >
        <span
          class={cx(
            "shrink-0 rounded-md px-1.5 py-0.5 text-xxs leading-[1.1] font-medium tabular-nums",
            props.badgeAlert
              ? "bg-(--plane-danger-subtle) text-(--plane-danger-text)"
              : "bg-(--plane-layer-3) text-(--plane-text-tertiary)",
          )}
        >
          {props.badge}
        </span>
      </Show>
    </button>
  );
}

type DashboardSidebarNavProps = {
  children: JSX.Element;
  footer?: JSX.Element;
};

export function DashboardSidebarNav(props: DashboardSidebarNavProps) {
  return (
    <div class="relative z-[1] flex min-h-0 flex-1 flex-col">
      <div data-sidebar-scroll class="flex min-h-0 flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto px-2 pt-3 pb-2">{props.children}</div>
      <div class="shrink-0 px-2">{props.footer}</div>
    </div>
  );
}

type DashboardSidebarSectionProps = {
  title?: string;
  action?: JSX.Element;
  children: JSX.Element;
};

export function DashboardSidebarSection(props: DashboardSidebarSectionProps) {
  return (
    <div class="flex shrink-0 flex-col">
      <Show when={props.title}>
        <div class="flex h-7 w-full items-center justify-between gap-1 rounded-md pr-1 pl-2 text-(--plane-text-tertiary)">
          <p class="text-xs leading-4 font-medium whitespace-nowrap">{props.title}</p>
          {props.action}
        </div>
      </Show>
      <div class="flex flex-col gap-0.5">{props.children}</div>
    </div>
  );
}

const THEMES: { value: DashboardTheme; label: string; icon: PlaneIconName }[] = [
  { value: "dark", label: msg("Dark theme"), icon: "moon" },
  { value: "light", label: msg("Light theme"), icon: "sun" },
];

type DashboardSidebarUserProps = {
  onClick: () => void;
  onConnections: () => void;
  onBilling: () => void;
  /** Phones only: the top bar's Support button doesn't fit there. */
  onSupport: () => void;
};

export function DashboardSidebarUser(props: DashboardSidebarUserProps) {
  const auth = useAuth();
  const navigate = useNavigate();

  const displayName = () => {
    const user = auth.user();
    return user?.user_metadata?.full_name || user?.email || t("User");
  };

  const planLabel = () => t("{plan} plan", { plan: t(planOfLevel(auth.accessLevel()).name) });

  const initial = () => displayName().charAt(0).toUpperCase();
  const avatarUrl = useAvatar();

  return (
    <DropdownMenu placement="bottom-end">
      <DropdownMenuTrigger
        as="button"
        type="button"
        aria-label={t("{name}, {plan}, account menu", { name: displayName(), plan: planLabel() })}
        class="flex size-8 items-center justify-center rounded-md outline-none press hover:bg-(--plane-layer-transparent-hover) focus-ring data-expanded:bg-(--plane-layer-transparent-active)"
      >
        <AvatarPhoto
          url={avatarUrl()}
          class="size-6 shrink-0 rounded-full object-cover"
          fallback={
            <div class="grid size-6 shrink-0 place-items-center rounded-full bg-(--plane-layer-3) text-xxs font-medium text-(--plane-text-primary)">
              {initial()}
            </div>
          }
        />
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent class="w-60 gap-0.5 shadow-none">
          <div class="flex min-w-0 items-center gap-2.5 px-2 pt-1.5 pb-2">
            <AvatarPhoto
              url={avatarUrl()}
              class="size-8 shrink-0 rounded-full object-cover"
              fallback={
                <div class="grid size-8 shrink-0 place-items-center rounded-full bg-(--plane-layer-3) text-sm font-medium text-(--plane-text-primary)">
                  {initial()}
                </div>
              }
            />
            <div class="flex min-w-0 flex-col">
              <span class="truncate text-sm leading-5 font-medium text-(--plane-text-primary)">{displayName()}</span>
              <span class="truncate text-xs leading-4 text-(--plane-text-tertiary)">{planLabel()}</span>
            </div>
          </div>
          <DropdownMenuSeparator class="my-1" />
          <DropdownMenuItem tone="neutral" class="gap-2" onSelect={props.onClick}>
            <PlaneIcon name="settings" class="size-3.5" />
            <span class="flex-1">{t("Settings")}</span>
          </DropdownMenuItem>
          <DropdownMenuItem tone="neutral" class="gap-2" onSelect={props.onConnections}>
            <PlaneIcon name="plug" class="size-3.5" />
            <span class="flex-1">{t("Connections")}</span>
          </DropdownMenuItem>
          <DropdownMenuItem tone="neutral" class="gap-2" onSelect={props.onBilling}>
            <PlaneIcon name="credit-card" class="size-3.5" />
            <span class="flex-1">{t("Billing")}</span>
          </DropdownMenuItem>
          {/* Its halves are radio items, so arrow keys reach them. */}
          <div class="flex h-8 items-center gap-2 pr-0.5 pl-2 text-[13px] text-(--plane-text-secondary)">
            {/* Keyed, since PlaneIcon picks its glyph once. */}
            <Show when={dashboardTheme()} keyed>
              {(theme) => <PlaneIcon name={theme === "light" ? "sun" : "moon"} class="size-3.5 text-muted-foreground" />}
            </Show>
            <span class="flex-1">{t("Theme")}</span>
            <DropdownMenuRadioGroup
              aria-label={t("Theme")}
              value={dashboardTheme()}
              onChange={(value) => setDashboardTheme(value as DashboardTheme)}
              class="flex rounded-[5px] border border-(--plane-border-subtle) p-px"
            >
              <For each={THEMES}>
                {(option) => (
                  <DropdownMenuRadioItem
                    value={option.value}
                    aria-label={t(option.label)}
                    title={t(option.label)}
                    // index.css sets every menu row's fill and ink, so the chosen half needs `!`.
                    class="h-6 w-7 justify-center p-0 text-(--plane-text-tertiary)! data-checked:bg-(--plane-layer-3)! data-checked:text-(--plane-text-primary)! data-highlighted:text-(--plane-text-primary)! [&>span:first-child]:hidden"
                  >
                    <PlaneIcon name={option.icon} class="size-3.5" />
                  </DropdownMenuRadioItem>
                )}
              </For>
            </DropdownMenuRadioGroup>
          </div>
          <DropdownMenuSeparator class="my-1" />
          <DropdownMenuItem tone="neutral" class="gap-2 md:hidden" onSelect={props.onSupport}>
            <PlaneIcon name="support" class="size-3.5" />
            <span class="flex-1">{t("Support")}</span>
          </DropdownMenuItem>
          <DropdownMenuItem tone="neutral" class="gap-2" onSelect={() => navigate("/")}>
            <PlaneIcon name="home" class="size-3.5" />
            <span class="flex-1">{t("Homepage")}</span>
          </DropdownMenuItem>
          <DropdownMenuItem tone="neutral" class="gap-2" onSelect={() => void auth.signOut()}>
            <PlaneIcon name="log-out" class="size-3.5" />
            <span class="flex-1">{t("Log out")}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenu>
  );
}
