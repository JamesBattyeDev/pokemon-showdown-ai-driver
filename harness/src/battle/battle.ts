import type { ShowdownClient } from '../showdown/client.js';
import { toId } from '../showdown/client.js';
import type { ClaudeEngine } from '../ai/claude.js';
import type { Memory } from '../memory/memory.js';
import { speciesCard } from '../showdown/dex.js';

/**
 * Drives one battle room for one bot: consumes protocol lines, and whenever the server sends a
 * `|request|` (asking us to choose), renders the state, asks Claude, and sends `/choose`.
 *
 * This is intentionally a lean first pass. The `|request|` JSON is the authoritative source of
 * legal actions, so we lean on it rather than fully reconstructing battle state from the log.
 * Richer state tracking (revealed sets, hazards, boosts) can be layered on top of `logLines`.
 */

interface RequestMove {
  move: string;
  id: string;
  pp?: number;
  maxpp?: number;
  disabled?: boolean;
  target?: string;
}
interface RequestActivePokemon {
  moves: RequestMove[];
  canTerastallize?: string | false;
  trapped?: boolean;
}
interface RequestSidePokemon {
  ident: string;      // e.g. "p1: Great Tusk"
  details: string;    // e.g. "Great Tusk, L100"
  condition: string;  // e.g. "331/331" or "0 fnt"
  active: boolean;
}
interface BattleRequest {
  rqid?: number;
  active?: RequestActivePokemon[];
  side: { name: string; id: string; pokemon: RequestSidePokemon[] };
  forceSwitch?: boolean[];
  wait?: boolean;
  teamPreview?: boolean;
}

export class Battle {
  readonly logLines: string[] = [];
  /** Showdown ids of every opponent Pokémon revealed so far (preview + switches). */
  private readonly opponentTeam = new Set<string>();
  /** Which player slot we are, and the opponent's — determined from `|player|` lines. */
  private myPlayer?: 'p1' | 'p2';
  private oppPlayer: 'p1' | 'p2' = 'p2'; // assume we're p1 until a |player| line says otherwise
  private oppActiveId?: string; // the opponent's currently-active Pokémon
  private lastRequest?: BattleRequest;
  private ended = false;

  constructor(
    private readonly room: string,
    private readonly client: ShowdownClient,
    private readonly claude: ClaudeEngine,
    private readonly memory: Memory,
    private readonly myName: string,
    private readonly onEnd: (b: Battle, won: boolean | null) => void,
  ) {}

  /** Perspective for reflection: our slot/name and the opponent's slot. */
  getMyPlayer(): string {
    return this.myPlayer ?? 'p1';
  }
  getOppPlayer(): string {
    return this.oppPlayer;
  }

  /** Feed a batch of protocol lines for this room. */
  async handleLines(lines: string[]): Promise<void> {
    for (const line of lines) {
      if (!line.startsWith('|')) continue;
      this.trackReveals(line);
      const parts = line.slice(1).split('|');
      const cmd = parts[0];

      if (cmd === 'request') {
        const json = parts.slice(1).join('|');
        if (json.trim()) await this.handleRequest(JSON.parse(json) as BattleRequest);
      } else if (cmd === 'win') {
        this.finish(parts[1]);
      } else if (cmd === 'tie') {
        this.finish(null);
      } else if (cmd === 'error') {
        // e.g. "|error|[Invalid choice] ...". Recover with a guaranteed-legal fallback so we
        // don't stall until the timer forfeits. Log it so we can learn what went wrong.
        console.log(`   ⚠️  battle error in ${this.room}: ${parts.slice(1).join('|')}`);
        this.logLines.push(line);
        if (this.lastRequest && !this.lastRequest.wait && !this.lastRequest.teamPreview) {
          this.client.send(this.room, `/choose ${this.fallbackChoice(this.lastRequest)}|${this.lastRequest.rqid ?? ''}`);
        }
      } else {
        this.logLines.push(line);
      }
    }
  }

  private async handleRequest(req: BattleRequest): Promise<void> {
    this.lastRequest = req;
    if (req.wait) return; // opponent is choosing; nothing to do

    const opponentIds = [...this.opponentTeam];

    if (req.teamPreview) {
      const context = await this.memory.battleContext(opponentIds);
      const reply = await this.claude.chooseLead(context, this.renderPreview(req));
      const order = this.parseLead(reply, req.side.pokemon.length);
      this.client.send(this.room, `/choose team ${order}|${req.rqid ?? ''}`);
      return;
    }

    const card = this.oppActiveId ? await speciesCard(this.oppActiveId) : null;
    const state = (card ? `OPPONENT ACTIVE: ${card}\n\n` : '') + this.renderState(req);
    const context = await this.memory.battleContext(opponentIds);
    const reply = await this.claude.chooseAction(context, state);
    const choice = this.parseDecision(reply, req);
    this.client.send(this.room, `/choose ${choice}|${req.rqid ?? ''}`);
  }

  /** Turn the request + recent log into a compact prompt for Claude. */
  private renderState(req: BattleRequest): string {
    const lines: string[] = [];
    lines.push(`ROOM: ${this.room}`);

    const team = req.side.pokemon
      .map((p, i) => `  ${i + 1}. ${p.details} — ${p.condition}${p.active ? ' (active)' : ''}`)
      .join('\n');
    lines.push(`YOUR TEAM:\n${team}`);

    if (req.forceSwitch?.some(Boolean)) {
      lines.push('YOU MUST SWITCH. Legal: ' + this.legalSwitches(req).join(', '));
    } else if (req.active?.[0]) {
      const moves = req.active[0].moves
        .map((m, i) => `move ${i + 1} = ${m.move}${m.disabled ? ' (disabled)' : ''} [pp ${m.pp ?? '?'}]`)
        .join('; ');
      lines.push(`LEGAL MOVES: ${moves}`);
      if (req.active[0].canTerastallize) {
        lines.push(`TERA AVAILABLE: append " tera" to a move to Terastallize into ${req.active[0].canTerastallize}.`);
      }
      if (!req.active[0].trapped) {
        lines.push('LEGAL SWITCHES: ' + this.legalSwitches(req).join(', '));
      }
    }

    lines.push('\nRECENT BATTLE LOG:\n' + this.logLines.slice(-40).join('\n'));
    return lines.join('\n');
  }

  private legalSwitches(req: BattleRequest): string[] {
    return req.side.pokemon
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => !p.active && !p.condition.endsWith(' fnt'))
      .map(({ p, i }) => `switch ${i + 1} (${p.details})`);
  }

  /** Public snapshot of the opponent's revealed team (Showdown ids). */
  getOpponentIds(): string[] {
    return [...this.opponentTeam];
  }

  /**
   * Determine our player slot from `|player|` lines, then learn the OPPONENT's Pokémon from their
   * preview (`|poke|pX|...`) and reveals (`|switch|/|drag|pXa: ...`). Perspective-aware so it works
   * whether the ladder assigns us p1 or p2.
   */
  private trackReveals(line: string): void {
    const player = /^\|player\|(p[12])\|([^|]*)\|/.exec(line);
    if (player && toId(player[2]) === toId(this.myName)) {
      this.myPlayer = player[1] as 'p1' | 'p2';
      this.oppPlayer = this.myPlayer === 'p1' ? 'p2' : 'p1';
    }
    const opp = this.oppPlayer;
    const preview = new RegExp(`^\\|poke\\|${opp}\\|([^,|]+)`).exec(line);
    if (preview) this.opponentTeam.add(toId(preview[1]));
    const reveal = new RegExp(`^\\|(?:switch|drag|replace)\\|${opp}[a-c]: [^|]+\\|([^,|]+)`).exec(line);
    if (reveal) {
      const rid = toId(reveal[1]);
      this.opponentTeam.add(rid);
      this.oppActiveId = rid; // whoever the opponent just brought in is now active
    }
  }

  /** Render team preview for the lead chooser: our six + the opponent's revealed six. */
  private renderPreview(req: BattleRequest): string {
    const ours = req.side.pokemon
      .map((p, i) => `  ${i + 1}. ${p.details}`)
      .join('\n');
    const theirs = this.opponentTeam.size
      ? [...this.opponentTeam].map((id) => `  - ${id}`).join('\n')
      : '  (none revealed)';
    return `YOUR TEAM (choose lead order over these slots):\n${ours}\n\nOPPONENT REVEALED:\n${theirs}`;
  }

  /** Parse a `LEAD: 231456` line into a legal team ordering; fall back to natural order. */
  private parseLead(reply: string, teamSize: number): string {
    const natural = Array.from({ length: teamSize }, (_, i) => i + 1).join('');
    const raw = /LEAD:\s*([0-9]+)/i.exec(reply)?.[1] ?? '';
    const digits = [...raw].map(Number).filter((n) => n >= 1 && n <= teamSize);
    const unique = [...new Set(digits)];
    if (unique.length === 0) return natural;
    // Append any missing slots so the ordering is a full, valid permutation.
    for (let i = 1; i <= teamSize; i++) if (!unique.includes(i)) unique.push(i);
    return unique.join('');
  }

  /**
   * Extract the `DECISION:` line from Claude's reply and map it to a Showdown /choose argument.
   * Falls back to the first legal move if parsing fails, so the bot never times out.
   */
  private parseDecision(reply: string, req: BattleRequest): string {
    const m = /DECISION:\s*(.+)$/im.exec(reply);
    const raw = m?.[1]?.trim().toLowerCase() ?? '';

    if (raw.startsWith('switch')) {
      const n = /switch\s+(\d+)/.exec(raw)?.[1];
      if (n) return `switch ${n}`;
    }
    if (raw.startsWith('move')) {
      const n = /move\s+(\d+)/.exec(raw)?.[1];
      const tera = /\btera\b/.test(raw) ? ' terastallize' : '';
      if (n) return `move ${n}${tera}`;
    }
    return this.fallbackChoice(req);
  }

  /** A choice that is always legal for the given request: first usable move, else first switch. */
  private fallbackChoice(req: BattleRequest): string {
    if (req.forceSwitch?.some(Boolean)) {
      const idx = req.side.pokemon.findIndex((p) => !p.active && !p.condition.endsWith(' fnt'));
      if (idx >= 0) return `switch ${idx + 1}`;
    }
    const firstMove = req.active?.[0]?.moves.findIndex((mv) => !mv.disabled);
    if (firstMove !== undefined && firstMove >= 0) return `move ${firstMove + 1}`;
    const sw = req.side.pokemon.findIndex((p) => !p.active && !p.condition.endsWith(' fnt'));
    if (sw >= 0) return `switch ${sw + 1}`;
    return 'default';
  }

  private finish(winnerName: string | null): void {
    if (this.ended) return;
    this.ended = true;
    const me = this.lastRequest?.side.name;
    const won = winnerName === null ? null : toId(winnerName) === toId(me ?? '');
    this.onEnd(this, won);
  }
}
