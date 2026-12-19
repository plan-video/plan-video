/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Fonts people add from a file, saved to their account with a copy on each device, and added to the page so every text can use them.

import { openDB, type IDBPDatabase } from "idb";
import { createSignal } from "solid-js";
import { WebFonts, isFamilyName } from "@plan.video/runtime";

import { cloudEnabled, cloudReadUrl, deleteFromCloud, listCloudFonts, uploadToCloud } from "@/lib/cloud-storage";
import { t } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";

export const FONT_FILE_TYPES = ".ttf,.otf,.woff,.woff2";
const MOST_FONT_BYTES = 20 * 1024 * 1024;
/** A face covers every weight, so text set bolder or lighter keeps the file's own letters instead of a made-up bold. */
const EVERY_WEIGHT = "1 1000";

/** `saved`: the account has it too. */
type OwnFont = { family: string; file: Blob; addedAt: number; saved?: boolean };
type FontsDB = IDBPDatabase<{ fonts: { key: string; value: OwnFont } }>;

const [families, setFamilies] = createSignal<string[]>([]);
/** The person's own fonts on this device, newest first. */
export const ownFonts = families;

const faces = new Map<string, FontFace>();
/** By person: what they saved, put on the page. */
const loaded = new Map<string, Promise<void>>();

async function owner(): Promise<string | undefined> {
  return supabase ? (await supabase.auth.getSession()).data.session?.user.id : undefined;
}

const databases = new Map<string, Promise<FontsDB>>();
function database(userId: string): Promise<FontsDB> {
  let open = databases.get(userId);
  if (!open) {
    open = openDB(`plan-video-fonts.${userId}`, 1, {
      upgrade(db) {
        db.createObjectStore("fonts", { keyPath: "family" });
      },
    }) as Promise<FontsDB>;
    databases.set(userId, open);
  }
  return open;
}

async function addFace(family: string, file: Blob): Promise<void> {
  const face = await new FontFace(family, await file.arrayBuffer(), { weight: EVERY_WEIGHT }).load();
  document.fonts.add(face);
  faces.set(family, face);
}

function forget(family: string) {
  const face = faces.get(family);
  if (face) document.fonts.delete(face);
  faces.delete(family);
  setFamilies((now) => now.filter((name) => name !== family));
}

/** A font file's type from its first bytes, or null when it isn't one a page can use. */
export function fontType(head: Uint8Array): string | null {
  const tag = String.fromCharCode(...head.subarray(0, 4));
  if (tag === "wOF2") return "font/woff2";
  if (tag === "wOFF") return "font/woff";
  if (tag === "OTTO") return "font/otf";
  if (tag === "true" || tag === "\0\x01\0\0") return "font/ttf";
  return null;
}

// Family names are letters, digits, hyphens and single spaces (isFamilyName), so "_" stands in for a space.
const cloudId = (family: string) => family.replaceAll(" ", "_");
const familyOfId = (id: string) => id.replaceAll("_", " ");

/**
 * What to do so this device and the account hold the same fonts. A font the account had and no longer has was
 * removed on another device; one this device never got into the account goes up.
 */
export function syncPlan(here: readonly Pick<OwnFont, "family" | "saved">[], account: readonly string[]) {
  const inAccount = new Set(account);
  const onDevice = new Set(here.map((font) => font.family));
  return {
    download: account.filter((family) => !onDevice.has(family)),
    upload: here.filter((font) => !font.saved && !inAccount.has(font.family)).map((font) => font.family),
    markSaved: here.filter((font) => !font.saved && inAccount.has(font.family)).map((font) => font.family),
    drop: here.filter((font) => font.saved && !inAccount.has(font.family)).map((font) => font.family),
  };
}

async function upload(db: FontsDB, font: OwnFont): Promise<void> {
  const type = fontType(new Uint8Array(await font.file.slice(0, 4).arrayBuffer()));
  if (!type) return;
  await uploadToCloud({ purpose: "fonts", id: cloudId(font.family) }, new Blob([font.file], { type }));
  await db.put("fonts", { ...font, saved: true });
}

async function syncWithAccount(db: FontsDB, here: OwnFont[]): Promise<void> {
  const plan = syncPlan(here, (await listCloudFonts()).map(familyOfId).filter(isFamilyName));
  const byFamily = new Map(here.map((font) => [font.family, font]));
  for (const family of plan.drop) {
    forget(family);
    await db.delete("fonts", family);
  }
  for (const family of plan.markSaved) await db.put("fonts", { ...byFamily.get(family)!, saved: true });
  for (const family of plan.upload) void upload(db, byFamily.get(family)!).catch(() => {});
  const downloaded = await Promise.all(
    plan.download.map(async (family) => {
      const file = await (await fetch(await cloudReadUrl({ purpose: "fonts", id: cloudId(family) }))).blob();
      await addFace(family, file);
      await db.put("fonts", { family, file, addedAt: Date.now(), saved: true });
      return family;
    }).map((done) => done.catch(() => null)),
  );
  setFamilies((now) => [...new Set([...now, ...downloaded.filter((family): family is string => !!family)])]);
}

/**
 * Puts the person's fonts on the page once, this device's copy first, then any added on another device. Wait for it
 * before drawing text in one. A guest's are only this visit's.
 */
export async function loadOwnFonts(): Promise<void> {
  if (typeof FontFace === "undefined") return;
  const userId = await owner();
  if (!userId) return;
  let done = loaded.get(userId);
  if (!done) {
    done = (async () => {
      const db = await database(userId);
      const saved = await db.getAll("fonts").catch(() => []);
      saved.sort((a, b) => b.addedAt - a.addedAt);
      const added = await Promise.all(saved.map((font) => addFace(font.family, font.file).then(() => font.family, () => null)));
      setFamilies((now) => [...new Set([...now, ...added.filter((family): family is string => !!family)])]);
      if (cloudEnabled) await syncWithAccount(db, saved).catch(() => {});
    })();
    loaded.set(userId, done);
  }
  return done;
}

const GENERIC = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded", "emoji", "math", "fangsong", "inherit", "initial", "unset", "revert", "default"]);

/**
 * A family name for a font file, from its name, that no other face on the page has: "Gilroy-ExtraBold.otf" is
 * "Gilroy-ExtraBold", and a second one "Gilroy-ExtraBold-2". Always one `isFamilyName` takes.
 */
export function familyFor(fileName: string, taken: Iterable<string>): string {
  const stem = fileName.replace(/\.[^.]*$/, "");
  const words: string[] = [];
  for (const raw of stem.split(/[\s_.]+/)) {
    const word = raw.replace(/[^A-Za-z0-9-]/g, "").replace(/^-+|-+$/g, "");
    if (!word) continue;
    if (/^[A-Za-z]/.test(word)) words.push(word);
    else if (words.length) words[words.length - 1] += `-${word}`;
  }
  let base = words.join(" ").slice(0, 56).trim() || "Font";
  if (!isFamilyName(base)) base = "Font";
  const used = new Set([...taken].map((name) => name.toLowerCase()));
  const free = (name: string) => !used.has(name.toLowerCase()) && !GENERIC.has(name.toLowerCase());
  if (free(base)) return base;
  for (let n = 2; ; n++) if (free(`${base}-${n}`)) return `${base}-${n}`;
}

/** Every family the page already draws with: the web fonts, the app's own and the person's. */
function familiesInUse(): string[] {
  const onPage = [...document.fonts].map((face) => face.family.replace(/^["']|["']$/g, ""));
  return [...Object.keys(WebFonts), ...onPage, ...families()];
}

/** Adds a font file and returns its family; throws with a sentence for the person when it isn't a font. */
export async function addOwnFont(file: File): Promise<string> {
  if (file.size > MOST_FONT_BYTES) throw new Error(t("That font file is too big. Fonts can be up to 20 MB."));
  const unreadable = () => new Error(t("That file isn't a font we can read. Try a .ttf, .otf, .woff or .woff2 file."));
  if (!fontType(new Uint8Array(await file.slice(0, 4).arrayBuffer()))) throw unreadable();
  await loadOwnFonts();
  const family = familyFor(file.name, familiesInUse());
  try {
    await addFace(family, file);
  } catch {
    throw unreadable();
  }
  setFamilies((now) => [family, ...now.filter((name) => name !== family)]);
  const userId = await owner();
  if (userId) {
    const db = await database(userId);
    const font: OwnFont = { family, file, addedAt: Date.now() };
    await db.put("fonts", font);
    // Left on this device if it can't go up now; the next visit tries again.
    if (cloudEnabled) void upload(db, font).catch(() => {});
  }
  return family;
}

/** Takes a font off the account and this device; throws, removing nothing, when the account can't be reached. Texts set in it fall back to the default face. */
export async function removeOwnFont(family: string): Promise<void> {
  const userId = await owner();
  if (userId && cloudEnabled) await deleteFromCloud("fonts", [cloudId(family)]);
  forget(family);
  if (userId) await (await database(userId)).delete("fonts", family);
}

/** Opens the file picker and adds the font picked; null when nothing was picked or it couldn't be added, which it says. */
export function pickOwnFont(onError: (message: string) => void): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = FONT_FILE_TYPES;
    input.addEventListener("cancel", () => resolve(null), { once: true });
    input.addEventListener(
      "change",
      () => {
        const file = input.files?.[0];
        if (!file) return resolve(null);
        addOwnFont(file).then(resolve, (error: unknown) => {
          onError(error instanceof Error ? error.message : String(error));
          resolve(null);
        });
      },
      { once: true },
    );
    input.click();
  });
}
