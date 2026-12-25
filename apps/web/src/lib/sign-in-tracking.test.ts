import { describe, expect, it } from 'vitest';
import { isNewSignIn, isNewSignOut } from './sign-in-tracking';

function sharedStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

describe('sign-in tracking', () => {
  it('counts a sign-in once however often the session is re-reported, in any tab', () => {
    const browser = sharedStorage();
    expect(isNewSignIn('user-a', browser)).toBe(true);
    expect(isNewSignIn('user-a', browser)).toBe(false);
    expect(isNewSignIn('user-a', browser)).toBe(false);
  });

  it('counts a sign-out once and the next sign-in again', () => {
    const browser = sharedStorage();
    isNewSignIn('user-a', browser);
    expect(isNewSignOut(browser)).toBe(true);
    expect(isNewSignOut(browser)).toBe(false);
    expect(isNewSignIn('user-a', browser)).toBe(true);
  });

  it('counts switching straight to another person', () => {
    const browser = sharedStorage();
    isNewSignIn('user-a', browser);
    expect(isNewSignIn('user-b', browser)).toBe(true);
  });

  it('still dedupes when storage is blocked', () => {
    const blocked = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
      removeItem: () => { throw new Error('blocked'); },
    };
    expect(isNewSignIn('user-c', blocked)).toBe(true);
    expect(isNewSignIn('user-c', blocked)).toBe(false);
    expect(isNewSignOut(blocked)).toBe(true);
    expect(isNewSignOut(blocked)).toBe(false);
  });
});
