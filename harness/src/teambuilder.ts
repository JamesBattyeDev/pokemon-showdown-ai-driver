import type { ClaudeEngine } from './ai/claude.js';
import type { Memory } from './memory/memory.js';

export interface BuiltTeam {
  /** Full model output (gameplan + notes + paste), saved to the vault. */
  markdown: string;
  /** The team in Showdown export/import format (the fenced code block). */
  exportText: string;
  /** A short slug for the filename. */
  slug: string;
}

/**
 * Ask Claude to build a team from memory, and pull the Showdown paste out of its reply.
 */
export async function buildTeam(
  claude: ClaudeEngine,
  memory: Memory,
  format: string,
  feedback?: string,
): Promise<BuiltTeam> {
  const context = await memory.teambuildingContext();
  const reply = await claude.buildTeam(context, format, feedback);

  const code = /```[a-zA-Z]*\n([\s\S]*?)```/.exec(reply);
  const exportText = (code?.[1] ?? reply).trim();

  return {
    markdown: reply,
    exportText,
    slug: slugFromExport(exportText),
  };
}

function slugFromExport(exportText: string): string {
  // Species lines are the ones holding an item ("Species @ Item"). Take the first 3 for the slug,
  // e.g. "greattusk-gholdengo-dragapult".
  const names = exportText
    .split('\n')
    .filter((l) => l.includes('@'))
    .slice(0, 3)
    .map((l) => l.split('@')[0].split('(')[0].trim().toLowerCase().replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);
  return names.join('-') || 'team';
}
