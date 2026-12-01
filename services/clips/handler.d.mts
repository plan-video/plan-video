import type { IncomingMessage, ServerResponse } from "node:http";

export type ClipsEnv = {
  supabaseUrl: string;
  supabaseAnonKey: string;
  requireInvite: boolean;
  transcribeUrl: string;
  agentUrl: string;
  findUrl: string;
  ffmpeg?: string;
  ffprobe?: string;
  ytdlp?: string;
  ytdlpCookies?: string;
  tmpDir?: string;
};

export class Refused extends Error {
  status: number;
  body: { error: string } & Record<string, unknown>;
}

export function handleScan(req: IncomingMessage, res: ServerResponse, env: ClipsEnv): Promise<void>;
export function handleVideo(req: IncomingMessage, res: ServerResponse, env: ClipsEnv): Promise<void>;
export function handleFind(req: IncomingMessage, res: ServerResponse, env: ClipsEnv): Promise<void>;
export function handleChannel(req: IncomingMessage, res: ServerResponse, env: ClipsEnv): Promise<void>;
export function json(res: ServerResponse, status: number, body: unknown): void;
