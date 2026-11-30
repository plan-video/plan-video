export function createStore(options: { rest: (method: string, path: string, body?: unknown, prefer?: string) => Promise<unknown>; key: string }): unknown;
export function postgrest(options: { url: string; serviceKey: string }): (method: string, path: string, body?: unknown, prefer?: string) => Promise<unknown>;
