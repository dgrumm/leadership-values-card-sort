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
  readonly stats: SimStats = { delayed: 0, dropped: 0, duplicated: 0, reordered: 0, reconnects: 0 };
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
    let ws = fresh ? undefined : IDLE.get(this.code)?.pop();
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
    this.ws?.send(JSON.stringify(message));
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

  view(): SessionState | null {
    return this.sync.session;
  }

  receivedRaw(): string[] {
    return [...this.raw];
  }

  /** Delivers what is due in both directions. */
  pump(): void {
    for (const raw of this.scheduler.due(this.outbound)) this.ws?.send(raw);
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
    if (!result.dropped && JSON.parse(raw).type === 'state') this.awaitingRejoin = false;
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

export async function runSim(options: { seed: number; players: number; steps: number; faults: Faults }): Promise<SimResult> {
  const sim = (await openSim({ seed: options.seed })) as SimRun;
  const random = sim.scheduler.random;
  const devices: Device[] = [];
  for (let i = 0; i < options.players; i++) {
    const client = await sim.join(`P${i + 1}`, { creator: i === 0 });
    const start = Math.floor(random() * 37);
    devices.push({ client, round: 1, sorted: 0, kept: 0, done: false, seq: 0, shared: false, cards: [start, start + 1, start + 2] });
  }
  devices[0]!.client.send({ type: 'startGame' });
  await sim.settle();

  sim.scheduler.faults = options.faults;
  for (let s = 0; s < options.steps; s++) {
    const d = devices[Math.floor(random() * devices.length)]!;
    const roll = random();
    if (roll < options.faults.reconnect) {
      sim.scheduler.stats.reconnects++;
      await d.client.reconnect();
    } else if (d.done) {
      d.shared = !d.shared;
      if (d.shared) d.client.send({ type: 'reveal', round: 3, snapshot: { cards: d.cards, ranked: true, revealedAt: s } });
      else d.client.send({ type: 'unreveal', round: 3 });
    } else if (roll < 0.15 && d.sorted > 0) {
      // Undo: one card back.
      d.sorted--;
      d.kept = Math.min(d.kept, d.sorted);
      sendProgress(d);
    } else {
      const total = ROUND_SIZES[d.round - 1]!;
      if (d.sorted < total) {
        d.sorted++;
        if (random() < 0.5) d.kept++;
      } else if (d.round < ROUND_SIZES.length) {
        d.round++;
        d.sorted = 0;
        d.kept = 0;
      } else {
        d.done = true;
        d.kept = 3;
      }
      sendProgress(d);
    }
    // Speed the game along: every player sorts several cards a step.
    if (!d.done && d.round === 1 && d.sorted < 40 && random() < 0.6) {
      d.sorted = Math.min(40, d.sorted + 6);
      d.kept = Math.min(d.kept + 2, d.sorted);
      sendProgress(d);
    }
    await sim.step();
  }

  // Traffic stops: faults off, then every device does what the app does on hearing back.
  sim.scheduler.faults = NO_FAULTS;
  for (let round = 0; round < 4; round++) {
    await sim.settle();
    for (const d of devices) reconcile(d);
  }
  await sim.settle();
  const result = { server: sim.server(), clients: devices.map((d) => d.client), stats: { ...sim.scheduler.stats } };
  await sim.close();
  return result;
}
