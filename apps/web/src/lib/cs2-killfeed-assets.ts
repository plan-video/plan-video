/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { msg } from "@/lib/i18n";

export type Cs2WeaponGroup = "rifles" | "smgs" | "heavy" | "pistols" | "grenades" | "knives";

export type Cs2Weapon = {
  id: string;
  group: Cs2WeaponGroup;
  label: string;
  url: string;
};

/** Where a mark sits: before the killer's name, before the weapon, or after it. */
export type Cs2ExtraPlace = "lead" | "prefix" | "suffix";

export type Cs2Extra = {
  id: string;
  label: string;
  place: Cs2ExtraPlace;
  url: string;
};

// The game's own icons (panorama/images/icons/equipment and hud/deathnotice), named as the game names them.
// Each one is 32 units tall, so a pistol comes out shorter than a rifle, as in game.
const weaponFiles = import.meta.glob<string>("../../../../assets/killfeed-cs2/weapons/*.svg", {
  eager: true,
  import: "default",
  query: "?url",
});
const markFiles = import.meta.glob<string>("../../../../assets/killfeed-cs2/marks/*.svg", {
  eager: true,
  import: "default",
  query: "?url",
});

const stemOf = (path: string) => path.split("/").pop()!.replace(/\.svg$/i, "");

const weaponUrl = new Map(Object.entries(weaponFiles).map(([path, url]) => [stemOf(path), url]));
const markUrl = new Map(Object.entries(markFiles).map(([path, url]) => [stemOf(path), url]));

const WEAPON_CATALOG: { id: string; group: Cs2WeaponGroup; label: string }[] = [
  { id: "ak47", group: "rifles", label: "AK-47" },
  { id: "m4a1", group: "rifles", label: "M4A4" },
  { id: "m4a1_silencer", group: "rifles", label: "M4A1-S" },
  { id: "aug", group: "rifles", label: "AUG" },
  { id: "famas", group: "rifles", label: "FAMAS" },
  { id: "galilar", group: "rifles", label: "Galil AR" },
  { id: "sg556", group: "rifles", label: "SG 553" },
  { id: "awp", group: "rifles", label: "AWP" },
  { id: "ssg08", group: "rifles", label: "SSG 08" },
  { id: "scar20", group: "rifles", label: "SCAR-20" },
  { id: "g3sg1", group: "rifles", label: "G3SG1" },
  { id: "mac10", group: "smgs", label: "MAC-10" },
  { id: "mp9", group: "smgs", label: "MP9" },
  { id: "mp7", group: "smgs", label: "MP7" },
  { id: "mp5sd", group: "smgs", label: "MP5-SD" },
  { id: "ump45", group: "smgs", label: "UMP-45" },
  { id: "bizon", group: "smgs", label: "PP-Bizon" },
  { id: "p90", group: "smgs", label: "P90" },
  { id: "nova", group: "heavy", label: "Nova" },
  { id: "xm1014", group: "heavy", label: "XM1014" },
  { id: "mag7", group: "heavy", label: "MAG-7" },
  { id: "sawedoff", group: "heavy", label: "Sawed-Off" },
  { id: "m249", group: "heavy", label: "M249" },
  { id: "negev", group: "heavy", label: "Negev" },
  { id: "glock", group: "pistols", label: "Glock-18" },
  { id: "hkp2000", group: "pistols", label: "P2000" },
  { id: "usp_silencer", group: "pistols", label: "USP-S" },
  { id: "p250", group: "pistols", label: "P250" },
  { id: "cz75a", group: "pistols", label: "CZ75-Auto" },
  { id: "fiveseven", group: "pistols", label: "Five-SeveN" },
  { id: "tec9", group: "pistols", label: "Tec-9" },
  { id: "deagle", group: "pistols", label: "Desert Eagle" },
  { id: "revolver", group: "pistols", label: "R8 Revolver" },
  { id: "elite", group: "pistols", label: "Dual Berettas" },
  { id: "taser", group: "pistols", label: "Zeus x27" },
  { id: "hegrenade", group: "grenades", label: "HE Grenade" },
  // A molotov's fire kills as "inferno"; the bottle itself only on a direct hit.
  { id: "inferno", group: "grenades", label: "Fire" },
  { id: "molotov", group: "grenades", label: "Molotov" },
  { id: "incgrenade", group: "grenades", label: "Incendiary" },
  { id: "flashbang", group: "grenades", label: "Flashbang" },
  { id: "smokegrenade", group: "grenades", label: "Smoke" },
  { id: "decoy", group: "grenades", label: "Decoy" },
  { id: "knife", group: "knives", label: "CT Knife" },
  { id: "knife_t", group: "knives", label: "T Knife" },
  { id: "knife_karambit", group: "knives", label: "Karambit" },
  { id: "knife_butterfly", group: "knives", label: "Butterfly" },
  { id: "knife_m9_bayonet", group: "knives", label: "M9 Bayonet" },
  { id: "bayonet", group: "knives", label: "Bayonet" },
  { id: "knife_widowmaker", group: "knives", label: "Talon" },
  { id: "knife_skeleton", group: "knives", label: "Skeleton" },
  { id: "knife_kukri", group: "knives", label: "Kukri" },
  { id: "knife_stiletto", group: "knives", label: "Stiletto" },
  { id: "knife_ursus", group: "knives", label: "Ursus" },
  { id: "knife_gypsy_jackknife", group: "knives", label: "Navaja" },
  { id: "knife_outdoor", group: "knives", label: "Nomad" },
  { id: "knife_cord", group: "knives", label: "Paracord" },
  { id: "knife_canis", group: "knives", label: "Survival" },
  { id: "knife_css", group: "knives", label: "Classic" },
  { id: "knife_flip", group: "knives", label: "Flip" },
  { id: "knife_gut", group: "knives", label: "Gut" },
  { id: "knife_tactical", group: "knives", label: "Huntsman" },
  { id: "knife_falchion", group: "knives", label: "Falchion" },
  { id: "knife_bowie", group: "knives", label: "Bowie" },
  { id: "knife_push", group: "knives", label: "Shadow Daggers" },
];

/** In the order the game draws them. */
const EXTRA_CATALOG: { id: string; file: string; label: string; place: Cs2ExtraPlace }[] = [
  { id: "blind", file: "blind_kill", label: msg("Blind"), place: "lead" },
  { id: "inair", file: "inairkill", label: msg("In air"), place: "prefix" },
  { id: "noscope", file: "noscope", label: msg("No Scope"), place: "suffix" },
  { id: "smoke", file: "smoke_kill", label: msg("Smoke"), place: "suffix" },
  { id: "wallbang", file: "penetrate", label: msg("Wallbang"), place: "suffix" },
  { id: "headshot", file: "icon_headshot", label: msg("Headshot"), place: "suffix" },
];

function requireUrl(map: Map<string, string>, id: string, kind: string): string {
  const url = map.get(id);
  if (!url) throw new Error(`No CS2 killfeed ${kind} ${id}`);
  return url;
}

export const CS2_WEAPONS: Cs2Weapon[] = WEAPON_CATALOG.map((weapon) => ({
  ...weapon,
  url: requireUrl(weaponUrl, weapon.id, "weapon"),
}));

export const CS2_EXTRAS: Cs2Extra[] = EXTRA_CATALOG.map(({ file, ...extra }) => ({
  ...extra,
  url: requireUrl(markUrl, file, "mark"),
}));

export const CS2_FLASH_ASSIST_URL = requireUrl(markUrl, "flashbang_assist", "mark");

export const CS2_WEAPON_GROUPS: { id: Cs2WeaponGroup; label: string }[] = [
  { id: "rifles", label: msg("Rifles") },
  { id: "smgs", label: msg("SMGs") },
  { id: "heavy", label: msg("Heavy") },
  { id: "pistols", label: msg("Pistols") },
  { id: "grenades", label: msg("Nades") },
  { id: "knives", label: msg("Knives") },
];

export function cs2Weapon(id: string): Cs2Weapon | undefined {
  return CS2_WEAPONS.find((weapon) => weapon.id === id);
}

export function cs2Weapons(group: Cs2WeaponGroup): Cs2Weapon[] {
  return CS2_WEAPONS.filter((weapon) => weapon.group === group);
}

export function cs2Extra(id: string): Cs2Extra | undefined {
  return CS2_EXTRAS.find((extra) => extra.id === id);
}
