/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createContext, createEffect, createSignal, useContext } from "solid-js";
import { createStore } from "solid-js/store";
import { toast } from "somoto";
import ChevronDownIcon from "lucide-solid/icons/chevron-down";
import { useWorld } from "@plan.video/koota-solid";
import { getActiveEntity, isScene } from "@plan.video/runtime";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  AddButton,
  MoreOptions,
  PickPanel,
  PickRow,
  PictureList,
  Row,
  Segmented,
  Stepper,
  Toggle,
  ToggleGrid,
  WeaponGrid,
  WeaponTile,
} from "./extension-ui";
import { addLabel, createKillfeedFeed, EffectToggles, feedDrag, KillList, SampleKill } from "./killfeed-feed";
import { PopoverTrigger } from "@/components/ui/popover";
import {
  DEFAULT_PLACEMENT,
  insertKillfeeds,
  type KillfeedAnimation,
  type KillfeedLayout,
  type KillfeedPlacement,
} from "@/engine/killfeed";
import { findKills, type SceneKill } from "@/engine/kill-scan";
import { DEFAULT_KILLFEED, KILLFEED_HEIGHT, KILLFEED_MAX_KILLS, renderKillfeed, type KillfeedPlayer, type KillfeedSpec } from "@/lib/killfeed";
import {
  KILLFEED_AGENTS,
  killfeedAgent,
  killfeedCategories,
  killfeedUi,
  killfeedWeapon,
  killfeedWeapons,
} from "@/lib/killfeed-assets";
import { plain, USUAL_NAME, type Feed } from "@/lib/killfeed-feed";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";

export const KILLFEED_DRAG_TYPE = "application/x-plan-killfeed";

/** A kill found in the video comes in when it happened there, in scene seconds. */
export type FeedKill = KillfeedSpec & { at?: number };

/** Kept across tab switches, so the next kill starts from the last one. */
const feed = createKillfeedFeed<FeedKill>({ ...structuredClone(DEFAULT_KILLFEED), killer: { agent: "Jett", name: "Jett" }, victim: { agent: "Omen", name: "Omen" } });
const [placement, setPlacement] = createStore<KillfeedPlacement>(structuredClone(DEFAULT_PLACEMENT));
/** Whether the picked kill shows its settings; kills found in a video start folded, so the whole list shows. */
const [open, setOpen] = createSignal(true);

const LAYOUTS: { id: KillfeedLayout; label: string }[] = [
  { id: "stacked", label: msg("Same size") },
  { id: "valorant", label: msg("In game") },
];

export type NameShown = "players" | "agents";

export const NAMES: { id: NameShown; label: string }[] = [
  { id: "players", label: msg("Players") },
  { id: "agents", label: msg("Agents") },
];

/** Whether the feed shows players' names or only their agents'; the names are kept either way. */
const [names, setNames] = createSignal<NameShown>("players");

const agentLabel = (player: KillfeedPlayer) => killfeedAgent(player.agent)?.name ?? player.agent;

/** The entry as it is drawn and added. */
function shown<T extends KillfeedSpec>(entry: T): T {
  if (names() === "players") return entry;
  return { ...entry, killer: { ...entry.killer, name: agentLabel(entry.killer) }, victim: { ...entry.victim, name: agentLabel(entry.victim) } };
}

export const ANIMATIONS: { id: KillfeedAnimation; label: string }[] = [
  { id: "none", label: msg("None") },
  { id: "slide", label: msg("Slide") },
  { id: "fade", label: msg("Fade") },
];

type KillType = "team" | "enemy" | "self";

const KILL_TYPES: { id: KillType; label: string }[] = [
  { id: "team", label: msg("Team") },
  { id: "enemy", label: msg("Enemy") },
  { id: "self", label: msg("Self") },
];

/** The feed whose picked kill the fields edit, and whether it shows players' names or agents'. */
const KillEditing = createContext<{ feed: Feed<FeedKill>; names: () => NameShown }>();
const useKillEditing = () => useContext(KillEditing)!;

type WeaponTab = "weapons" | "abilities";

const WEAPON_TABS: { id: WeaponTab; label: string }[] = [
  { id: "weapons", label: msg("Weapons") },
  { id: "abilities", label: msg("Abilities") },
];

const SPECIAL = { id: "special", label: msg("Special") };

const agentKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The agent called `name`, however its letters are cased or marked (KAY/O is Kayo). */
const agentNamed = (name: string) => KILLFEED_AGENTS.find((agent) => agentKey(agent.name) === agentKey(name));

const AGENT_OPTIONS = KILLFEED_AGENTS.map((agent) => ({ id: agent.name, label: agent.name, url: agent.icon }));

// The team colors as the panel shows them: deeper on a light panel, so the labels read.
const TEAL = "light-dark(#0E8F77, #57DEC4)";
const RED = "light-dark(#D63A37, #F05B58)";

type Role = "killer" | "victim";

const roleColor = (spec: FeedKill, role: Role) => ((role === "killer") !== spec.enemyKill ? TEAL : RED);

const nextKill = (copy: FeedKill) => {
  copy.kills = Math.min(KILLFEED_MAX_KILLS, copy.kills + 1);
  delete copy.at;
};

/** The name you gave yourself on a kill you made, if you did, so kills found in the video keep it. */
export function ownName(feed: Feed<FeedKill>): string | undefined {
  for (const entry of feed.entries()) {
    // A found kill's names were read off the video, not typed.
    if (!entry.highlight || entry.suicide || entry.at !== undefined) continue;
    const me = entry.enemyKill ? entry.victim : entry.killer;
    const name = me.name.trim();
    if (name && name !== USUAL_NAME && name.toLowerCase() !== me.agent.toLowerCase()) return name;
  }
  return undefined;
}

export function foundSpec(kill: SceneKill, me: string | undefined): FeedKill {
  // A name you typed yourself wins over the one read off the video; one that couldn't be read is the agent's.
  const player = (agent: string, mine: boolean, read: string | undefined): KillfeedPlayer => ({ agent, name: (mine && me) || read || agent });
  return {
    ...structuredClone(DEFAULT_KILLFEED),
    killer: player(kill.killer, !kill.death, kill.killerName),
    victim: player(kill.victim, kill.death, kill.victimName),
    weapon: kill.weapon,
    kills: Math.max(1, Math.min(KILLFEED_MAX_KILLS, kill.streak)),
    headshot: kill.headshot,
    enemyKill: kill.death,
    highlight: true,
    at: kill.at,
  };
}

const timed = () => feed.entries().some((entry) => entry.at !== undefined);

export function KillfeedPanel() {
  const world = useWorld();
  const [adding, setAdding] = createSignal(false);

  const add = async () => {
    setAdding(true);
    try {
      const entries = plain(feed.entries()).map(shown);
      const placed = await insertKillfeeds(world, entries, { placement, spacing: feed.spacing(), starts: entries.map((entry) => entry.at), centered: timed() });
      if (!placed.length) toast(t("Open a project first."));
    } catch (error) {
      toast.error(t("Could not add the killfeed"), { description: (error as Error).message });
    } finally {
      setAdding(false);
    }
  };

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="min-h-0 flex-1 overflow-y-auto">
        <div class="flex flex-col gap-5 px-3 pb-4 pt-3">
          <FindKills />
          <div class="flex flex-col gap-2">
            <Show when={!timed()}>
              <h3 class="text-xs text-muted-foreground">{t("Or make it yourself")}</h3>
            </Show>
            <KillList
              feed={feed}
              open={open()}
              onOpenChange={setOpen}
              draw={(entry, scale) => renderKillfeed(shown(entry), scale)}
              scale={1 / KILLFEED_HEIGHT}
              at={(entry) => entry.at}
              next={nextKill}
              onDragStart={handleDragStart}
            >
              <KillFields feed={feed} names={names} />
            </KillList>
          </div>

          <MoreOptions>
            <Row label={t("Layout")}>
              <Segmented options={LAYOUTS} value={placement.layout} onChange={(layout) => setPlacement("layout", layout)} />
            </Row>
            <Row label={t("Names")}>
              <Segmented options={NAMES} value={names()} onChange={setNames} label={t("Names")} />
            </Row>
            <Row label={t("Animation")}>
              <Segmented options={ANIMATIONS} value={placement.animation} onChange={(animation) => setPlacement("animation", animation)} />
            </Row>
            <EffectToggles placement={placement} onChange={(key, on) => setPlacement(key, on)} />
          </MoreOptions>
        </div>
      </div>

      <AddButton
        label={
          timed()
            ? t("{count, plural, one {Add # kill where it happens} other {Add # kills where they happen}}", { count: feed.entries().length })
            : addLabel(feed)
        }
        busy={adding()}
        onClick={() => void add()}
      />
    </div>
  );
}

/** The picked kill's settings: what kind of kill, who, with what. */
export function KillFields(props: { feed: Feed<FeedKill>; names?: () => NameShown }) {
  const spec = () => props.feed.spec();
  const setSpec = props.feed.set;
  const [picking, setPicking] = createSignal<Role | null>(null);
  let players: HTMLDivElement | undefined;
  const killType = (): KillType => (spec().suicide ? "self" : spec().enemyKill ? "enemy" : "team");
  const setKillType = (type: KillType) => setSpec({ suicide: type === "self", enemyKill: type === "enemy" });

  // You are one player in every entry: renaming yourself in one renames you wherever you had that name.
  const changePlayer = (role: Role, player: KillfeedPlayer) => {
    const current = spec()[role];
    const mine = spec().highlight && !spec().suicide && (role === "killer") !== spec().enemyKill;
    if (!mine || player.agent !== current.agent || player.name === current.name) return setSpec(role, player);
    const old = current.name;
    props.feed.updateAll((entry) => {
      if (!entry.highlight || entry.suicide) return;
      const me = entry.enemyKill ? entry.victim : entry.killer;
      if (me.name === old) me.name = player.name;
    });
  };

  const swap = () => {
    const killer = { ...spec().killer };
    setSpec("killer", { ...spec().victim });
    setSpec("victim", killer);
  };

  return (
    <KillEditing.Provider value={{ feed: props.feed, names: () => props.names?.() ?? "players" }}>
      <div ref={players} class="flex items-center gap-1.5">
        <PlayerCell
          role="killer"
          label={spec().suicide ? t("Player") : t("Killer")}
          player={spec().killer}
          anchor={() => players}
          open={picking() === "killer"}
          onOpenChange={(open) => setPicking(open ? "killer" : null)}
          onChange={(player) => changePlayer("killer", player)}
        />
        <Show when={!spec().suicide}>
          <button
            type="button"
            aria-label={t("Swap")}
            title={t("Swap")}
            class="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-ring"
            onClick={swap}
          >
            <Icon name="switch-flip" class="size-4" />
          </button>
          <PlayerCell
            role="victim"
            label={t("Victim")}
            player={spec().victim}
            anchor={() => players}
            open={picking() === "victim"}
            onOpenChange={(open) => setPicking(open ? "victim" : null)}
            onChange={(player) => changePlayer("victim", player)}
          />
        </Show>
      </div>

      <div class="flex flex-col gap-1.5">
        <WeaponPick />
        <ToggleGrid count={3} across={3}>
          <Toggle label={t("Headshot")} icon={killfeedUi("headshot")} silhouette on={spec().headshot} onChange={(on) => setSpec("headshot", on)} />
          <Toggle label={t("Wallbang")} icon={killfeedUi("wallbang")} silhouette on={spec().wallbang} onChange={(on) => setSpec("wallbang", on)} />
          <Toggle label={t("It's me")} swatch="#E7ED83" on={spec().highlight} onChange={(on) => setSpec("highlight", on)} />
        </ToggleGrid>
      </div>

      <div class="flex flex-col gap-1.5">
        <Row label={t("Kill")}>
          <Segmented options={KILL_TYPES} value={killType()} onChange={setKillType} label={t("Kill")} />
        </Row>
        <Row label={t("Kill streak")}>
          <Stepper label={t("Kill streak")} value={spec().kills} min={1} max={KILLFEED_MAX_KILLS} onChange={(kills) => setSpec("kills", kills)} />
        </Row>
      </div>
    </KillEditing.Provider>
  );
}

/** Reads the scene's video for your kills and deaths, and fills the feed with them. */
function FindKills() {
  const world = useWorld();
  const [progress, setProgress] = createSignal<number | null>(null);

  const find = async () => {
    const scene = getActiveEntity(world);
    if (!scene || !isScene(scene)) {
      toast(t("No video to read"), { description: t("Add a Valorant clip first.") });
      return;
    }
    setProgress(0);
    try {
      const kills = await findKills(world, scene, setProgress);
      if (!kills) {
        toast(t("No video to read"), { description: t("Add a Valorant clip first.") });
        return;
      }
      if (!kills.length) {
        toast(t("No kills found"), { description: t("Kills are read from Valorant's killfeed in the top right of the video, so it has to show there.") });
        return;
      }
      const me = ownName(feed);
      feed.replace(kills.map((kill) => foundSpec(kill, me)));
      setOpen(false);
      const deaths = kills.filter((kill) => kill.death).length;
      const count = kills.length - deaths;
      toast.success(
        deaths
          ? t("Found {count, plural, one {# kill} other {# kills}} and {deaths, plural, one {# death} other {# deaths}}", { count, deaths })
          : t("{count, plural, one {Found # kill} other {Found # kills}}", { count }),
        { description: t("Check the names, then add them where they happen.") },
      );
    } catch (error) {
      toast.error(t("Could not read the video"), { description: (error as Error).message });
    } finally {
      setProgress(null);
    }
  };

  return (
    <Button variant={timed() ? "secondary" : "default"} class="h-8 w-full min-w-0 gap-1 disabled:opacity-90" disabled={progress() !== null} onClick={() => void find()}>
      <Icon name={progress() === null ? "search" : "spinner-loader"} class={cx("-ml-1 size-5 shrink-0", progress() !== null && "animate-spin")} />
      <span class="min-w-0 truncate tabular-nums">
        {progress() !== null
          ? t("Reading the video… {percent}%", { percent: Math.round((progress() ?? 0) * 100) })
          : timed()
            ? t("Detect kills again")
            : t("Auto-detect kills")}
      </span>
    </Button>
  );
}

const handleDragStart = (event: DragEvent) => {
  const drag = feedDrag(feed, placement);
  event.dataTransfer?.setData(KILLFEED_DRAG_TYPE, JSON.stringify({ ...drag, specs: drag.specs.map(shown) }));
  if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
};

const COVER_KILLFEED: KillfeedSpec = { ...DEFAULT_KILLFEED, headshot: true, highlight: true };

export function KillfeedCover() {
  return (
    <div
      class="flex w-full items-center justify-center px-3 py-4"
      style={{ background: "radial-gradient(120% 140% at 50% 0%, #243444 0%, #0B0F14 72%)" }}
    >
      <KillfeedPreview spec={COVER_KILLFEED} />
    </div>
  );
}

const SAMPLE: KillfeedSpec = { ...DEFAULT_KILLFEED, highlight: false, headshot: true, weapon: "weapons/Spectre.png", killer: { agent: "Jett", name: "Jett" }, victim: { agent: "Omen", name: "Omen" } };

/** The kill alone, for the editor's Library. */
export const KillfeedSample = () => <SampleKill entry={SAMPLE} draw={renderKillfeed} scale={1} />;

/** One side of the kill, facing the other as in the feed; the face picks the agent. */
function PlayerCell(props: {
  role: Role;
  label: string;
  player: KillfeedPlayer;
  anchor: () => HTMLElement | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (player: KillfeedPlayer) => void;
}) {
  const { feed: editing, names: shownNames } = useKillEditing();
  const agent = () => killfeedAgent(props.player.agent);
  const mirrored = () => props.role === "victim";

  const choose = (name: string) => {
    const next = killfeedAgent(name);
    if (!next) return;
    const current = props.player.name.trim();
    const follows = !current || current.toLowerCase() === props.player.agent.toLowerCase();
    props.onChange({ agent: next.name, name: follows ? next.name : props.player.name });
    props.onOpenChange(false);
  };

  return (
    <PickPanel
      open={props.open}
      onOpenChange={props.onOpenChange}
      anchor={props.anchor}
      trigger={
        <div
          class="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-md bg-input p-1 focus-within:ring-1 focus-within:ring-ring"
          classList={{ "flex-row-reverse text-right": mirrored() }}
        >
          <PopoverTrigger
            as="button"
            type="button"
            aria-label={mirrored() ? t("Choose the victim's agent") : editing.spec().suicide ? t("Choose the player's agent") : t("Choose the killer's agent")}
            title={t("Choose agent")}
            class="group relative size-10 shrink-0 rounded-[5px] focus-ring"
          >
            <Show when={agent()}>
              {(current) => <img src={current().icon} alt="" draggable={false} class="size-full rounded-[5px] object-cover object-top" />}
            </Show>
            {/* Over the picture, which would paint over a ring on the button itself. */}
            <span class="pointer-events-none absolute inset-0 rounded-[5px]" style={{ "box-shadow": `inset 0 0 0 1.5px ${roleColor(editing.spec(), props.role)}` }} />
            <span class="absolute right-0.5 bottom-0.5 grid size-3.5 place-items-center rounded-[3px] bg-black/75 text-white">
              <ChevronDownIcon class="size-3" />
            </span>
          </PopoverTrigger>
          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="truncate text-xxs font-450" style={{ color: roleColor(editing.spec(), props.role) }}>
              {props.label}
            </span>
            <input
              type="text"
              value={shownNames() === "agents" ? agentLabel(props.player) : props.player.name}
              disabled={shownNames() === "agents"}
              placeholder={t("Player name")}
              aria-label={t("{role} name", { role: props.label })}
              onInput={(event) => props.onChange({ ...props.player, name: event.currentTarget.value })}
              onKeyDown={(event) => event.stopPropagation()}
              class="h-5 w-full min-w-0 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground disabled:text-muted-foreground"
              classList={{ "text-right": mirrored() }}
            />
          </span>
        </div>
      }
    >
      <PictureList label={t("Agents")} options={AGENT_OPTIONS} value={agent()?.name} onChange={choose} />
    </PickPanel>
  );
}

/** One row that opens every weapon and ability, grouped as the buy menu and the agents have them. */
function WeaponPick() {
  const { feed: editing } = useKillEditing();
  const spec = () => editing.spec();
  const setSpec = editing.set;
  const [tab, setTab] = createSignal<WeaponTab>("weapons");
  const selected = () => (spec().weapon ? killfeedWeapon(spec().weapon) : undefined);

  const groups = () =>
    tab() === "abilities"
      ? killfeedCategories("abilities").map((category) => ({
          label: category.label,
          face: agentNamed(category.label)?.icon,
          weapons: killfeedWeapons("abilities", category.id),
        }))
      : [
          ...killfeedCategories("weapons").map((category) => ({ label: category.label, face: undefined, weapons: killfeedWeapons("weapons", category.id) })),
          { label: SPECIAL.label, face: undefined, weapons: killfeedWeapons("special") },
        ];

  return (
    <PickRow
      label={t("Weapon")}
      value={selected()?.label ?? t("None")}
      title={t("Choose weapon")}
      picture={
        <Show when={selected()}>
          {(weapon) => <img src={weapon().url} alt="" draggable={false} class="h-4 max-w-20 shrink-0 object-contain invert dark:invert-0" classList={{ "-scale-x-100": weapon().group === "weapons" }} />}
        </Show>
      }
    >
      {(close) => {
        // Opens on the side the picked weapon is on.
        setTab(selected()?.group === "abilities" ? "abilities" : "weapons");
        return (
          <div class="flex flex-col gap-2">
            <Segmented options={WEAPON_TABS} value={tab()} onChange={setTab} label={t("Weapon type")} />
            <div class="flex max-h-72 flex-col gap-3 overflow-y-auto pr-0.5">
              <For each={groups()}>
                {(group) => (
                  <div class="flex flex-col gap-1.5">
                    <span class="flex h-4 items-center gap-1.5 text-xxs text-muted-foreground">
                      <Show when={group.face}>{(face) => <img src={face()} alt="" draggable={false} class="size-4 rounded-[3px] object-cover object-top" />}</Show>
                      {t(group.label)}
                    </span>
                    <WeaponGrid>
                      <For each={group.weapons}>
                        {(weapon) => (
                          <WeaponTile
                            label={weapon.label}
                            url={weapon.url}
                            flip={weapon.group === "weapons"}
                            selected={spec().weapon === weapon.id}
                            onClick={() => {
                              setSpec("weapon", spec().weapon === weapon.id ? "" : weapon.id);
                              close();
                            }}
                          />
                        )}
                      </For>
                    </WeaponGrid>
                  </div>
                )}
              </For>
            </div>
          </div>
        );
      }}
    </PickRow>
  );
}

function KillfeedPreview(props: { spec: KillfeedSpec }) {
  const [src, setSrc] = createSignal<string>();
  let version = 0;

  createEffect(() => {
    const current = JSON.parse(JSON.stringify(props.spec)) as KillfeedSpec;
    const mine = ++version;
    renderKillfeed(current)
      .then((picture) => {
        if (mine === version) setSrc(picture.toDataURL("image/png"));
      })
      .catch(() => {});
  });

  return (
    <Show when={src()}>
      {(url) => <img src={url()} alt={t("Killfeed preview")} draggable={false} class="pointer-events-none max-h-full max-w-full object-contain" />}
    </Show>
  );
}
