import type { IncomingMessage, ServerResponse } from "node:http";

export type ClipsEnv = {
  supabaseUrl: string;
  supabaseAnonKey: string;
  requireInvite: boolean;
  transcribeUrl: string;
  agentUrl: string;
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
export function handleChannel(req: IncomingMessage, res: ServerResponse, env: ClipsEnv): Promise<void>;
export function handleViewers(req: IncomingMessage, res: ServerResponse, env: ClipsEnv): Promise<void>;
export function handleStream(req: IncomingMessage, res: ServerResponse, env: ClipsEnv, fetchImpl?: typeof fetch): Promise<void>;
export function handleChat(req: IncomingMessage, res: ServerResponse, env: ClipsEnv, fetchImpl?: typeof fetch): Promise<void>;
export function handleEmote(req: IncomingMessage, res: ServerResponse, env: ClipsEnv, fetchImpl?: typeof fetch): Promise<void>;
export function handlePlay(req: IncomingMessage, res: ServerResponse): Promise<void>;
export function handleMusic(req: IncomingMessage, res: ServerResponse, env: ClipsEnv): Promise<void>;
export function handleGif(req: IncomingMessage, res: ServerResponse, env: ClipsEnv, fetchImpl?: typeof fetch): Promise<void>;
export function json(res: ServerResponse, status: number, body: unknown): void;
