/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogPortal } from "@/components/ui/dialog";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { DashboardGroupLabel } from "@/components/dashboard/page-header";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { SkeletonBar } from "@/components/dashboard/page-skeleton";
import { cx } from "@/lib/cva";
import { intlLocale, t } from "@/lib/i18n";
import { zonedFormat } from "@/lib/time-zone";
import { useAuth } from "@/context/auth";
import { LEVEL_OF_PLAN, billingAccount, type BillingSummary } from "@/lib/billing";
import { formatPrice, planOfLevel } from "@/lib/plans";
import {
  For,
  Show,
  children,
  createEffect,
  createMemo,
  createResource,
  createSignal,
  onCleanup,
  type JSX,
} from "solid-js";
import { Separator } from "../ui/separator";
import { Switch, SwitchControl, SwitchInput, SwitchLabel, SwitchThumb } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipPortal, TooltipTrigger } from "@/components/ui/tooltip";
import { track } from "@/lib/analytics";
import { generateProjectName } from "@/lib/db";
import { cachedProjectCover, isUprightCover, loadProjectCover } from "@/projects";
import {
  createProject,
  deleteProject,
  ensureProjectsRoot,
  eraseProject,
  type ProjectInfo,
} from "@/projects";


type DashboardLabelValueProps = {
  label: JSX.Element;
  value?: JSX.Element;
  labelClass?: string;
  valueClass?: string;
};

export function DashboardLabelValue(props: DashboardLabelValueProps) {
  return (
    <div class="flex min-w-0 flex-1 flex-col gap-0.5">
      <p class={cx("text-foreground text-[14px] leading-5", props.labelClass)}>
        {props.label}
      </p>
      <Show when={props.value}>
        <p class={cx("text-muted-foreground text-[13px] leading-5", props.valueClass)}>
          {props.value}
        </p>
      </Show>
    </div>
  );
}

type DashboardSurfaceCardProps = {
  class?: string;
  children: JSX.Element;
};

export function DashboardSurfaceCard(props: DashboardSurfaceCardProps) {
  return (
    <div class={cx("rounded-xl bg-(--plane-layer-1) p-5", props.class)}>
      {props.children}
    </div>
  );
}

type DashboardTitledSectionProps = {
  title: string;
  description?: string;
  hint?: string;
  action?: JSX.Element;
  class?: string;
  children: JSX.Element;
};


export function DashboardTitledSection(props: DashboardTitledSectionProps) {
  return (
    <section class={cx("flex flex-col gap-3.5", props.class)}>
      <div class="flex flex-col gap-1">
        <DashboardGroupLabel large action={props.description ? undefined : props.action}>
          <Show when={props.hint} fallback={props.title}>
            {(hint) => (
              <Tooltip placement="top-start">
                <TooltipTrigger as="span" tabIndex={0} class="inline-block cursor-help border-b border-dotted border-(--plane-text-placeholder) pb-px outline-none focus-ring">
                  {props.title}
                </TooltipTrigger>
                <TooltipPortal>
                  <TooltipContent class="block max-w-64 py-1.5 text-wrap">{hint()}</TooltipContent>
                </TooltipPortal>
              </Tooltip>
            )}
          </Show>
        </DashboardGroupLabel>
        <Show when={props.description}>
          <div class="flex items-center gap-2">
            <p class="min-w-0 flex-1 text-[13px] leading-5 text-muted-foreground">{props.description}</p>
            {props.action}
          </div>
        </Show>
      </div>
      {props.children}
    </section>
  );
}

type DashboardSurfaceSectionProps = {
  title: string;
  description?: string;
  hint?: string;
  class?: string;
  children: JSX.Element;
};

export function DashboardSurfaceSection(props: DashboardSurfaceSectionProps) {
  return (
    <DashboardTitledSection title={props.title} description={props.description} hint={props.hint} class={props.class}>
      <DashboardSurfaceCard class="flex flex-col gap-4">
        {props.children}
      </DashboardSurfaceCard>
    </DashboardTitledSection>
  );
}

type DashboardScrollViewProps = {
  class?: string;
  children: JSX.Element;
};

export function DashboardScrollView(props: DashboardScrollViewProps) {
  return (
    <div class={cx("min-h-0 flex-1 overflow-y-auto px-6 pt-12 pb-16 max-md:px-4 max-md:pt-6", props.class)}>
      <div class="mx-auto flex w-full max-w-3xl flex-col gap-10">{props.children}</div>
    </div>
  );
}

type DashboardFormModalProps = {
  open: boolean;
  title: string;
  onClose: () => void;
  footer: JSX.Element;
  children: JSX.Element;
};

export function DashboardFormModal(props: DashboardFormModalProps) {
  const handleOpenAutoFocus = (event: Event) => {
    event.preventDefault();
    const container = event.currentTarget as HTMLElement;

    queueMicrotask(() => {
      container.querySelector<HTMLInputElement>(
        '[data-slot="text-field-input"]:not([disabled])',
      )?.focus();
    });
  };

  const handleOpenChange = (open: boolean) => {
    if (!open) props.onClose();
  };

  return (
    <Dialog open={props.open} preventScroll={false} onOpenChange={handleOpenChange}>
      <DialogPortal>
        <DialogContent
          onOpenAutoFocus={handleOpenAutoFocus}
          showCloseButton={false}
          class="w-77 max-w-11/12 max-h-11/12 overflow-hidden rounded-xl border-border p-0 gap-0"
        >
          <div class="flex max-h-full flex-col gap-4 px-2 py-0">
            <div class="flex w-full items-center gap-2 border-b border-border pl-2 pr-0 py-2">
              <div class="min-w-0 flex-1">
                <p class="truncate text-foreground text-xs">
                  {props.title}
                </p>
              </div>
              <Tooltip>
                <TooltipTrigger
                  as={Button}
                  size="icon"
                  variant="ghost"
                  class="text-muted-foreground"
                  onClick={props.onClose}
                >
                  <Icon name="close-remove" class="text-foreground" />
                </TooltipTrigger>
                <TooltipContent>{t("Close")}</TooltipContent>
              </Tooltip>
            </div>

            <div class="flex min-h-0 w-full flex-col gap-6 overflow-y-auto px-2 py-0">
              {props.children}
            </div>

            <div class="flex w-full items-center justify-end border-t border-border px-1 py-3">
              <div class="flex items-center gap-2">
                {props.footer}
              </div>
            </div>
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

type DashboardPlanDetailsProps = {
  details: readonly {
    label: JSX.Element;
    value?: JSX.Element;
  }[];
};

export function DashboardPlanDetails(props: DashboardPlanDetailsProps) {
  return (
    <div class="flex min-w-0 flex-1 flex-col gap-4 md:flex-row md:items-center md:gap-4">
      <For each={props.details}>
        {(detail, index) => (
          <>
            <DashboardLabelValue
              label={detail.label}
              value={detail.value}
              labelClass="truncate"
              valueClass="truncate"
            />
            <Show when={index() < props.details.length - 1}>
              <div class="hidden h-8 w-px shrink-0 bg-border md:block" />
            </Show>
          </>
        )}
      </For>
    </div>
  );
}

export function DashboardFreePlanDetails() {
  return (
    <DashboardPlanDetails
      details={[
        { label: t("Free"), value: formatPrice(0) },
      ]}
    />
  );
}

const RENEWAL_DATE_FORMAT = zonedFormat({
  month: "long",
  day: "numeric",
  year: "numeric",
});

function formatCurrency(amountCents: number, currency: string) {
  return new Intl.NumberFormat(intlLocale(), {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(amountCents / 100);
}

/** Shared with whoever shows the plan, so a change there shows here too. */
export type BillingSummarySource = { loaded: () => boolean; summary: () => BillingSummary | undefined };

export function DashboardProPlanDetails(props: { source?: BillingSummarySource }) {
  const auth = useAuth();
  const [account] = createResource(
    () => (props.source ? undefined : true),
    () => billingAccount().catch(() => null),
  );
  // Drawn at once, with grey lines until the plan is in.
  const loaded = () => (props.source ? props.source.loaded() : account.state === "ready");
  const summary = () => (props.source ? props.source.summary() : loaded() ? account.latest?.summary ?? undefined : undefined);

  const priceLabel = (s: BillingSummary) => {
    const price = formatCurrency(s.amount, s.currency);
    return s.billingPeriod === "year" ? t("{price}/yr", { price }) : t("{price}/mo", { price });
  };

  return (
    <Show
      when={loaded()}
      fallback={
        <DashboardPlanDetails
          details={[
            { label: <SkeletonBar class="my-0.5 h-3 w-16" />, value: <SkeletonBar class="my-0.5 h-3 w-20" /> },
            { label: <SkeletonBar class="my-0.5 h-3 w-12" />, value: <SkeletonBar class="my-0.5 h-3 w-28" /> },
          ]}
        />
      }
    >
      {/* Billing can be down, or a plan can have no subscription behind it, but the account still knows its level. */}
      <Show when={summary()} fallback={<DashboardPlanDetails details={[{ label: t(planOfLevel(auth.accessLevel()).name) }]} />}>
        {(s) => (
          <DashboardPlanDetails
            details={[
              { label: t(planOfLevel(LEVEL_OF_PLAN[s().plan]).name), value: priceLabel(s()) },
              { label: s().cancelAtPeriodEnd ? t("Ends") : s().trialEnd ? t("Free trial until") : t("Renews"), value: RENEWAL_DATE_FORMAT.format(new Date(s().trialEnd ?? s().currentPeriodEnd)) },
            ]}
          />
        )}
      </Show>
    </Show>
  );
}

type DashboardDividedStackProps = {
  class?: string;
  spacing?: "tight" | "loose";
  children: JSX.Element;
};

export function DashboardDividedStack(props: DashboardDividedStackProps) {
  const resolved = children(() => props.children);
  const items = () =>
    resolved.toArray().filter((item) => item != null && typeof item !== "boolean");
  const isLoose = () => props.spacing === "loose";

  return (
    <div
      class={cx("flex flex-col", props.class)}
      classList={{
        "gap-0": isLoose(),
        "gap-4": !isLoose(),
      }}
    >
      <For each={items()}>
        {(item, index) => (
          <>
            {item}
            <Show when={index() < items().length - 1}>
              <Show when={isLoose()} fallback={<Separator class="bg-(--plane-border-subtle-1)" />}>
                <Separator class="my-4 bg-(--plane-border-subtle-1)" />
              </Show>
            </Show>
          </>
        )}
      </For>
    </div>
  );
}

type DashboardPlanSummaryCardProps = {
  action: JSX.Element;
  children: JSX.Element;
  class?: string;
};

export function DashboardPlanSummaryCard(props: DashboardPlanSummaryCardProps) {
  return (
    <DashboardSurfaceCard class={cx("flex flex-col gap-4", props.class)}>
      <div class="flex flex-col gap-4 md:flex-row md:items-center">
        {props.children}
        {props.action}
      </div>
    </DashboardSurfaceCard>
  );
}

type DashboardFeatureRowProps = {
  label: string;
};

export function DashboardFeatureRow(props: DashboardFeatureRowProps) {
  return (
    <div class="flex items-center gap-2">
      <span class="size-4 flex items-center justify-center text-primary overflow-clip">
        <Icon name="confirm-check" />
      </span>
      <p class="text-muted-foreground text-xs">
        {props.label}
      </p>
    </div>
  );
}

type DashboardInfoActionRowProps = {
  title: string;
  titleContent?: JSX.Element | string;
  description?: JSX.Element;
  action: JSX.Element;
  leading?: JSX.Element;
  /** "sm" lets a 24px icon overhang a 16px slot. */
  leadingSize?: "sm" | "md";
  layout?: "responsive" | "responsive-md" | "inline";
};

export function DashboardInfoActionRow(props: DashboardInfoActionRowProps) {
  const layoutClass = () => {
    if (props.layout === "inline") return "flex-row items-center gap-4";
    if (props.layout === "responsive-md") return "flex-col gap-4 md:flex-row md:items-center";
    return "flex-col gap-4 sm:flex-row sm:items-center";
  };

  const hasDescription = () => props.description !== undefined;
  const leadingAlignClass = () => {
    if (hasDescription()) return "items-start";
    return "items-center";
  };

  const renderTitleText = (value: string) => (
    <p
      class={cx(
        "text-[14px] leading-5 text-foreground",
        props.layout === "inline" ? "min-w-0 flex-1 truncate" : undefined,
      )}
    >
      {value}
    </p>
  );

  const titleContent = () => {
    const content = props.titleContent;

    if (content === undefined) return renderTitleText(props.title);
    if (typeof content === "string" || typeof content === "number") {
      return renderTitleText(String(content));
    }

    return content;
  };

  const textContent = () => (
    <div class="flex min-w-0 flex-1 flex-col gap-0.5">
      {titleContent()}
      <Show when={props.description}>
        <p class="text-muted-foreground text-[13px] leading-5">
          {props.description}
        </p>
      </Show>
    </div>
  );

  return (
    <div class={cx("flex", layoutClass())}>
      <Show
        when={props.leading}
        fallback={
          textContent()
        }
      >
        <div class={cx("flex min-w-0 flex-1 gap-3", leadingAlignClass())}>
          <span
            class={cx(
              // Flex centring overhangs an oversized icon evenly on every side; a
              // grid track would grow to fit it and pin it to the top-left.
              "flex shrink-0 items-center justify-center text-muted-foreground",
              props.leadingSize === "sm" ? "size-4" : "size-6",
            )}
          >
            {props.leading}
          </span>
          {textContent()}
        </div>
      </Show>

      {props.action}
    </div>
  );
}

export function DashboardToggleRow(props: { title: string; description?: JSX.Element; checked: boolean; disabled?: boolean; label?: string; onChange(checked: boolean): void }) {
  return (
    <Switch checked={props.checked} disabled={props.disabled} onChange={props.onChange} class="flex items-center gap-4">
      <SwitchLabel class="min-w-0 flex-1 cursor-pointer pr-4 font-normal">
        <span class="block text-[14px] leading-5 text-foreground">{props.title}</span>
        <Show when={props.description}>
          <span class="mt-0.5 block text-[13px] leading-5 text-muted-foreground">{props.description}</span>
        </Show>
      </SwitchLabel>
      <SwitchInput aria-label={props.label ?? props.title} />
      <SwitchControl variant="compact">
        <SwitchThumb variant="compact" />
      </SwitchControl>
    </Switch>
  );
}

type DashboardCardButtonProps = {
  active?: boolean;
  /** Set on project cards so a drag can tell them from New project. */
  marqueeIndex?: number;
  "aria-disabled"?: boolean;
  onClick?(event?: MouseEvent): void;
  onDoubleClick?(): void;
  onEscape?(): void;
  onDelete?(): void;
  children: JSX.Element;
  class?: string;
};

export function DashboardCardButton(props: DashboardCardButtonProps) {
  const handleKeyDown: JSX.EventHandlerUnion<HTMLDivElement, KeyboardEvent> = (event) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter") {
      const activate = props.onDoubleClick ?? props.onClick;
      if (!activate) return;

      event.preventDefault();
      activate();
      return;
    }

    if (event.key === " ") {
      if (!props.onClick) return;

      event.preventDefault();
      props.onClick();
      return;
    }

    if (event.key === "Escape") {
      if (!props.onEscape) return;

      event.preventDefault();
      props.onEscape();
      return;
    }

    if (event.key === "Backspace" || event.key === "Delete") {
      if (!props.onDelete) return;

      event.preventDefault();
      props.onDelete();
    }
  };

  return (
    <div
      data-slot="card-button"
      data-marquee-index={props.marqueeIndex}
      role="button"
      tabIndex={props["aria-disabled"] ? -1 : 0}
      aria-disabled={props["aria-disabled"] || undefined}
      onClick={props.onClick}
      onDblClick={props.onDoubleClick}
      onKeyDown={handleKeyDown}
      class={cx(
        "depth-card depth-unlit flex min-w-0 flex-col gap-3 rounded-xl px-2 pt-2 pb-3 text-left outline-none focus-ring group",
        props.active && "bg-primary/15 ring-1 ring-inset ring-primary",
        props.class,
      )}
    >
      {props.children}
    </div>
  );
}

function surfaceBehind(element: HTMLElement) {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const colour = getComputedStyle(node).backgroundColor;
    if (colour && colour !== "transparent" && !/^rgba\(.*,\s*0\)$/.test(colour)) return colour;
  }
  return getComputedStyle(document.body).backgroundColor;
}

export function setCardPileDragImage(event: DragEvent, cards: HTMLElement[], count: number) {
  const top = cards[0];
  if (!event.dataTransfer || !top || count < 2) return;

  const scale = 0.5;
  const rect = top.getBoundingClientRect();
  const width = rect.width * scale;
  const height = rect.height * scale;
  // Room for the tipped cards' corners and the badge, which the picture would clip.
  const pad = 16;
  const pile = document.createElement("div");
  pile.setAttribute("aria-hidden", "true");
  Object.assign(pile.style, {
    position: "fixed",
    left: `${event.clientX}px`,
    top: `${event.clientY}px`,
    width: `${width + pad * 2}px`,
    height: `${height + pad * 2}px`,
    pointerEvents: "none",
    zIndex: "2147483647",
  });

  // One group, so the cards fade together rather than showing through each other.
  const stack = document.createElement("div");
  Object.assign(stack.style, { position: "absolute", inset: "0", opacity: "0.7" });
  pile.append(stack);

  const surface = surfaceBehind(top);
  const radius = parseFloat(getComputedStyle(top).borderRadius) * scale;
  const layers = Array.from({ length: Math.min(count, 3) }, (_, index) => cards[index] ?? top);
  const tilts = [0, 3, -3];
  for (let index = layers.length - 1; index >= 0; index--) {
    const layer = document.createElement("div");
    Object.assign(layer.style, {
      position: "absolute",
      left: `${pad}px`,
      top: `${pad}px`,
      width: `${width}px`,
      height: `${height}px`,
      borderRadius: `${radius}px`,
      backgroundColor: surface,
      transform: `rotate(${tilts[index]}deg)`,
    });
    const copy = layers[index].cloneNode(true) as HTMLElement;
    copy.removeAttribute("data-marquee-index");
    copy.removeAttribute("data-slot");
    // zoom, not a transform: the picture is cut to the laid-out box.
    Object.assign(copy.style, { width: `${rect.width}px`, height: `${rect.height}px`, transform: "none", zoom: String(scale) });
    layer.append(copy);
    stack.append(layer);
  }

  const badge = document.createElement("span");
  badge.className =
    "absolute flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-medium text-primary-foreground tabular-nums";
  Object.assign(badge.style, { top: `${pad - 8}px`, left: `${pad + width - 12}px` });
  badge.textContent = count.toLocaleString(intlLocale());
  pile.append(badge);

  document.body.append(pile);
  event.dataTransfer.setDragImage(pile, pad - 10, pad - 10);
  // The browser has its picture once dragstart returns; gone before anything paints.
  requestAnimationFrame(() => pile.remove());
}

type DashboardCardPreviewProps = {
  children?: JSX.Element;
  class?: string;
};

export function DashboardCardPreview(props: DashboardCardPreviewProps) {
  return (
    <div
      data-slot="card-preview"
      class={cx(
        "bg-canvas relative aspect-video w-full overflow-hidden rounded-md border border-border transition-colors group-hover:border-(--border-input)",
        props.class,
      )}
    >
      {props.children}
    </div>
  );
}

/** Over a card's picture while it's pointed at: what pressing the card does. */
export function CardAction(props: { label: string; small?: boolean }) {
  return (
    <span class="pointer-events-none absolute inset-0 grid place-items-center bg-black/30 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none pointer-coarse:hidden" aria-hidden="true">
      <span class={cx("flex items-center rounded-md bg-white font-semibold whitespace-nowrap text-black", props.small ? "h-6 px-2 text-[10px]" : "h-8 px-3.5 text-xs")}>{props.label}</span>
    </span>
  );
}

type DashboardCardMetaProps = {
  title: string;
  subtitle?: string;
};

export function DashboardCardMeta(props: DashboardCardMetaProps) {
  const hasSubtitle = () => props.subtitle !== undefined;

  return (
    <div class="flex flex-col gap-1 px-2">
      <p class="min-w-0 truncate text-xs font-medium text-foreground">
        {props.title}
      </p>
      <p
        class="min-w-0 truncate text-xs   text-muted-foreground"
        classList={{ "opacity-0": !hasSubtitle() }}
        aria-hidden={hasSubtitle() ? undefined : "true"}
      >
        {props.subtitle ?? "\u00A0"}
      </p>
    </div>
  );
}

export function createBackgroundClickHandler(onCLick: () => void): JSX.EventHandlerUnion<HTMLDivElement, MouseEvent> {
  return (event) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('[data-slot="card-button"]')) return;

    onCLick();
  };
}

/** Null when the user is asked where to put the project and declines. */
export async function createNewProject(): Promise<ProjectInfo | null> {
  if (!(await ensureProjectsRoot())) return null;

  const project = await createProject(generateProjectName());
  track("project_created");
  return project;
}

/** In the browser the files stay for 30 days, and the cached bundle stays so a restore opens as before. */
export async function trashProject(project: ProjectInfo): Promise<void> {
  await deleteProject(project.dir);
  track("project_deleted");
}

export async function eraseTrashedProject(project: ProjectInfo): Promise<void> {
  await eraseProject(project);
  track("project_deleted");
}


type DashboardViewSectionProps = {
  children: JSX.Element;
  class?: string;
  onBackgroundClick?(): void;
  onPointerDown?(event: PointerEvent): void;
  /** Keeps the grid from highlighting text during a selection drag. */
  selecting?: boolean;
  /** Cards as big as Clip Studio's streams. */
  big?: boolean;
  /** No cards: `children` have the whole page to themselves. */
  empty?: boolean;
};

export function DashboardViewSection(props: DashboardViewSectionProps) {
  const handleClick = createBackgroundClickHandler(() =>
    props.onBackgroundClick?.(),
  );

  return (
    <div class={cx("flex min-h-0 flex-1 flex-col pt-5", props.class)}>
      {/* pt-1 inside the scroll area: a hovered card lifts 1px, which would clip
          the top of its ring against the scroll edge. */}
      <div
        class={cx("min-h-0 flex-1 overflow-y-auto px-4 pt-1", props.selecting && "select-none")}
        onClick={handleClick}
        onPointerDown={props.onPointerDown}
      >
        <div
          data-slot="card-grid"
          class={props.empty ? "flex min-h-full flex-col" : cx("grid content-start items-start gap-x-0.5 gap-y-3", props.big ? "grid-cols-[repeat(auto-fill,minmax(280px,1fr))]" : "grid-cols-[repeat(auto-fill,minmax(220px,1fr))]")}
        >
          {props.children}
        </div>
      </div>
    </div>
  );
}

/** Every refresh reads the projects as new objects; going by folder keeps the cards on screen instead of drawing them all again. */
export function EachProject<T extends { dir: string }>(props: { each: T[]; fallback?: JSX.Element; children: (project: () => T, index: () => number) => JSX.Element }) {
  const byDir = createMemo(() => new Map(props.each.map((project) => [project.dir, project])));
  return (
    <For each={props.each.map((project) => project.dir)} fallback={props.fallback}>
      {(dir, index) => {
        const project = createMemo<T>((last) => byDir().get(dir) ?? last, byDir().get(dir)!);
        return props.children(project, index);
      }}
    </For>
  );
}

/** On a project's card while there's nothing in it to show. */
export function EmptyProjectCover() {
  return <PlaneIcon name="project" class="absolute inset-0 m-auto size-6 text-(--plane-text-placeholder)" />;
}

/** A full canvas shot is scaled down before it shows, so the grid doesn't hitch while the browser decodes it. */
export function DashboardProjectThumbnail(props: { cover: Blob | null; cacheKey: string; fallback?: JSX.Element; /** Shows an upright video from top to bottom, over a blurred copy of itself, instead of a slice of it. */ whole?: boolean }) {
  const [url, setUrl] = createSignal<string | null | undefined>(
    props.cover ? cachedProjectCover(props.cacheKey, props.cover) : null,
  );
  const apart = () => props.whole && isUprightCover(url() ?? "");

  createEffect(() => {
    const blob = props.cover;
    if (!blob) {
      setUrl(null);
      return;
    }

    const hit = cachedProjectCover(props.cacheKey, blob);
    if (hit !== undefined) {
      setUrl(hit);
      return;
    }

    let cancelled = false;
    void loadProjectCover(props.cacheKey, blob).then((next) => {
      if (!cancelled) setUrl(next);
    });
    onCleanup(() => {
      cancelled = true;
    });
  });

  return (
    <Show when={url()} fallback={url() === null ? props.fallback : undefined}>
      <Show when={apart()}>
        <img src={url()!} alt="" class="absolute inset-0 size-full scale-125 object-cover blur-lg brightness-50" draggable={false} />
      </Show>
      <img
        src={url()!}
        alt=""
        class={cx("absolute inset-0 size-full", apart() ? "object-contain" : "object-cover")}
        draggable={false}
      />
    </Show>
  );
}
