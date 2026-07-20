import WebSocket from 'ws';
import { EventEmitter } from 'node:events';

/**
 * Minimal Pokémon Showdown protocol client.
 *
 * Handles: connecting over WebSocket, the challstr/assertion login handshake, and
 * splitting incoming frames into room-tagged message lines. Higher layers (battle loop)
 * subscribe to 'line' events and send commands back with `send`.
 *
 * Protocol reference: pokemon-showdown/sim/SIM-PROTOCOL.md and PROTOCOL.md in the server repo.
 */
export interface ShowdownClientOptions {
  wsUrl: string;
  loginUrl: string;
  name: string;
  /** Password for a registered account, or undefined for an unregistered name (local --no-security). */
  password?: string;
}

export interface RoomMessage {
  /** Room id the lines belong to ('' for global/lobby, e.g. 'battle-gen9ou-123' for a battle). */
  room: string;
  /** Raw protocol lines, each like `|player|p1|Name|...`. */
  lines: string[];
}

export declare interface ShowdownClient {
  on(event: 'message', listener: (msg: RoomMessage) => void): this;
  on(event: 'login', listener: (name: string) => void): this;
  on(event: 'open', listener: () => void): this;
  on(event: 'close', listener: () => void): this;
  on(event: 'error', listener: (err: Error) => void): this;
}

export class ShowdownClient extends EventEmitter {
  private ws?: WebSocket;
  private loggedIn = false;

  constructor(private readonly opts: ShowdownClientOptions) {
    super();
  }

  connect(): void {
    const ws = new WebSocket(this.opts.wsUrl);
    this.ws = ws;
    ws.on('open', () => this.emit('open'));
    ws.on('error', (err) => this.emit('error', err as Error));
    ws.on('close', () => this.emit('close'));
    ws.on('message', (data) => this.handleFrame(data.toString()));
  }

  /** Send a command to a room. Empty room = global. e.g. send('battle-...', '/choose move 1'). */
  send(room: string, message: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error('Cannot send: socket not open');
    }
    this.ws.send(`${room}|${message}`);
  }

  private handleFrame(frame: string): void {
    // A frame is one or more lines. If it starts with '>', the first line names the room.
    let room = '';
    let body = frame;
    if (frame.startsWith('>')) {
      const nl = frame.indexOf('\n');
      room = frame.slice(1, nl === -1 ? undefined : nl);
      body = nl === -1 ? '' : frame.slice(nl + 1);
    }
    const lines = body.split('\n');

    for (const line of lines) {
      if (line.startsWith('|challstr|')) {
        void this.handleChallstr(line.slice('|challstr|'.length));
      }
    }
    this.emit('message', { room, lines });
  }

  private async handleChallstr(challstr: string): Promise<void> {
    const assertion = await this.getAssertion(challstr);
    if (!assertion) {
      this.emit('error', new Error(`Failed to get login assertion for ${this.opts.name}`));
      return;
    }
    // /trn <name>,0,<assertion> logs in.
    this.send('', `/trn ${this.opts.name},0,${assertion}`);
    this.loggedIn = true;
    this.emit('login', this.opts.name);
  }

  /**
   * Fetch a login assertion. The public login server issues valid assertions for unregistered
   * names, which a local server started with `--no-security` accepts. Registered names need a
   * password (act=login). Returns the assertion string or null.
   */
  private async getAssertion(challstr: string): Promise<string | null> {
    const params = new URLSearchParams();
    if (this.opts.password) {
      params.set('act', 'login');
      params.set('name', this.opts.name);
      params.set('pass', this.opts.password);
    } else {
      params.set('act', 'getassertion');
      params.set('userid', toId(this.opts.name));
    }
    params.set('challstr', challstr);

    const res = await fetch(this.opts.loginUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });
    const text = await res.text();

    if (this.opts.password) {
      // Response is `]` + JSON.
      const json = JSON.parse(text.slice(1));
      return json.assertion || null;
    }
    // getassertion returns the assertion directly; a leading ';' means the name needs a password.
    if (text.startsWith(';')) return null;
    return text.trim() || null;
  }
}

/** Showdown's id normalizer: lowercase alphanumerics only. */
export function toId(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}
