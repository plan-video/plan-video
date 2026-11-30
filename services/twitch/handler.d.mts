import type { IncomingMessage, ServerResponse } from "node:http";

export class Refused extends Error {
  status: number;
  constructor(status: number, message: string);
}

export function commandsOf(value: unknown): string[];

export function handleTwitch(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  options: {
    env: { publicUrl: string; clientId: string; clientSecret: string; supabaseUrl: string; supabaseAnonKey: string; requireInvite: boolean };
    store: unknown;
    live: unknown;
  },
): Promise<void>;

export function json(res: ServerResponse, status: number, body: unknown): void;
