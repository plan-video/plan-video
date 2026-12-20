import type { IncomingMessage, ServerResponse } from "node:http";

export type MomentsEnv = {
  anthropicKey: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  requireInvite: boolean;
  momentsBudget?: number | string;
  siteBudget?: number;
  freeShare?: number;
  networkBudget?: number;
};

export type HandleMoments = (req: IncomingMessage, res: ServerResponse, env: MomentsEnv) => Promise<void>;

export const kit: Record<string, unknown>;

export function loadMoments(url: URL, name?: string): Promise<HandleMoments | null>;
