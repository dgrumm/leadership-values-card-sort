/* eslint-disable @typescript-eslint/no-explicit-any -- the harness reaches into the Durable Object instance on purpose, like a debugger. */
/**
 * The multi-client simulation (plan: test strategy, layer 2). It runs the real session Durable
 * Object in the Workers test pool. Each scripted client talks to it over a real socket and
 * keeps its view with the app's own sync client (shared/src/protocol/sync.ts). Between them a
 * seeded scheduler delays, drops, duplicates and reorders messages in both directions,
 * reconnects clients, restarts the server and moves the clock. The same seed makes the same
 * choices, so a failing seed can be replayed.
 *
 * The checks that judge the outcome live in party/sim and are locked; this file only runs it.
 */
import { SELF, env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { initialSync, progressMatches, receive, type ProgressReport, type SessionState, type SyncState } from '@values-cards/shared';
import { CLASSIC_TEMPLATE } from '@values-cards/decks/templates.js';
import { GameConfigSchema } from '@values-cards/shared';
import { mintCreatorToken } from '../token';
import type { Env } from '../env';

const testEnv = env as unknown as Env;

/** runInDurableObject with plain types: its own generics run too deep for tsc on this object. */
const inObject = runInDurableObject as unknown as <T>(stub: DurableObjectStub, fn: (instance: any, state: DurableObjectState) => T | Promise<T>) => Promise<T>;

export interface Faults {
  delay: number;
  drop: number;
  duplicate: number;
  reorder: number;
  reconnect: number;
}
const NO_FAULTS: Faults = { delay: 0, drop: 0, duplicate: 0, reorder: 0, reconnect: 0 };

export interface SimStats {
  delayed: number;
  dropped: number;
  duplicated: number;
  reordered: number;
  reconnects: number;
  lateJoins: number;
  restarts: number;
  dropouts: number;
  reconnectAlls: number;
  facilitatorDropouts: number;
  /** Shares the server accepted, by how many cards were shared (N10). */
  sharesBySize: Record<number, number>;
}

/** A small seeded random number generator (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Queued {
  raw: string;
  at: number;
}

const pause = (ms = 0) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** One scheduler shared by every client of a run: a tick counter, the dice and the tallies. */
class Scheduler {
  tick = 0;
  faults: Faults = NO_FAULTS;
  readonly stats: SimStats = { delayed: 0, dropped: 0, duplicated: 0, reordered: 0, reconnects: 0, lateJoins: 0, restarts: 0, dropouts: 0, reconnectAlls: 0, facilitatorDropouts: 0, sharesBySize: {} };
  /** Accepted shares already counted, by participant and version, so a duplicated message counts once. */
  readonly sharesSeen = new Set<string>();
  constructor(readonly random: () => number) {}

  /** Puts a message on a queue, maybe late, twice, out of order or not at all. */
  enqueue(queue: Queued[], raw: string): void {
    const f = this.faults;
    if (this.random() < f.drop) {
      this.stats.dropped++;
      return;
    }
    const copies = this.random() < f.duplicate ? 2 : 1;
    if (copies === 2) this.stats.duplicated++;
    for (let i = 0; i < copies; i++) {
      let at = this.tick;
      if (this.random() < f.delay) {
        at += 1 + Math.floor(this.random() * 4);
        this.stats.delayed++;
      }
      const item = { raw, at };
      if (queue.length > 0 && this.random() < f.reorder) {
        queue.splice(Math.floor(this.random() * queue.length), 0, item);
        this.stats.reordered++;
      } else queue.push(item);
    }
  }

  /** Takes every message that is due, in queue order. */
  due(queue: Queued[]): string[] {
    const out: string[] = [];
    for (let i = 0; i < queue.length; ) {
      if (queue[i]!.at <= this.tick) out.push(queue.splice(i, 1)[0]!.raw);
      else i++;
    }
    return out;
  }
}

export interface SimClient {
  readonly label: string;
  participantId: string | null;
  /** The last progress this device reported, for the invariants. */
  local: { round: number; sorted: number } | null;
  readonly errors: { code: string; message: string }[];
  send(intent: Record<string, unknown>): void;
  view(): SessionState | null;
  receivedRaw(): string[];
  disconnect(): void;
  reconnect(): Promise<void>;
}

class Client implements SimClient {
  participantId: string | null = null;
  token: string | null = null;
  local: { round: number; sorted: number } | null = null;
  readonly errors: { code: string; message: string }[] = [];
  private sync: SyncState = initialSync;
  private ws: WebSocket | null = null;
  private readonly inbound: Queued[] = [];
  private readonly outbound: Queued[] = [];
  private readonly raw: string[] = [];
  /** After a reconnect, until the snapshot arrives: the rejoin may need sending again. */
  awaitingRejoin = false;
  traffic = 0;

  constructor(
    readonly label: string,
    private readonly code: string,
    private readonly scheduler: Scheduler,
  ) {}

  async open(fresh = false): Promise<void> {
    // A kept socket is only good while it's open: a server restart closes them all.
    let ws: WebSocket | undefined;
    const idle = fresh ? [] : (IDLE.get(this.code) ?? []);
    while (!ws && idle.length > 0) {
      const candidate = idle.pop()!;
      if (candidate.readyState === WebSocket.OPEN) ws = candidate;
    }
    if (!ws) {
      const response = await SELF.fetch(`http://sim/api/session/${this.code}/ws`, { headers: { Upgrade: 'websocket' } });
      ws = response.webSocket ?? undefined;
      if (!ws) throw new Error(`no socket for ${this.code}: ${response.status}`);
      ws.accept();
    }
    const socket = ws;
    socket.addEventListener('message', (event) => {
      if (this.ws !== socket) return;
      this.traffic++;
      this.scheduler.enqueue(this.inbound, event.data as string);
    });
    this.ws = socket;
  }

  /** Hands the open socket back for the next run on this code, without closing it. */
  release(): void {
    const ws = this.ws;
    this.ws = null;
    if (ws) IDLE.set(this.code, [...(IDLE.get(this.code) ?? []), ws]);
  }

  /** Sends straight away, past the scheduler: used to set a run up before the faults start. */
  sendNow(message: Record<string, unknown>): void {
    this.traffic++;
    this.write(JSON.stringify(message));
  }

  /** Like the app, sends only on an open socket; anything else is lost, as on a real dropped line. */
  private write(raw: string): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(raw);
  }

  send(intent: Record<string, unknown>): void {
    const message = { ...intent, intentId: crypto.randomUUID(), ...(this.token ? { token: this.token } : {}) };
    this.traffic++;
    this.scheduler.enqueue(this.outbound, JSON.stringify(message));
  }

  isOpen(): boolean {
    return this.ws !== null;
  }

  ping(): void {
    this.scheduler.enqueue(this.outbound, JSON.stringify({ type: 'ping' }));
  }

  /** What this device holds, in the server's shape: devices never get the server's bookkeeping (N14), so it reads empty. */
  view(): SessionState | null {
    const session = this.sync.session;
    return session ? { ...session, processedIntents: {}, processedJoins: {} } : null;
  }

  receivedRaw(): string[] {
    return [...this.raw];
  }

  /** Delivers what is due in both directions. */
  pump(): void {
    for (const raw of this.scheduler.due(this.outbound)) this.write(raw);
    for (const raw of this.scheduler.due(this.inbound)) this.handle(raw);
  }

  pending(): number {
    return this.inbound.length + this.outbound.length;
  }

  private handle(raw: string): void {
    this.raw.push(raw);
    const result = receive(this.sync, raw);
    this.sync = result.sync;
    if (result.reply) this.scheduler.enqueue(this.outbound, JSON.stringify(result.reply));
    const message = result.message;
    if (message?.type === 'welcome') {
      this.participantId = message.participantId;
      this.token = message.participantToken;
    } else if (message?.type === 'error') {
      this.errors.push({ code: message.code, message: message.message });
    }
    const parsed = JSON.parse(raw) as { type?: string; version?: number; patch?: { reveals?: Record<string, Record<string, { cards: number[] }>> } };
    if (!result.dropped && parsed.type === 'state') this.awaitingRejoin = false;
    // The server's answer to an accepted share is a patch carrying this player's final-round plaque.
    const shared = this.participantId ? parsed.patch?.reveals?.[this.participantId]?.[3] : undefined;
    if (parsed.type === 'patch' && shared) {
      const key = `${this.participantId}:${parsed.version}`;
      if (!this.scheduler.sharesSeen.has(key)) {
        this.scheduler.sharesSeen.add(key);
        const sizes = this.scheduler.stats.sharesBySize;
        sizes[shared.cards.length] = (sizes[shared.cards.length] ?? 0) + 1;
      }
    }
  }

  disconnect(): void {
    this.ws?.close();
    this.ws = null;
    this.inbound.length = 0;
    this.outbound.length = 0;
  }

  async reconnect(): Promise<void> {
    this.disconnect();
    await this.open(true);
    this.awaitingRejoin = true;
    this.rejoin();
  }

  rejoin(): void {
    if (this.participantId) this.send({ type: 'rejoin' });
  }
}

export interface Sim {
  join(name: string, options?: { creator?: boolean }): Promise<SimClient>;
  settle(): Promise<void>;
  server(): SessionState;
  clock: { advance(ms: number): Promise<void> };
  restartServer(): Promise<void>;
}

async function createSession(): Promise<{ code: string; creatorToken: string }> {
  // Runs reuse a few session codes: the test pool slows down with every new Durable Object it
  // keeps, and a long run of seeds would otherwise create hundreds. A finished run wipes its
  // object (close()), so the next run starts it fresh, as a new session would.
  const code = FREE_CODES.shift();
  if (code) {
    const stub = testEnv.Session.get(testEnv.Session.idFromName(code));
    const init = await stub.fetch('http://session/internal/init', { method: 'POST', body: JSON.stringify({ code, config: GameConfigSchema.parse(CLASSIC_TEMPLATE) }) });
    if (init.status !== 201) throw new Error(`init failed: ${init.status}`);
    return { code, creatorToken: await mintCreatorToken(testEnv.SESSION_TOKEN_SECRET as string, code) };
  }
  const response = await SELF.fetch('http://sim/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  if (response.status !== 200) throw new Error(`create failed: ${response.status}`);
  return response.json();
}

/** Codes of wiped sessions, ready to be used again. */
const FREE_CODES: string[] = [];

/**
 * Open sockets left over from earlier runs, by session code. Opening a socket in the test pool
 * gets slower with every socket it has ever opened, so a run of hundreds of seeds reuses them:
 * a socket to a wiped session is as good as a new one once it joins again.
 */
const IDLE = new Map<string, WebSocket[]>();

class SimRun implements Sim {
  readonly clients: Client[] = [];
  private cached: SessionState | null = null;
  private offset = 0;
  readonly scheduler: Scheduler;

  constructor(
    private readonly code: string,
    private readonly creatorToken: string,
    seed: number,
  ) {
    this.scheduler = new Scheduler(rng(seed));
  }

  /** Untyped on purpose: the typed stub makes runInDurableObject's types too deep for tsc. */
  private stub(): DurableObjectStub {
    return testEnv.Session.get(testEnv.Session.idFromName(this.code)) as unknown as DurableObjectStub;
  }

  async join(name: string, options: { creator?: boolean } = {}): Promise<Client> {
    const client = new Client(`${name}#${this.clients.length + 1}`, this.code, this.scheduler);
    await client.open();
    client.sendNow({ type: 'join', intentId: crypto.randomUUID(), name, ...(options.creator ? { creatorToken: this.creatorToken } : {}) });
    this.clients.push(client);
    for (let i = 0; i < 200 && !client.participantId; i++) await this.step();
    if (!client.participantId) throw new Error(`${name} was never welcomed`);
    return client;
  }

  /** One tick: deliver what's due everywhere, then let the sockets move. */
  async step(): Promise<void> {
    for (const c of this.clients) c.pump();
    await pause(1);
    this.scheduler.tick++;
  }

  /** Runs with no faults until no message has moved for a while, then reads the server. */
  async settle(): Promise<void> {
    const faults = this.scheduler.faults;
    this.scheduler.faults = NO_FAULTS;
    // A server change can land just after the line goes quiet (a socket's close is handled a
    // moment later, more so on a slow machine). So once quiet, check that every connected
    // client has caught up with the server, and if not, let the heartbeat bring it up to date,
    // as the app's own heartbeat would.
    for (let attempt = 0; attempt < 10; attempt++) {
      await this.quiet();
      await this.read();
      const behind = this.clients.filter((c) => c.isOpen() && (c.view()?.version ?? -1) < this.cached!.version);
      if (behind.length === 0) break;
      for (const c of behind) c.ping();
    }
    this.scheduler.faults = faults;
  }

  /** Steps until no message has moved for a while: 8 ticks and at least 25 ms. */
  private async quiet(): Promise<void> {
    let quietTicks = 0;
    let quietSince = Date.now();
    let last = -1;
    for (let i = 0; i < 4000 && (quietTicks < 8 || Date.now() - quietSince < 25); i++) {
      await this.step();
      const traffic = this.clients.reduce((n, c) => n + c.traffic + c.pending(), 0);
      if (traffic === last && this.clients.every((c) => c.pending() === 0)) quietTicks++;
      else {
        quietTicks = 0;
        quietSince = Date.now();
      }
      last = traffic;
    }
  }

  /** Wipes the session and keeps its sockets for the next run (see IDLE). */
  async close(): Promise<void> {
    for (const c of this.clients) c.release();
    await inObject(this.stub(), async (instance, state) => {
      await state.storage.deleteAlarm();
      await state.storage.deleteAll();
      instance.session = null;
    });
    FREE_CODES.push(this.code);
  }

  async read(): Promise<void> {
    const json = await inObject(this.stub(), (instance): string => JSON.stringify(instance.session));
    this.cached = JSON.parse(json) as SessionState;
  }

  server(): SessionState {
    if (!this.cached) throw new Error('settle() first');
    return this.cached;
  }

  clock = {
    advance: async (ms: number) => {
      this.offset += ms;
      const alarm = await inObject(this.stub(), (_i, state) => state.storage.getAlarm());
      if (alarm !== null && alarm <= Date.now() + this.offset) await runDurableObjectAlarm(this.stub());
      await this.read();
    },
  };

  /** Memory gone and every socket dropped; storage stays, as when Cloudflare moves or restarts the object. */
  async restartServer(): Promise<void> {
    await inObject(this.stub(), async (instance, state) => {
      for (const ws of state.getWebSockets()) ws.close(1012, 'restart');
      instance.session = null;
      await instance.onStart();
    });
    IDLE.delete(this.code);
    for (const c of this.clients) c.disconnect();
    await this.read();
  }
}

export async function openSim(options: { seed: number }): Promise<Sim> {
  const { code, creatorToken } = await createSession();
  return new SimRun(code, creatorToken, options.seed);
}

/** A device's own sort, as counts: enough to drive the protocol like the app does. */
interface Device {
  client: Client;
  round: number;
  sorted: number;
  kept: number;
  done: boolean;
  seq: number;
  shared: boolean;
  cards: number[];
}

const ROUND_SIZES = [40, 8, 8];

function report(d: Device): ProgressReport {
  return { round: d.round, sorted: d.sorted, kept: d.kept, total: ROUND_SIZES[d.round - 1]!, done: d.done };
}

function sendProgress(d: Device): void {
  d.seq++;
  d.client.local = { round: d.round, sorted: d.sorted };
  d.client.send({ type: 'reportProgress', ...report(d), seq: d.seq });
}

/** What the app does when it hears back: anything the server doesn't show yet gets sent again. */
function reconcile(d: Device): void {
  const view = d.client.view();
  if (d.client.awaitingRejoin || !view) {
    d.client.rejoin();
    d.client.ping();
    return;
  }
  const me = view.participants[d.client.participantId!];
  if (!progressMatches(me?.progress, report(d))) sendProgress(d);
  const revealed = Object.keys(view.reveals[d.client.participantId!] ?? {}).length > 0;
  if (d.shared && !revealed) d.client.send({ type: 'reveal', round: 3, snapshot: { cards: d.cards, ranked: true, revealedAt: 1 } });
  if (!d.shared && revealed) d.client.send({ type: 'unreveal', round: 3 });
  d.client.ping();
}

export interface SimResult {
  server: SessionState;
  clients: SimClient[];
  stats: SimStats;
}

export interface SimOptions {
  seed: number;
  players: number;
  steps: number;
  faults: Faults;
  /** People who join while the game is under way, at random steps. */
  lateJoiners?: number;
  /** Server restarts in the middle of the faulty traffic; every client then reconnects. */
  restarts?: number;
  /** Players who go offline for a stretch of steps, sorting on as the app lets them. */
  dropouts?: { count: number; steps: number };
  /** Near the end, every client drops and reconnects in the same moment. */
  reconnectAll?: boolean;
  /** The facilitator goes offline mid-game for this many steps. */
  facilitatorDropout?: { steps: number };
}

/** One device's turn: sort a card, undo, or change the share choice, as the app would report it. */
function play(d: Device, s: number, random: () => number): void {
  const roll = random();
  if (d.done) {
    d.shared = !d.shared;
    if (d.shared) d.client.send({ type: 'reveal', round: 3, snapshot: { cards: d.cards, ranked: true, revealedAt: s } });
    else d.client.send({ type: 'unreveal', round: 3 });
    return;
  }
  if (roll < 0.15 && d.sorted > 0) {
    d.sorted--;
    d.kept = Math.min(d.kept, d.sorted);
    sendProgress(d);
    return;
  }
  const total = ROUND_SIZES[d.round - 1]!;
  if (d.sorted < total) {
    // A player often sorts several cards between messages. Taking a few at a time lets most
    // players reach the end of a game, so sharing (and un-sharing) happens in most games, not
    // only in the smallest ones (N10 found that almost no game got that far).
    const step = 1 + Math.floor(random() * (d.round === 1 ? 8 : 3));
    const before = d.sorted;
    d.sorted = Math.min(total, d.sorted + step);
    for (let i = before; i < d.sorted; i++) if (random() < 0.5) d.kept++;
    d.kept = Math.min(d.kept, d.sorted);
  } else if (d.round < ROUND_SIZES.length) {
    d.round++;
    d.sorted = 0;
    d.kept = 0;
  } else {
    d.done = true;
    d.kept = d.cards.length;
  }
  sendProgress(d);
}

export async function runSim(options: SimOptions): Promise<SimResult> {
  const sim = (await openSim({ seed: options.seed })) as SimRun;
  const random = sim.scheduler.random;
  const stats = sim.scheduler.stats;
  const devices: Device[] = [];
  const newDevice = (client: Client): Device => {
    // Players may finish the last round with fewer than 3 cards, and still share (David, Dec 31).
    const start = Math.floor(random() * 37);
    const count = 1 + Math.floor(random() * 3);
    return { client, round: 1, sorted: 0, kept: 0, done: false, seq: 0, shared: false, cards: [start, start + 1, start + 2].slice(0, count) };
  };
  for (let i = 0; i < options.players; i++) devices.push(newDevice(await sim.join(`P${i + 1}`, { creator: i === 0 })));
  devices[0]!.client.send({ type: 'startGame' });
  await sim.settle();

  // When each special event happens, chosen up front from the seed so a seed replays exactly.
  const at = (n: number) => Array.from({ length: n }, () => 5 + Math.floor(random() * (options.steps - 20))).sort((a, b) => a - b);
  const joinAt = at(options.lateJoiners ?? 0);
  const restartAt = at(options.restarts ?? 0);
  const dropAt = at(options.dropouts?.count ?? 0);
  const reconnectAllAt = options.reconnectAll ? options.steps - 10 : -1;
  const facilitatorAt = options.facilitatorDropout ? Math.floor(options.steps / 3) : -1;
  /** Devices that are offline, and the step at which each comes back. */
  const offline = new Map<Device, number>();

  sim.scheduler.faults = options.faults;
  for (let s = 0; s < options.steps; s++) {
    for (let n = joinAt.filter((t) => t === s).length; n > 0; n--) {
      // Joining is set up cleanly (the person isn't in the game until they're welcomed); the
      // faults resume straight after.
      sim.scheduler.faults = NO_FAULTS;
      devices.push(newDevice(await sim.join(`Late${devices.length + 1}`)));
      sim.scheduler.faults = options.faults;
      stats.lateJoins++;
    }
    for (let n = restartAt.filter((t) => t === s).length; n > 0; n--) {
      await sim.restartServer();
      stats.restarts++;
      // Every app notices its socket closed and comes back, through the same faulty network.
      for (const d of devices) if (!offline.has(d)) await d.client.reconnect();
    }
    for (let n = dropAt.filter((t) => t === s).length; n > 0; n--) {
      const online = devices.filter((d) => !offline.has(d));
      const d = online[Math.floor(random() * online.length)];
      if (!d) continue;
      d.client.disconnect();
      offline.set(d, s + options.dropouts!.steps);
      stats.dropouts++;
    }
    if (s === facilitatorAt && !offline.has(devices[0]!)) {
      devices[0]!.client.disconnect();
      offline.set(devices[0]!, s + options.facilitatorDropout!.steps);
      stats.facilitatorDropouts++;
    }
    for (const [d, back] of [...offline]) {
      if (s >= back) {
        offline.delete(d);
        await d.client.reconnect();
      }
    }
    if (s === reconnectAllAt) {
      for (const d of devices) {
        offline.delete(d);
        d.client.disconnect();
      }
      for (const d of devices) await d.client.reconnect();
      stats.reconnectAlls++;
    }

    const d = devices[Math.floor(random() * devices.length)]!;
    if (!offline.has(d) && random() < options.faults.reconnect) {
      stats.reconnects++;
      await d.client.reconnect();
    } else {
      // An offline device keeps sorting; what it sends goes nowhere until it reconnects.
      play(d, s, random);
    }
    await sim.step();
  }

  // Traffic stops: anyone still offline comes back, faults off, then every device does what the
  // app does on hearing back.
  for (const d of offline.keys()) await d.client.reconnect();
  sim.scheduler.faults = NO_FAULTS;
  for (let round = 0; round < 4; round++) {
    await sim.settle();
    for (const d of devices) reconcile(d);
  }
  await sim.settle();
  const result = { server: sim.server(), clients: devices.map((d) => d.client), stats: { ...stats } };
  await sim.close();
  return result;
}
