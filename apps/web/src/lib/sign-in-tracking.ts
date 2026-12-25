/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const KEY = 'planvideo:signed-in-tracked';
let fallback: string | null = null;

const memory: Store = {
  getItem: () => fallback,
  setItem: (_key, value) => { fallback = value; },
  removeItem: () => { fallback = null; },
};

function browserStore(): Store {
  try {
    return globalThis.localStorage ?? memory;
  } catch {
    return memory;
  }
}

/** Supabase re-reports a held session on every tab refocus and in every open tab, so a sign-in is a new user id per browser. */
export function isNewSignIn(userId: string, store: Store = browserStore()): boolean {
  try {
    if (store.getItem(KEY) === userId) return false;
    store.setItem(KEY, userId);
  } catch {
    if (fallback === userId) return false;
    fallback = userId;
  }
  return true;
}

/** True only for the first tab to see the sign-out. */
export function isNewSignOut(store: Store = browserStore()): boolean {
  try {
    if (store.getItem(KEY) === null) return false;
    store.removeItem(KEY);
  } catch {
    if (fallback === null) return false;
    fallback = null;
  }
  return true;
}
