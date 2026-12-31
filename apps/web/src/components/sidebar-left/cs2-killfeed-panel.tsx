/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createSignal, on } from "solid-js";
import { createStore } from "solid-js/store";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";

import {
  AddButton,
  IconToggle,
  MoreOptions,
  NameRow,
  OptionList,
  PickRow,
  Row,
  Section,
  Segmented,
  SwapButton,
  Toggle,
  ToggleGrid,
  WeaponGrid,
  WeaponTile,
} from "./extension-ui";
import { addLabel, createKillfeedFeed, EffectToggles, feedDrag, FindKills, KillList, SampleKill } from "./killfeed-feed";
import {
  DEFAULT_PLACEMENT,
  insertCs2Killfeeds,
  type KillfeedAnimation,
  type KillfeedLayout,
  type KillfeedPlacement,
} from "@/engine/killfeed";
import { findCs2Kills, type SceneCs2Kill } from "@/engine/kill-scan";
import { CS2_KILLFEED_HEIGHT, DEFAULT_CS2_KILLFEED, renderCs2Killfeed, type Cs2KillfeedSpec, type Cs2Side } from "@/lib/cs2-killfeed";
import {
  CS2_EXTRAS,
  CS2_FLASH_ASSIST_URL,
  CS2_WEAPON_GROUPS,
  cs2Weapon,
  cs2Weapons,
  type Cs2WeaponGroup,
} from "@/lib/cs2-killfeed-assets";
import { plain } from "@/lib/killfeed-feed";
import { msg, t } from "@/lib/i18n";

export const CS2_KILLFEED_DRAG_TYPE = "application/x-plan-cs2-killfeed";

/** A kill found in the video comes in when it happened there, in scene seconds. */
type FeedKill = Cs2KillfeedSpec & { at?: number };

/** Kept across tab switches, so the next notice starts from the last one. */
const feed = createKillfeedFeed<FeedKill>(structuredClone(DEFAULT_CS2_KILLFEED));
const { spec, set: setSpec } = feed;
const [placement, setPlacement] = createStore<KillfeedPlacement>({ ...DEFAULT_PLACEMENT, layout: "valorant" });

/** Whether the picked kill shows its settings; kills found in a video start folded, so the whole list shows. */
const [open, setOpen] = createSignal(true);

const timed = () => feed.entries().some((entry) => entry.at !== undefined);

const LAYOUTS: { id: KillfeedLayout; label: string }[] = [
  { id: "stacked", label: msg("Same size") },
  { id: "valorant", label: msg("In game") },
];

const ANIMATIONS: { id: KillfeedAnimation; label: string }[] = [
  { id: "none", label: msg("None") },
  { id: "slide", label: msg("Slide") },
  { id: "fade", label: msg("Fade") },
];

type Border = "red" | "filled" | "none";

const BORDERS: { id: Border; label: string }[] = [
  { id: "red", label: msg("Red") },
  { id: "filled", label: msg("Filled") },
  { id: "none", label: msg("None") },
];

const border = (): Border => (spec().death ? "filled" : spec().mine === false ? "none" : "red");

const SIDES: { id: Cs2Side; label: string }[] = [
  { id: "ct", label: "CT" },
  { id: "t", label: "T" },
];

// The sides' colors as the panel shows them: deeper on a light panel, so the labels read.
const CT = "light-dark(#5A6BA3, #a2aed5)";
const T = "light-dark(#9A6E0C, #f6d180)";

const killerColor = () => (spec().side === "ct" ? CT : T);
const victimColor = () => (spec().side === "ct" ? T : CT);

/** The name you typed for yourself, if you did, so kills found in the video keep it. */
function ownName(): string | undefined {
  for (const entry of feed.entries()) {
    // A found kill's names were read off the video, not typed.
    if (entry.mine === false || entry.at !== undefined) continue;
    const name = (entry.death ? entry.victim : entry.killer).trim();
    if (name && name !== DEFAULT_CS2_KILLFEED.killer && name !== DEFAULT_CS2_KILLFEED.victim) return name;
  }
  return undefined;
}

function foundSpec(kill: SceneCs2Kill, me: string | undefined): FeedKill {
  return {
    killer: (!kill.death && me) || kill.killer || DEFAULT_CS2_KILLFEED.killer,
    victim: (kill.death && me) || kill.victim || DEFAULT_CS2_KILLFEED.victim,
    weapon: kill.weapon,
    side: kill.side,
    extras: kill.extras,
    assister: kill.assister,
    flashAssist: kill.flashAssist,
    mine: true,
    death: kill.death,
    at: kill.at,
  };
}

/** You are one player in every entry: renaming yourself in one renames you wherever you had that name. */
function rename(role: "killer" | "victim", name: string) {
  const old = spec()[role];
  if (spec().mine === false || (role === "victim") !== !!spec().death) return setSpec(role, name);
  feed.updateAll((entry) => {
    const own = entry.death ? "victim" : "killer";
    if (entry.mine !== false && entry[own] === old) entry[own] = name;
  });
}

const nextKill = (copy: FeedKill) => {
  delete copy.at;
};

export function Cs2KillfeedPanel() {
  const world = useWorld();
  const [adding, setAdding] = createSignal(false);

  const add = async () => {
    setAdding(true);
    try {
      const entries = plain(feed.entries());
      const placed = await insertCs2Killfeeds(world, entries, { placement, spacing: feed.spacing(), starts: entries.map((entry) => entry.at), centered: timed() });
      if (!placed.length) toast(t("Open a project first."));
    } catch (error) {
      toast.error(t("Could not add the killfeed"), { description: (error as Error).message });
    } finally {
      setAdding(false);
    }
  };

  const swap = () => {
    const killer = spec().killer;
    setSpec("killer", spec().victim);
    setSpec("victim", killer);
  };

  const toggleExtra = (id: string, on: boolean) => {
    setSpec("extras", (current) => (on ? (current.includes(id) ? current : [...current, id]) : current.filter((item) => item !== id)));
  };

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="min-h-0 flex-1 overflow-y-auto">
        <div class="flex flex-col gap-5 px-3 pb-4 pt-3">
          <FindKills
            find={findCs2Kills}
            again={timed()}
            noVideo={t("Add a CS2 clip first.")}
            noKills={t("Kills are read from CS2's killfeed in the top right of the video, so it has to show there.")}
            onFound={(kills) => {
              const me = ownName();
              feed.replace(kills.map((kill) => foundSpec(kill, me)));
              setOpen(false);
            }}
          />
          <div class="flex flex-col gap-2">
            <Show when={!timed()}>
              <h3 class="text-xs text-muted-foreground">{t("Or make it yourself")}</h3>
            </Show>
            <KillList
              feed={feed}
              open={open()}
              onOpenChange={setOpen}
              draw={renderCs2Killfeed}
              scale={1 / CS2_KILLFEED_HEIGHT}
              at={(entry) => entry.at}
              next={nextKill}
              onDragStart={handleDragStart}
            >
              <Row label={t("Killer")}>
                <Segmented options={SIDES} value={spec().side} onChange={(side) => setSpec("side", side)} />
              </Row>

              <Section label={t("Players")} action={<SwapButton onClick={swap} />}>
                <div class="flex flex-col gap-1.5">
                  <NameRow label={t("Killer")} color={killerColor()} value={spec().killer} onChange={(killer) => rename("killer", killer)} />
                  <NameRow
                    label={t("Assist")}
                    color={killerColor()}
                    value={spec().assister ?? ""}
                    placeholder={t("None")}
                    onChange={(assister) => setSpec("assister", assister)}
                    trailing={
                      <IconToggle
                        label={t("Flash assist")}
                        icon={CS2_FLASH_ASSIST_URL}
                        on={!!spec().flashAssist}
                        disabled={!spec().assister?.trim()}
                        onChange={(on) => setSpec("flashAssist", on)}
                      />
                    }
                  />
                  <NameRow label={t("Victim")} color={victimColor()} value={spec().victim} onChange={(victim) => rename("victim", victim)} />
                </div>
              </Section>

              <WeaponSection />

              <Row label={t("Border")}>
                <Segmented options={BORDERS} value={border()} onChange={(border) => setSpec({ mine: border !== "none", death: border === "filled" })} />
              </Row>

              <Section label={t("Extras")}>
                <ToggleGrid count={CS2_EXTRAS.length}>
                  <For each={CS2_EXTRAS}>
                    {(extra) => (
                      <Toggle
                        label={t(extra.label)}
                        icon={extra.url}
                        on={spec().extras.includes(extra.id)}
                        onChange={(on) => toggleExtra(extra.id, on)}
                      />
                    )}
                  </For>
                </ToggleGrid>
              </Section>
            </KillList>
          </div>

          <MoreOptions>
            <Row label={t("Layout")}>
              <Segmented options={LAYOUTS} value={placement.layout} onChange={(layout) => setPlacement("layout", layout)} />
            </Row>
            <Row label={t("Animation")}>
              <Segmented options={ANIMATIONS} value={placement.animation} onChange={(animation) => setPlacement("animation", animation)} />
            </Row>
            <EffectToggles placement={placement} onChange={(key, on) => setPlacement(key, on)} />
          </MoreOptions>
        </div>
      </div>

      <AddButton label={addLabel(feed, timed())} busy={adding()} onClick={() => void add()} />
    </div>
  );
}

const handleDragStart = (event: DragEvent) => {
  event.dataTransfer?.setData(CS2_KILLFEED_DRAG_TYPE, JSON.stringify(feedDrag(feed, placement)));
  if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
};

const SAMPLE: Cs2KillfeedSpec = { ...DEFAULT_CS2_KILLFEED, killer: "Nova", victim: "Kai", side: "t", extras: ["headshot"] };

export const Cs2KillfeedCover = () => <SampleKill entry={SAMPLE} draw={renderCs2Killfeed} scale={3} />;

function WeaponSection() {
  const [group, setGroup] = createSignal<Cs2WeaponGroup>(cs2Weapon(spec().weapon)?.group ?? "rifles");
  createEffect(
    on(feed.selected, () => {
      const weapon = cs2Weapon(spec().weapon);
      if (weapon) setGroup(weapon.group);
    }, { defer: true }),
  );
  const selected = () => cs2Weapon(spec().weapon);

  return (
    <Section
      label={t("Weapon")}
      action={
        <Show when={selected()}>
          {(weapon) => <span class="truncate text-xs text-foreground">{weapon().label}</span>}
        </Show>
      }
    >
      <PickRow label={t("Group")} value={t(CS2_WEAPON_GROUPS.find((option) => option.id === group())?.label ?? "")} title={t("Weapon type")}>
        {(close) => (
          <OptionList
            label={t("Weapon type")}
            options={CS2_WEAPON_GROUPS}
            value={group()}
            onChange={(id) => {
              setGroup(id);
              close();
            }}
          />
        )}
      </PickRow>
      <WeaponGrid>
        <For each={cs2Weapons(group())}>
          {(weapon) => (
            <WeaponTile label={weapon.label} url={weapon.url} selected={spec().weapon === weapon.id} onClick={() => setSpec("weapon", weapon.id)} />
          )}
        </For>
      </WeaponGrid>
    </Section>
  );
}
