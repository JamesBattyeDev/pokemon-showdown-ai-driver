import { toId } from './client.js';

/**
 * Thin accessor over Showdown's real Dex (from the cloned reference repo) for the facts the AI
 * keeps forgetting: a Pokémon's typing, abilities, and — computed — what it is IMMUNE to, including
 * ability-based immunities (Levitate, Water Absorb, Good as Gold, …). Used to (a) auto-create
 * accurate threat pages and (b) put a hard "immunity/typing check" in front of Claude each turn.
 */

let dexPromise: Promise<any> | undefined;
async function getDex(): Promise<any> {
  if (!dexPromise) {
    const spec = new URL('../../../pokemon-showdown/sim/dex.ts', import.meta.url).href;
    dexPromise = import(spec).then((m: any) => m.Dex);
  }
  return dexPromise;
}

const ALL_TYPES = [
  'Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground',
  'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy',
];

/** Ability-granted immunities/absorptions worth never forgetting. */
const ABILITY_IMMUNITIES: Record<string, string[]> = {
  levitate: ['Ground'],
  flashfire: ['Fire'],
  wellbakedbody: ['Fire'],
  waterabsorb: ['Water'],
  stormdrain: ['Water'],
  dryskin: ['Water'],
  voltabsorb: ['Electric'],
  lightningrod: ['Electric'],
  motordrive: ['Electric'],
  sapsipper: ['Grass'],
  eartheater: ['Ground'],
  goodasgold: ['status moves'],
  purifyingsalt: ['status (immune) — Ghost damage halved'],
};

export interface SpeciesMeta {
  name: string;
  types: string[];
  abilities: string[];
  immuneTo: string[];
}

export async function speciesMeta(id: string): Promise<SpeciesMeta | null> {
  const Dex = await getDex();
  const s = Dex.species.get(id);
  if (!s?.exists) return null;
  const abilities: string[] = Object.values(s.abilities);
  const typeImmune = ALL_TYPES.filter((t) => !Dex.getImmunity(t, s.types));
  const abilImmune = abilities.flatMap((a) => ABILITY_IMMUNITIES[toId(a)] ?? []);
  const immuneTo = [...new Set([...typeImmune, ...abilImmune])];
  return { name: s.name, types: s.types, abilities, immuneTo };
}

/** One-line reminder card for the battle prompt, e.g. for the opponent's active Pokémon. */
export async function speciesCard(id: string): Promise<string | null> {
  const m = await speciesMeta(id);
  if (!m) return null;
  const immune = m.immuneTo.length ? m.immuneTo.join(', ') : 'nothing notable';
  return `${m.name} — ${m.types.join('/')} | abilities: ${m.abilities.join(', ')} | IMMUNE TO: ${immune}`;
}
