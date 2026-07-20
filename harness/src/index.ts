import { exec } from 'node:child_process';
import { platform } from 'node:os';
import { config, spectateUrl } from './config.js';
import { ShowdownClient, toId } from './showdown/client.js';
import { packTeam } from './showdown/teams.js';
import { speciesMeta } from './showdown/dex.js';
import { Memory } from './memory/memory.js';
import { ClaudeEngine } from './ai/claude.js';
import { buildTeam } from './teambuilder.js';
import { Battle } from './battle/battle.js';

/**
 * Orchestrator: log a single account into the REAL Pokémon Showdown server, build a team from
 * memory, ladder in the chosen format against humans, play each battle with Claude, and after
 * each game write a log + lesson back to memory. Prints a spectate URL for each battle.
 */
async function main(): Promise<void> {
  const memory = new Memory(config.memoryDir);
  const claude = new ClaudeEngine(config.anthropicApiKey, config.claudeModel);

  // Current team state — rebuilt if the validator rejects it.
  let teamFile = '';
  let team = await prepareTeam();
  let packed = await packTeam(team.exportText);
  let rebuildsLeft = 3;

  async function prepareTeam(feedback?: string) {
    // First build with a pinned starter team (if configured) — skip Claude teambuilding.
    // On a validator rejection (feedback set) fall back to Claude to repair it.
    if (config.teamFile && !feedback) {
      console.log(`📋 Using starter team → ${config.teamFile}`);
      const loaded = await memory.loadTeamPaste(config.teamFile);
      teamFile = config.teamFile.split('/').pop() ?? 'starter.md';
      return { markdown: loaded.markdown, exportText: loaded.exportText, slug: teamFile.replace(/\.md$/, '') };
    }
    console.log(feedback ? '🧠 Rebuilding team after validator feedback…' : '🧠 Building a team from memory…');
    const built = await buildTeam(claude, memory, config.format, feedback);
    teamFile = await memory.saveTeam(built.slug, built.markdown);
    console.log(`   team saved → memory/teams/${teamFile}`);
    return built;
  }

  const client = new ShowdownClient({
    wsUrl: config.wsUrl,
    loginUrl: config.loginUrl,
    name: config.username,
    password: config.password,
  });

  const battles = new Map<string, Battle>();
  const finishedRooms = new Set<string>();
  let gamesLeft = config.maxGames <= 0 ? Infinity : config.maxGames;
  let searching = false;

  const startSearch = () => {
    if (gamesLeft <= 0) {
      console.log('✅ Reached MAX_GAMES. Done.');
      process.exit(0);
    }
    if (searching || battles.size > 0) return;
    searching = true;
    console.log(`🔍 Setting team and searching ${config.format}…`);
    client.send('', `/utm ${packed}`);
    client.send('', `/search ${config.format}`);
  };

  client.on('open', () => console.log('🔌 Connected to', config.wsUrl));
  client.on('error', (err) => console.error('⚠️ ', err.message));
  client.on('close', () => console.log('🔌 Disconnected'));

  client.on('message', async ({ room, lines }) => {
    // Global messages: detect successful login, then start laddering.
    for (const line of lines) {
      if (line.startsWith('|updateuser|')) {
        // Format: |updateuser|<name>|<named 0/1>|<avatar>|<settings>
        const parts = line.split('|');
        const name = parts[2] ?? '';
        const named = parts[3] ?? '';
        if (named === '1' && name.toLowerCase().includes(config.username.toLowerCase())) {
          console.log(`👤 Logged in as ${name}`);
          startSearch();
        }
      }
      // Surface anything the server tells us at the global level (validation errors, etc.).
      if (line.startsWith('|popup|')) {
        const text = line.slice('|popup|'.length).replace(/\|\|/g, '\n');
        console.log('💬 popup:', text.replace(/\n/g, ' '));
        if (/team was rejected/i.test(text)) {
          searching = false;
          if (rebuildsLeft > 0) {
            rebuildsLeft -= 1;
            team = await prepareTeam(text);
            packed = await packTeam(team.exportText);
            startSearch();
          } else {
            console.error('❌ Out of rebuild attempts; team keeps failing validation. Stopping.');
            process.exit(1);
          }
        }
      }
      if (line.startsWith('|error|')) console.log('❗ error:', line.slice('|error|'.length));
      if (line.startsWith('|updatesearch|')) console.log('🔎 updatesearch:', line.slice('|updatesearch|'.length));
    }

    // Battle rooms.
    if (room.startsWith('battle-')) {
      if (finishedRooms.has(room)) return; // ignore trailing frames after a game ends
      let battle = battles.get(room);
      if (!battle) {
        searching = false;
        const url = spectateUrl(room);
        console.log(`\n⚔️  New battle: ${room}`);
        console.log(`👀 Spectate: ${url}\n`);
        openInBrowser(url); // pop the battle open so you can watch live
        client.send(room, '/timer on'); // avoid stalling a human opponent
        battle = new Battle(room, client, claude, memory, config.username, (b, won) => {
          void onBattleEnd(room, b, won);
        });
        battles.set(room, battle);
      }
      await battle.handleLines(lines);
    }
  });

  const onBattleEnd = async (room: string, battle: Battle, won: boolean | null) => {
    const result = won === null ? 'TIE' : won ? 'WIN' : 'LOSS';
    console.log(`🏁 ${room} → ${result}`);
    battles.delete(room);
    finishedRooms.add(room);
    try { client.send(room, '/leave'); } catch { /* socket may be closing */ }
    gamesLeft -= 1;

    // Authoritative opponent list from the battle log (perspective-aware), used everywhere.
    const opponentIds = battle.getOpponentIds();
    const date = new Date().toISOString().slice(0, 10);

    // Reflect: write a game log and maybe a lesson.
    try {
      const perspective =
        `PERSPECTIVE: You are player ${battle.getMyPlayer()} (username "${config.username}"). ` +
        `The opponent is player ${battle.getOppPlayer()}, whose revealed team is: ${opponentIds.join(', ') || 'unknown'}. ` +
        `The OFFICIAL result of this game is ${result}. Write the log strictly from your perspective; ` +
        `do not swap the two sides.`;
      const summary = `${perspective}\n\n# Raw battle log (Showdown protocol lines)\n${battle.logLines.join('\n')}`;
      const context = await memory.battleContext(opponentIds);
      const reflection = await claude.reflect(context, summary, {
        battleId: room,
        date,
        format: config.format,
        teamSlug: team.slug,
        teamFile,
        result,
        replayUrl: spectateUrl(room),
      });
      const logFile = await memory.saveGameLog(room, reflection);
      console.log(`   log saved → memory/games/${logFile}`);

      const grab = (re: RegExp) => {
        const v = re.exec(reflection)?.[1]?.trim();
        return v && v.toLowerCase() !== 'none' ? v : '';
      };
      const teamLesson = grab(/TEAM_LESSON:\s*(.+)/i);
      const tacticLesson = grab(/TACTIC_LESSON:\s*(.+)/i);
      const keyTactic = grab(/KEY_TACTIC:\s*(.+)/i);
      const gameLink = `games/${logFile}`;
      // Fall back to Claude's OPPONENTS list only if the log gave us nothing.
      const oppIds = opponentIds.length
        ? opponentIds
        : grab(/OPPONENTS:\s*(.+)/i).split(/[,\s]+/).filter(Boolean);

      await memory.appendLedger(result, oppIds, keyTactic, gameLink);
      const rec = await memory.recordGame({
        date, result, opponentIds: oppIds, keyTactic, teamSlug: team.slug, logFile,
      });
      console.log(`   📊 record → ${rec.w}W–${rec.l}L${rec.t ? `–${rec.t}T` : ''} (memory/games/record.md)`);
      if (teamLesson) {
        await memory.appendTeamLesson(teamLesson, gameLink);
        console.log(`   📐 team lesson → ${teamLesson}`);
      }
      if (tacticLesson) {
        await memory.appendTacticLesson(tacticLesson, gameLink);
        console.log(`   ⚔️  tactic lesson → ${tacticLesson}`);
      }

      // Per-Pokémon durable notes (immunities, abilities, surprise sets) → threat pages.
      const notesBlock = /POKEMON_NOTES:\s*\n?([\s\S]*)$/i.exec(reflection)?.[1] ?? '';
      for (const nl of notesBlock.split('\n')) {
        const m = /^\s*-\s*([A-Za-z0-9-]+)\s*:\s*(.+)$/.exec(nl);
        if (!m) continue;
        const id = toId(m[1]);
        const note = m[2].trim();
        if (!id || !note) continue;
        const meta = await speciesMeta(id);
        const res = await memory.appendPokemonNote(id, note, gameLink, meta ?? undefined);
        console.log(`   🧬 note[${id}] ${res} → ${note}`);
      }
    } catch (err) {
      console.error('   reflection failed:', (err as Error).message);
    }

    setTimeout(startSearch, 1500);
  };

  client.connect();
}

/**
 * Open a URL in the default browser so you can spectate live. Best-effort and non-fatal.
 * Disable by setting OPEN_BROWSER=0. On macOS you'll likely be logged out / a different account
 * there, so it lands as a spectator (see README on same-account caveats).
 */
function openInBrowser(url: string): void {
  if (process.env.OPEN_BROWSER === '0') return;
  const cmd =
    platform() === 'darwin' ? 'open' : platform() === 'win32' ? 'start ""' : 'xdg-open';
  exec(`${cmd} "${url}"`, (err) => {
    if (err) console.log(`   (couldn't auto-open browser: ${err.message})`);
  });
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
