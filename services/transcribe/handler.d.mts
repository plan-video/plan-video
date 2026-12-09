import type { IncomingMessage, ServerResponse } from "node:http";

export class Refused extends Error {
  status: number;
  body: { error: string } & Record<string, unknown>;
  constructor(status: number, message: string, details?: Record<string, unknown>);
}

export function handleTranscribe(
  req: IncomingMessage,
  res: ServerResponse,
  env: {
    elevenLabsKey: string;
    /** DeepInfra, for Whisper: Clip Studio's listening, and captions once the month's ElevenLabs credits are spent. Empty keeps everything on ElevenLabs. */
    whisperKey?: string;
    supabaseUrl: string;
    supabaseAnonKey: string;
    requireInvite: boolean;
    /** Where uploads wait while they're transcribed. The system's temp folder when unset. */
    tmpDir?: string;
  },
): Promise<void>;

export function whisperTranscript(payload: unknown): { text: string; words: { text: string; start: number; end: number }[] }[];

export function keytermsOf(header: string | string[] | undefined): string[];

export function json(res: ServerResponse, status: number, body: unknown, headers?: Record<string, string>): void;
