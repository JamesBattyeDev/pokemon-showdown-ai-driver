import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var ${name}. Copy .env.example to .env and fill it in.`);
  return v;
}

export const config = {
  anthropicApiKey: required('ANTHROPIC_API_KEY'),
  claudeModel: process.env.CLAUDE_MODEL ?? 'claude-opus-4-8',

  // Real Pokémon Showdown server — the bot plays humans on the live ladder.
  wsUrl: process.env.SHOWDOWN_WS_URL ?? 'wss://sim3.psim.us/showdown/websocket',
  loginUrl: process.env.SHOWDOWN_LOGIN_URL ?? 'https://play.pokemonshowdown.com/action.php',

  username: required('SHOWDOWN_USERNAME'),
  password: required('SHOWDOWN_PASSWORD'),

  format: process.env.SHOWDOWN_FORMAT ?? 'gen9ou',
  maxGames: Number(process.env.MAX_GAMES ?? '1'),

  // Optional: a fixed starter team page to use instead of having Claude build one from scratch.
  // Absolute path, or relative to the memory vault. If validation fails, Claude repairs it.
  teamFile: process.env.TEAM_FILE || '',

  // Absolute path to the markdown memory vault.
  memoryDir: resolve(__dirname, '..', process.env.MEMORY_DIR ?? '../memory'),
} as const;

export type Config = typeof config;

/** Public URL to spectate a battle room in the browser. */
export function spectateUrl(room: string): string {
  return `https://play.pokemonshowdown.com/${room}`;
}
