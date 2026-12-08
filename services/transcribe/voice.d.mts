import type { IncomingMessage, ServerResponse } from "node:http";

type VoiceEnv = {
  voiceKey: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  requireInvite: boolean;
  tmpDir?: string;
};

export function handleVoice(req: IncomingMessage, res: ServerResponse, env: VoiceEnv): Promise<void>;
export function handleVoiceSample(req: IncomingMessage, res: ServerResponse, env: VoiceEnv): Promise<void>;
