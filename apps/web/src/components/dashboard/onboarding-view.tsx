/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Match, Show, Switch, createEffect, createMemo, createSignal, on, onCleanup, onMount, type JSX } from "solid-js";

import { PLATFORMS } from "@/components/calendar/utils";
import { linkSource, SOURCE_NAMES } from "@/components/clips/sources";
import { PLATFORMS as STREAM_SOURCES } from "@/components/clips/source-mark";
import { PlatformLogo } from "@/components/publish/controls";
import { Switch as Toggle, SwitchControl, SwitchInput, SwitchLabel, SwitchThumb } from "@/components/ui/switch";
import { useAuth } from "@/context/auth";
import { cx } from "@/lib/cva";
import { liveThemeSpec } from "@/lib/app-theme";
import { dashboardRailLabels, dashboardTheme, setDashboardRailLabels, setDashboardTheme, type DashboardTheme } from "@/lib/dashboard-theme";
import { msg, t } from "@/lib/i18n";
import { smoothly } from "@/lib/motion";
import { ONBOARDING_STEPS, onboardingStep, setOnboardingStep, type OnboardingStep } from "@/lib/onboarding";
import { isPhone } from "@/lib/phone";
import { loadQueueSlots, queueSlots } from "@/lib/queue-slots";
import { PUBLISHING_PLATFORMS } from "@/lib/social";
import { accountLabel, connectionsFor, socialConnections } from "@/lib/social-connections";
import { MOST_CHANNELS, loadStreamChannels, saveStreamChannel, streamChannels } from "@/lib/stream-channels";
import { ClipsRefused, fetchChannel, type StreamSource } from "@/lib/stream-clips";
import { resolvePalette } from "@/lib/theme-palette";
import { activeWorkspace, shownWorkspaceName, updateWorkspace, type Workspace } from "@/lib/workspaces";

import { createConnectFlow } from "./connections-view";
import { LanguagePicker } from "./language-picker";
import { OnboardingSky } from "./onboarding-preview";
import { HomeToolCard, TOOLS, type Tool } from "./home-tools";
import { PlaneIcon } from "./plane-icons";
import { ThemeDashboardArt } from "./theme-art";
import { CLOSED_VIEWS, type DashboardView } from "./types";

const ROWS = "flex flex-col divide-y divide-(--plane-border-subtle)";

// The sign-in page's controls, on the dashboard's tokens so they follow its theme.
const BUTTON =
  "press flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-[8px] px-4 text-[15px] font-medium tracking-[-0.15px] outline-none focus-ring disabled:pointer-events-none disabled:opacity-50";
const INK = `${BUTTON} bg-(--plane-text-primary) text-(--plane-surface-1) hover:opacity-85`;
const QUIET = `${BUTTON} bg-(--plane-layer-transparent-active) text-(--plane-text-primary) hover:bg-(--plane-layer-transparent-hover)`;
const FIELD =
  "h-11 w-full rounded-[8px] bg-transparent px-4 text-[15px] text-(--plane-text-primary) outline-none inset-ring inset-ring-(--plane-border-strong) transition-shadow placeholder:text-(--plane-text-placeholder) focus:inset-ring-(--plane-accent-primary)";
const CORNER = "press inline-flex h-9 cursor-pointer items-center rounded-[8px] text-[14px] outline-none focus-ring";
/** One width, so the column of buttons lines up whatever each one says. */
const ROW_ACTION =
  "press h-8 min-w-[5.75rem] shrink-0 cursor-pointer rounded-[8px] bg-(--plane-layer-transparent-active) px-2.5 text-[13px] font-medium text-(--plane-text-primary) outline-none hover:bg-(--plane-layer-transparent-hover) focus-ring max-[360px]:min-w-[4.25rem]";

const LOOKS: { value: DashboardTheme; label: string }[] = [
  { value: "light", label: msg("Light") },
  { value: "dark", label: msg("Dark") },
];

const SEGMENT = "cursor-pointer rounded-[6px] text-[14px] font-medium outline-none transition-colors focus-ring";

function SettingSwitch(props: { label: string; checked: boolean; onChange(checked: boolean): void }) {
  return (
    <Toggle checked={props.checked} onChange={props.onChange} class="flex h-11 items-center gap-3 px-4">
      <SwitchLabel class="min-w-0 flex-1 cursor-pointer text-[14px] leading-5 font-medium text-(--plane-text-primary)">{props.label}</SwitchLabel>
      <SwitchInput />
      <SwitchControl variant="compact" class="cursor-pointer">
        <SwitchThumb variant="compact" />
      </SwitchControl>
    </Toggle>
  );
}

function ChoiceCells(props: { label: string; children: JSX.Element }) {
  return (
    <div role="radiogroup" aria-label={props.label} class="grid grid-cols-2 gap-3">
      {props.children}
    </div>
  );
}

function ChoiceCell(props: { label: string; selected: boolean; onSelect(): void; children: JSX.Element }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={props.selected}
      class="group flex min-w-0 cursor-pointer flex-col items-center gap-2.5 rounded-[8px] outline-none focus-ring"
      onClick={props.onSelect}
    >
      <span
        class={cx(
          "w-full overflow-hidden rounded-[8px] ring-1 transition-shadow",
          props.selected ? "ring-2 ring-(--plane-accent-primary)" : "ring-(--plane-border-subtle-1) group-hover:ring-(--plane-border-strong)",
        )}
      >
        {props.children}
      </span>
      <span
        class={cx(
          "max-w-full truncate text-[14px] leading-5 font-medium",
          props.selected ? "text-(--plane-text-primary)" : "text-(--plane-text-secondary)",
        )}
      >
        {props.label}
      </span>
    </button>
  );
}

function NetworkRow(props: { id: (typeof PLATFORMS)[number]["id"]; name: string; locked: boolean; onConnect(): void; onUpgrade(): void }) {
  const accounts = () => connectionsFor(props.id);
  return (
    <div class="flex h-11 items-center gap-2.5">
      {/* YouTube's logo is wider than the rest: the names still start in one line. */}
      <span class="grid w-[30px] shrink-0 place-items-center">
        <PlatformLogo id={props.id} class="size-6 rounded-md" />
      </span>
      <p class="shrink-0 text-[14px] leading-5 font-medium text-(--plane-text-primary)">{props.name}</p>
      {/* A count from two accounts up, so a row keeps its height however many there are. */}
      <div class="flex min-w-0 flex-1 items-center justify-end gap-1.5 text-[13px] text-(--plane-text-tertiary)" title={accounts().map(accountLabel).join(", ")}>
        <Show when={accounts().length > 0}>
          <span class="size-1.5 shrink-0 rounded-full bg-meter-green" />
          <span class="truncate">{(accounts().length === 1 && accountLabel(accounts()[0]!)) || t("{count, plural, one {# account} other {# accounts}}", { count: accounts().length })}</span>
        </Show>
      </div>
      <Switch>
        <Match when={props.locked}>
          <button type="button" class={ROW_ACTION} onClick={props.onUpgrade}>
            {t("Upgrade")}
          </button>
        </Match>
        <Match when={accounts().length > 0}>
          <button type="button" class={ROW_ACTION} aria-label={`${t("Add account")}: ${props.name}`} onClick={props.onConnect}>
            {t("Add")}
          </button>
        </Match>
        <Match when={true}>
          <button type="button" class={ROW_ACTION} onClick={props.onConnect}>
            {t("Connect")}
          </button>
        </Match>
      </Switch>
    </div>
  );
}

const toolIcon = (open: Tool["open"]) => TOOLS.find((tool) => tool.open === open)!.icon;

const AGENT_ICON = () => (
  <>
    <path class="s" d="M14 4l2.6 6.4L23 13l-6.4 2.6L14 22l-2.6-6.4L5 13l6.4-2.6z" />
    <path class="s" d="M24.5 19l1.3 3.2 3.2 1.3-3.2 1.3-1.3 3.2-1.3-3.2-3.2-1.3 3.2-1.3z" />
  </>
);

type NextStep = { title: string; hue: number; icon: () => JSX.Element; view: DashboardView };

/** Four cards, so the grid stays two full rows; Auto-schedule fills in for one this person can't use. */
function nextSteps(): NextStep[] {
  const steps: NextStep[] = [];
  if (!CLOSED_VIEWS.includes("clips")) steps.push({ title: t("Find clips"), hue: 300, icon: toolIcon("clips"), view: "clips" });
  steps.push({ title: t("Plan a post"), hue: 85, icon: toolIcon("calendar"), view: "new-post" });
  // The editor needs a computer.
  if (!isPhone()) steps.push({ title: t("Edit a video"), hue: 155, icon: toolIcon("editor"), view: "projects" });
  steps.push({ title: t("Connect an AI agent"), hue: 200, icon: AGENT_ICON, view: "mcp" });
  if (steps.length < 4) steps.push({ title: t("Auto-schedule"), hue: 45, icon: toolIcon("queue"), view: "queue" });
  return steps;
}

export function DashboardOnboardingView(props: { onDone(view?: DashboardView): void }) {
  const auth = useAuth();
  const userId = auth.user()!.id;
  const flow = createConnectFlow({ onUpgrade: () => props.onDone("billing") });

  const steps = () => ONBOARDING_STEPS.filter((row) => !(row === "stream" && CLOSED_VIEWS.includes("clips")));
  const step = (): OnboardingStep => {
    const saved = onboardingStep(userId) ?? ONBOARDING_STEPS[0];
    return steps().includes(saved) ? saved : "accounts";
  };
  const stepIndex = () => steps().indexOf(step());
  const goTo = (next: OnboardingStep) => smoothly(() => setOnboardingStep(userId, next), "moving-step");
  const goBack = () => goTo(steps()[stepIndex() - 1]!);
  const goNext = () => goTo(steps()[stepIndex() + 1]!);

  const savedName = createMemo(() => shownWorkspaceName(activeWorkspace().name));
  const [name, setName] = createSignal(savedName());
  const [nameError, setNameError] = createSignal<string>();
  // The account's copy can arrive after this opens, on a new device, and the language can change. Typing wins over both.
  let lastSavedName = savedName();
  createEffect(
    on(
      savedName,
      (next) => {
        if (name() === lastSavedName) setName(next);
        lastSavedName = next;
      },
      { defer: true },
    ),
  );

  const wide = window.matchMedia("(min-width: 1024px)");
  const [isWide, setIsWide] = createSignal(wide.matches);
  const onWidth = (event: MediaQueryListEvent) => setIsWide(event.matches);
  wide.addEventListener("change", onWidth);
  onCleanup(() => wide.removeEventListener("change", onWidth));

  const nameChanged = () => name().trim() !== savedName();
  /** One the person has made theirs stops wearing the plan.video mark. */
  const shownWorkspace = (): Workspace => {
    const row = activeWorkspace();
    return { ...row, name: name(), icon: row.icon ?? (nameChanged() ? { type: "letters" } : undefined) };
  };

  const saveWorkspace = () => {
    if (!nameChanged()) return true;
    const row = activeWorkspace();
    const failure = updateWorkspace(row.id, { name: name(), ...(row.icon ? {} : { icon: { type: "letters" as const } }) });
    setNameError(failure);
    return !failure;
  };

  createEffect(() => loadQueueSlots(auth.ownerId()));

  createEffect(() => loadStreamChannels(userId));
  const [streamSource, setStreamSource] = createSignal<StreamSource>("twitch");
  const [channel, setChannel] = createSignal("");
  const [channelError, setChannelError] = createSignal("");
  const [lookingUp, setLookingUp] = createSignal(false);

  const addChannel = async () => {
    const typed = channel().trim();
    if (!typed) return goNext();
    if (lookingUp()) return;
    setLookingUp(true);
    setChannelError("");
    try {
      const listing = await fetchChannel(streamSource(), typed);
      if (!saveStreamChannel({ ...listing.channel, own: true })) {
        setChannelError(t("You can add up to {count} channels.", { count: MOST_CHANNELS }));
        return;
      }
      setChannel("");
      goNext();
    } catch (failure) {
      setChannelError(failure instanceof ClipsRefused ? failure.message : t("This channel couldn't be read. Try again in a moment."));
    } finally {
      setLookingUp(false);
    }
  };

  const next = () => {
    if (step() === "stream") return void addChannel();
    if (step() === "workspace" && !saveWorkspace()) return;
    goNext();
  };

  let heading: HTMLHeadingElement | undefined;
  let nameInput: HTMLInputElement | undefined;

  onMount(() => {
    // On a phone this would throw the keyboard over the page before it's been read.
    if (step() === "workspace" && !isPhone()) {
      nameInput?.focus();
      nameInput?.select();
    }
  });
  createEffect(
    on(
      step,
      () => heading?.focus({ preventScroll: true }),
      { defer: true },
    ),
  );

  const title = () => {
    switch (step()) {
      case "workspace":
        return t("Name your workspace");
      case "look":
        return t("Choose your look");
      case "accounts":
        return t("Connect your accounts");
      case "stream":
        return t("Where do you stream?");
      case "done":
        return t("{workspace} is ready", { workspace: shownWorkspaceName(activeWorkspace().name) });
    }
  };

  const description = () => {
    switch (step()) {
      case "workspace":
        return t("A workspace keeps one brand's or client's accounts and posts together. You can add more later.");
      case "look":
        return t("More color themes are waiting in Preferences.");
      case "stream":
        return t("Add your channel and Clip Studio will show your past streams, ready to turn into clips.");
      case "accounts":
        return t("Your posts go out from these accounts. You'll sign in on each network's own page and come back here.");
      case "done":
        return t("Pick where to start.");
    }
  };

  return (
    <div class="dashboard-shell flex h-dvh w-full min-h-0 overflow-hidden bg-(--plane-surface-1)!">
      <div class="relative flex min-w-0 flex-1 flex-col overflow-y-auto px-6">
        <Show when={stepIndex() > 0}>
          <button type="button" class={cx(CORNER, "absolute top-6 left-6 bg-(--plane-layer-transparent-active) pr-3.5 pl-2.5 text-(--plane-text-primary) hover:bg-(--plane-layer-transparent-hover)")} onClick={goBack}>
            <PlaneIcon name="chevron-left" class="size-4" />
            {t("Back")}
          </button>
        </Show>
        <div class="absolute top-6 right-6 flex h-9 items-center">
          <LanguagePicker />
        </div>

        <main class="mx-auto flex w-full max-w-[380px] flex-1 flex-col justify-center gap-6 pt-24 pb-10">
          <div class="step-heading flex flex-col text-center text-balance">
            <h1 ref={heading} tabindex="-1" class="text-[22px] leading-[27px] font-[520] tracking-[-0.35px] text-(--plane-text-primary) outline-none">
              {title()}
            </h1>
            <p class="mt-2 text-[15px] leading-[22px] text-(--plane-text-tertiary)">{description()}</p>
          </div>

          <div class="step-body">
            <Switch>
              <Match when={step() === "workspace"}>
                <form
                  id="onboarding-workspace"
                  class="flex flex-col gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (name().trim()) next();
                  }}
                >
                  <input
                    ref={nameInput}
                    class={FIELD}
                    maxLength={40}
                    aria-label={t("Workspace name")}
                    placeholder={t("Workspace name")}
                    value={name()}
                    aria-invalid={!!nameError()}
                    onInput={(event) => {
                      setName(event.currentTarget.value);
                      setNameError(undefined);
                    }}
                  />
                  <Show when={nameError()}>
                    <span role="alert" class="text-[13px] leading-[18px] text-(--plane-danger-text)">
                      {nameError()}
                    </span>
                  </Show>
                </form>
              </Match>

              <Match when={step() === "look"}>
                <div class="flex flex-col gap-4">
                  <ChoiceCells label={t("Mode")}>
                    <For each={LOOKS}>
                      {(look) => (
                        <ChoiceCell label={t(look.label)} selected={dashboardTheme() === look.value} onSelect={() => setDashboardTheme(look.value)}>
                          <ThemeDashboardArt palette={resolvePalette(liveThemeSpec(), look.value)} class="block aspect-[16/10] w-full" />
                        </ChoiceCell>
                      )}
                    </For>
                  </ChoiceCells>
                  {/* A phone has its tab bar instead of the side rail. */}
                  <Show when={!isPhone()}>
                    <div class="rounded-[8px] bg-(--plane-layer-transparent-hover)">
                      <SettingSwitch label={t("Icons only in the side rail")} checked={!dashboardRailLabels()} onChange={(iconsOnly) => setDashboardRailLabels(!iconsOnly)} />
                    </div>
                  </Show>
                </div>
              </Match>

              <Match when={step() === "accounts"}>
                <div class={ROWS}>
                  <For each={PLATFORMS.filter((item) => PUBLISHING_PLATFORMS.includes(item.id))}>
                    {(item) => <NetworkRow id={item.id} name={item.name} locked={flow.locked(item.id)} onConnect={() => flow.start(item.id)} onUpgrade={flow.upgrade} />}
                  </For>
                </div>
              </Match>

              <Match when={step() === "stream"}>
                <form
                  id="onboarding-stream"
                  class="flex flex-col gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    next();
                  }}
                >
                  <div role="radiogroup" aria-label={t("Platform")} class="relative grid h-11 grid-cols-3 gap-0.5 rounded-[8px] bg-(--plane-layer-3) p-1">
                    <span
                      aria-hidden="true"
                      class="absolute inset-y-1 left-1 w-[calc((100%-12px)/3)] rounded-[6px] bg-(--plane-layer-transparent-active) transition-transform duration-200 ease-out motion-reduce:transition-none"
                      style={{ transform: `translateX(calc(${STREAM_SOURCES.indexOf(streamSource())} * (100% + 2px)))` }}
                    />
                    <For each={STREAM_SOURCES}>
                      {(source) => (
                        <button
                          type="button"
                          role="radio"
                          aria-checked={streamSource() === source}
                          class={cx(
                            SEGMENT,
                            "relative",
                            streamSource() === source
                              ? "text-(--plane-text-primary)"
                              : "text-(--plane-text-secondary) hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary)",
                          )}
                          onClick={() => setStreamSource(source)}
                        >
                          {SOURCE_NAMES[source]}
                        </button>
                      )}
                    </For>
                  </div>
                  <input
                    class={FIELD}
                    aria-label={t("Channel")}
                    placeholder={t("Name or link")}
                    value={channel()}
                    spellcheck={false}
                    autocomplete="off"
                    aria-invalid={!!channelError()}
                    onInput={(event) => {
                      const typed = event.currentTarget.value;
                      setChannel(typed);
                      setChannelError("");
                      const from = linkSource(typed);
                      if (from) setStreamSource(from);
                    }}
                  />
                  <Show when={channelError()}>
                    <span role="alert" class="text-[13px] leading-[18px] text-(--plane-danger-text)">
                      {channelError()}
                    </span>
                  </Show>
                </form>
              </Match>

              <Match when={step() === "done"}>
                <div class="grid grid-cols-2 gap-3">
                  <For each={nextSteps()}>{(row) => <HomeToolCard title={row.title} hue={row.hue} icon={row.icon} onClick={() => props.onDone(row.view)} />}</For>
                </div>
              </Match>
            </Switch>
          </div>

          <div class="step-actions bg-(--plane-surface-1) max-lg:sticky max-lg:bottom-0 max-lg:py-3">
            <Switch>
              <Match when={step() === "done"}>
                <button type="button" class={INK} onClick={() => props.onDone("calendar")}>
                  {t("Go to my calendar")}
                </button>
              </Match>
              <Match when={(step() === "accounts" && socialConnections().length === 0) || (step() === "stream" && !channel().trim() && !streamChannels().length)}>
                <button type="button" class={QUIET} onClick={next}>
                  {t("Skip for now")}
                </button>
              </Match>
              <Match when={step() === "stream"}>
                <button type="submit" form="onboarding-stream" class={INK} disabled={lookingUp()}>
                  {lookingUp() ? t("Looking for it…") : t("Continue")}
                </button>
              </Match>
              <Match when={true}>
                <button type="button" class={INK} disabled={!name().trim()} onClick={next}>
                  {t("Continue")}
                </button>
              </Match>
            </Switch>
          </div>
        </main>

        <div
          role="progressbar"
          aria-label={t("Setup progress")}
          aria-valuemin={1}
          aria-valuemax={steps().length}
          aria-valuenow={stepIndex() + 1}
          class="flex shrink-0 items-center justify-center gap-2 pb-[max(2rem,env(safe-area-inset-bottom))]"
        >
          <For each={steps()}>{(row) => <span class={cx("size-1.5 rounded-full", row === step() ? "bg-(--plane-text-primary)" : "bg-(--plane-border-strong)")} />}</For>
        </div>
      </div>

      <Show when={isWide()}>
        <aside class="w-1/2 shrink-0 py-4 pr-4">
          <OnboardingSky workspace={shownWorkspace()} name={name().trim() || t("Workspace")} slots={queueSlots()} />
        </aside>
      </Show>

      {flow.modal()}
    </div>
  );
}
