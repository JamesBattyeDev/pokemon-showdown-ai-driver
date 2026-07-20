/**
 * Convert a Showdown export/import paste into the packed team string the server's `/utm` command
 * expects. We reuse the real Showdown `Teams` util from the cloned reference repo so packing
 * matches the server exactly (moves, EVs/IVs, nature, ability, item, tera, etc.).
 *
 * The reference repo lives next to the harness: ../../pokemon-showdown. tsx imports its TS source
 * directly. If this import ever fails, run `npm install && npm run build` in that repo, or add
 * `pokemon-showdown` as a dependency.
 */
export async function packTeam(exportText: string): Promise<string> {
  let Teams: { import(s: string): unknown; pack(sets: unknown): string };
  try {
    // Relative to harness/src/showdown/ → repo-root/pokemon-showdown/sim/teams.ts.
    // Computed specifier so the typechecker doesn't try to resolve the sibling repo.
    const spec = new URL('../../../pokemon-showdown/sim/teams.ts', import.meta.url).href;
    const mod = (await import(spec)) as { Teams: typeof Teams };
    Teams = mod.Teams;
  } catch (err) {
    throw new Error(
      'Failed to load Showdown Teams util from ../../pokemon-showdown/sim/teams.ts. ' +
        'Ensure the reference repo is cloned and installed. Original: ' +
        (err as Error).message,
    );
  }

  const sets = Teams.import(exportText);
  if (!sets) throw new Error('Could not parse the team export text into sets.');
  return Teams.pack(sets);
}
