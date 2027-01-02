import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  initialPlayer,
  parseSoloGame,
  playerTransition,
  progressMatches,
  progressOf,
  screenFor,
  soloReduce,
  startSoloGame,
  type Card,
  type PlayerState,
  type Screen,
  type DeviceState,
  type SoloAction,
  type SoloGame,
  type SortStep,
} from '@values-cards/shared';
import { CLASSIC_TEMPLATE } from '@values-cards/decks/templates.js';
import { SessionConnection, createSession, type LinkStatus } from './session/connection';
import { clearSoloGame, forgetLastSession, loadCredentials, hasGroupGame, loadGroupGame, loadLastSession, loadSoloGame, saveCredentials, saveGroupGame, saveSoloGame, watchGroupGame, type SavedGroupGame } from './session/credentials';
import { MotionProvider } from './theme/motion';
import { Landing } from './screens/Landing';
import { Naming } from './screens/Naming';
import { Lobby } from './screens/Lobby';
import { NotBuiltYet } from './screens/NotBuiltYet';
import { SoloRound } from './screens/solo/SoloRound';
import { SoloTrim } from './screens/solo/SoloTrim';
import { SoloReflection } from './screens/solo/SoloReflection';
import { SoloRank } from './screens/solo/SoloRank';
import { SoloResult } from './screens/solo/SoloResult';
import { GroupFrame } from './screens/group/GroupFrame';
import { GroupResult } from './screens/group/GroupResult';
import { GroupWall } from './screens/group/GroupWall';
import { GroupLoading } from './screens/group/GroupLoading';

const SOLO_CARDS: readonly Card[] = CLASSIC_TEMPLATE.deck.cards;
const CONNECT_TIMEOUT_MS = 10_000;
const CANT_REACH = "We couldn't reach the session. Check your connection and try again.";
/** Don't send the same progress twice within this long while waiting to hear it back. */
const RESEND_AFTER_MS = 3_000;
/** Server refusals of a share, which the player must hear about. */
const SHARE_REFUSALS = new Set(['KEEP_COUNT_MISMATCH', 'FINAL_ROUND_ONLY', 'UNKNOWN_CARD', 'RANK_MISMATCH']);
const SHARE_REFUSED = "We couldn't share your cards, so they're still private. Try Share mine again; if it fails again, tell the host.";
/** Refusals that change nothing on screen: the server already did what was asked (N1). */
const ALREADY_DONE = new Set(['STARTED', 'ALREADY_REVEALED']);
/** This device's pass to the session no longer works (a replaced secret, a lost roster entry): N2. */
const PASS_REFUSED = new Set(['AUTH', 'UNKNOWN_PARTICIPANT']);
const LOST_PLACE = "We lost your place in this session, so nothing you do reaches the group right now. Join it again to carry on; your sort is kept on this device.";
const ENDED_MIDWAY = 'This session has ended, so nothing more goes to the group.';
const NOT_SENT = "Something you did didn't reach the group. Keep going; if it happens again, reload the page.";

/** A first join's refusal, in plain words: never a raw code or a schema message (N1, N7, N8). */
function joinRefusal(code: string): string {
  switch (code) {
    case 'FULL':
      return 'This session is full. Ask the host whether there is room for one more.';
    case 'CONCLUDED':
      return 'This session has ended, so it can no longer be joined.';
    case 'STARTED':
    case 'LOCKED':
      return 'This session has already started.';
    default:
      return "We couldn't join that session. Check the code and try again.";
  }
}

export interface SoloProps {
  game: SoloGame;
  cards: readonly Card[];
  act(action: SoloAction): void;
  /** Back to the landing page. The game stays saved on this device. */
  leave(): void;
  /** Clears the saved game and starts a fresh one. */
  startOver(): void;
}

/** A group game: the same sort as solo play, plus the group around it (slice 2). */
export interface GroupProps {
  isFacilitator: boolean;
  link: LinkStatus;
  share: SavedGroupGame['share'];
  /** Why the server refused this player's last share, in plain words, if it did (I4). */
  shareError: string | null;
  shareResult(): void;
  keepPrivate(): void;
  stopSharing(): void;
}

/** Something the player must hear about during a session, beyond a refused share (N1, N2). */
export interface SessionProblem {
  message: string;
  /** This device's pass stopped working: offer to join again, keeping the sort. */
  rejoin: boolean;
}

export interface ScreenProps {
  player: PlayerState;
  session: DeviceState | null;
  me: string | null;
  error: string | null;
  connecting: boolean;
  /** Whether the live link to the session is up, for every screen in a session (I4, I5). */
  link: LinkStatus;
  /** The address that joins this session, for the lobby to show. */
  inviteLink: string | null;
  /** A solo game saved on this device, if any, so the landing page can offer to continue it. */
  savedSolo: SoloGame | null;
  /** The sort in play: a solo game, or this player's own sort in a group game. */
  solo: SoloProps | null;
  group: GroupProps | null;
  actions: {
    chooseCreate(): void;
    enterCode(code: string): void;
    create(name: string): Promise<void>;
    join(code: string, name: string): void;
    leave(): void;
    playSolo(): void;
    newSolo(): void;
    startGame(): void;
    /** Back into a group session this device already joined. */
    resume(code: string): void;
  };
  /** A group session this device joined in the last day, for the landing page to offer. */
  lastSession: string | null;
  /** A refusal in a session the player must hear about, if any. */
  problem: SessionProblem | null;
  problemActions: { joinAgain(): void; dismiss(): void };
  /** The server now runs a newer release than this page (N12). */
  newRelease: boolean;
  /** This device's saved sort couldn't be read, so it's kept as it is until the player chooses (N11). */
  unreadableSave: boolean;
  releaseActions: { reload(): void; startNewSort(): void };
}

const SCREENS: Record<Screen, (props: ScreenProps) => React.ReactElement> = {
  landing: Landing,
  join: Naming,
  lobby: Lobby,
  round: NotBuiltYet,
  reflection: NotBuiltYet,
  trim: NotBuiltYet,
  rank: NotBuiltYet,
  result: NotBuiltYet,
  wall: GroupWall,
};

const SOLO_SCREENS: Partial<Record<Screen, (props: ScreenProps) => React.ReactElement>> = {
  round: SoloRound,
  trim: SoloTrim,
  reflection: SoloReflection,
  rank: SoloRank,
  result: SoloResult,
};

/** A group player's sort uses the solo screens; the result offers the share choice. */
const GROUP_SCREENS: Partial<Record<Screen, (props: ScreenProps) => React.ReactElement>> = {
  ...SOLO_SCREENS,
  result: GroupResult,
  wall: GroupWall,
};

function readSavedSolo(): SoloGame | null {
  return parseSoloGame(loadSoloGame(), SOLO_CARDS.length);
}

function newSoloGame(): SoloGame {
  return startSoloGame(SOLO_CARDS.length, CLASSIC_TEMPLATE.rounds, crypto.randomUUID());
}

const SESSION_PATH = /^\/s\/([A-Z0-9]{6})$/i;
const JOIN_PATH = /^\/join\/([A-Z0-9]{6})$/i;

/** A session this device can rejoin from the address it was opened at: /s/CODE, or an invite link it already used. */
function resumableFromUrl(): string | null {
  const match = location.pathname.match(SESSION_PATH) ?? location.pathname.match(JOIN_PATH);
  if (!match) return null;
  const code = match[1]!.toUpperCase();
  return loadCredentials(code).participantToken ? code : null;
}

function initialFromUrl(): PlayerState {
  if (resumableFromUrl()) return initialPlayer;
  const match = location.pathname.match(JOIN_PATH);
  if (match) return playerTransition(initialPlayer, { type: 'codeEntered', code: match[1]!.toUpperCase() });
  if (location.pathname === '/solo') {
    // A reload mid-game (S5): rebuild the player state from the saved sort.
    const saved = readSavedSolo();
    if (saved) return playerTransition(initialPlayer, { type: 'soloStep', step: saved.step });
  }
  return initialPlayer;
}

/** Where a group player is: their sort's own step, or the wall once they've made the share choice. */
function groupStep(game: SoloGame, share: SavedGroupGame['share']): SortStep {
  return game.step === 'done' && share !== null ? 'onWall' : game.step;
}

interface GroupRecord {
  code: string;
  game: SoloGame;
  seq: number;
  share: SavedGroupGame['share'];
}

/** This device's saved sort for the session: none, one that can't be read, or the record (N11). */
function readGroup(code: string, session: DeviceState): GroupRecord | null | 'unreadable' {
  const saved = loadGroupGame(code);
  if (saved === null) return hasGroupGame(code) ? 'unreadable' : null;
  const game = parseSoloGame(saved?.game, session.config.deck.cards.length);
  return game ? { code, game, seq: typeof saved.seq === 'number' ? saved.seq : 0, share: saved.share ?? null } : 'unreadable';
}

export function App() {
  const [player, dispatch] = useReducer(playerTransition, undefined, initialFromUrl);
  const [session, setSession] = useState<DeviceState | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [link, setLink] = useState<LinkStatus>('online');
  const [soloGame, setSoloGame] = useState<SoloGame | null>(readSavedSolo);
  const [group, setGroup] = useState<GroupRecord | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [problem, setProblem] = useState<SessionProblem | null>(null);
  const [newRelease, setNewRelease] = useState(false);
  const [unreadableSave, setUnreadableSave] = useState(false);
  // Set below; the connection's error handler reaches it through this ref.
  const onShareRefused = useRef<(message: string, onlyIfWaiting?: boolean) => boolean>(() => false);
  const connection = useRef<SessionConnection | null>(null);
  const connectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The latest group sort and the last report sent, read synchronously so fast taps never act on a stale copy.
  const groupRef = useRef<GroupRecord | null>(null);
  const lastSent = useRef<{ key: string; at: number } | null>(null);
  const lastShareSent = useRef<{ key: string; at: number } | null>(null);
  // The session this page is rejoining after a reload, until it's back in (keeps the address as it is meanwhile).
  const resuming = useRef<string | null>(resumableFromUrl());

  const stopWaiting = useCallback(() => {
    if (connectTimer.current) clearTimeout(connectTimer.current);
    connectTimer.current = null;
    setConnecting(false);
  }, []);

  const connect = useCallback(
    (code: string, opening: Record<string, unknown>) => {
      connection.current?.close();
      setError(null);
      setConnecting(true);
      if (connectTimer.current) clearTimeout(connectTimer.current);
      let first = true;
      const conn = new SessionConnection(code, {
        onWelcome: setMe,
        onSession: (s) => {
          stopWaiting();
          resuming.current = null;
          setSession(s);
          dispatch(first ? { type: 'joined', code, phase: s.phase } : { type: 'phaseChanged', phase: s.phase });
          first = false;
        },
        onError: (errCode) => {
          stopWaiting();
          resuming.current = null;
          // The session is gone, or this device's pass to it no longer works: stop trying, and
          // stop offering the way back to it.
          if (errCode === 'NOT_FOUND' || errCode === 'EXPIRED' || (errCode === 'AUTH' && first)) {
            conn.close();
            if (connection.current === conn) connection.current = null;
            if (loadLastSession() === code) forgetLastSession();
            setSession(null);
            dispatch(errCode === 'EXPIRED' ? { type: 'joined', code, phase: 'expired' } : { type: 'sessionMissing' });
            if (errCode !== 'AUTH') return;
            setError("We couldn't get you back into that session. Join it again with its code.");
            return;
          }
          if (first) {
            const words = errCode === 'NETWORK' ? CANT_REACH : joinRefusal(errCode);
            // Joining again from inside a session: say so there, where the player is looking.
            if (sessionRef.current) setProblem({ message: words, rejoin: errCode !== 'FULL' && errCode !== 'CONCLUDED' });
            else setError(words);
            return;
          }
          if (errCode === 'NETWORK' || ALREADY_DONE.has(errCode)) return;
          // A refused share is news: the player is waiting to see their cards on the wall (I4).
          if (SHARE_REFUSALS.has(errCode)) {
            onShareRefused.current(SHARE_REFUSED);
            return;
          }
          if (PASS_REFUSED.has(errCode)) {
            // Nothing this connection sends will be taken, so stop it rather than look connected.
            conn.close();
            if (connection.current === conn) connection.current = null;
            setProblem({ message: LOST_PLACE, rejoin: true });
            return;
          }
          if (errCode === 'CONCLUDED') {
            // A share waiting to land when the session ends stays private, and says why.
            if (!onShareRefused.current(ENDED_MIDWAY, true)) setProblem({ message: ENDED_MIDWAY, rejoin: false });
            return;
          }
          setProblem({ message: NOT_SENT, rejoin: false });
        },
        onStatus: setLink,
        onNewRelease: () => setNewRelease(true),
      });
      connection.current = conn;
      // I2 and I4: never leave someone looking at a button that silently did nothing.
      connectTimer.current = setTimeout(() => {
        // Give up on this try for good: a socket that opens later must not pull the player back in.
        if (connection.current === conn && !conn.hasSession()) {
          conn.close();
          connection.current = null;
          resuming.current = null;
          setConnecting(false);
          if (sessionRef.current) setProblem({ message: CANT_REACH, rejoin: true });
          else setError(CANT_REACH);
        }
      }, CONNECT_TIMEOUT_MS);
      conn.open(opening);
    },
    [stopWaiting],
  );

  /** Back into a session this device already joined, as the same person (R2, R3). */
  const resume = useCallback(
    (code: string) => {
      const { participantId, participantToken } = loadCredentials(code);
      if (!participantId || !participantToken) return false;
      resuming.current = code;
      setMe(participantId);
      connect(code, { type: 'rejoin', intentId: crypto.randomUUID(), token: participantToken });
      return true;
    },
    [connect],
  );

  // A reload inside a session, or an invite link this device already used: rejoin with its token.
  useEffect(() => {
    if (resuming.current) resume(resuming.current);
  }, [resume]);

  // Keep the address bar in step with the state, never the other way round.
  useEffect(() => {
    if (player.kind === 'landing' && resuming.current) return;
    const path =
      player.kind === 'inSession' ? `/s/${player.code}` : player.kind === 'naming' && player.code ? `/join/${player.code}` : player.kind === 'solo' ? '/solo' : '/';
    if (location.pathname !== path) history.replaceState(null, '', path);
  }, [player]);

  useEffect(
    () => () => {
      connection.current?.close();
      if (connectTimer.current) clearTimeout(connectTimer.current);
    },
    [],
  );

  // ---- Solo play --------------------------------------------------------------------------

  // The latest game, read synchronously so fast taps and key presses never act on a stale copy.
  const soloRef = useRef<SoloGame | null>(soloGame);

  const beginSolo = useCallback((game: SoloGame) => {
    saveSoloGame(game);
    soloRef.current = game;
    setSoloGame(game);
    dispatch({ type: 'soloStep', step: game.step });
  }, []);

  // One step for every solo action: the game and the player state move together, so the
  // screen (which comes from the player state) always matches the game.
  const act = useCallback((action: SoloAction) => {
    const game = soloRef.current;
    if (!game) return;
    const next = soloReduce(game, action);
    if (next === game) return;
    soloRef.current = next;
    saveSoloGame(next);
    setSoloGame(next);
    if (next.step !== game.step) dispatch({ type: 'soloStep', step: next.step });
  }, []);

  // ---- Group play -------------------------------------------------------------------------

  const sessionRef = useRef<DeviceState | null>(null);
  sessionRef.current = session;

  const storeGroup = useCallback((record: GroupRecord) => {
    groupRef.current = record;
    setGroup(record);
    saveGroupGame(record.code, { game: record.game, seq: record.seq, share: record.share });
  }, []);

  /**
   * The same person may have this session open in two tabs (opening the link again does that).
   * Both save to the same place; a save the other tab made later is the latest thing the player
   * did, so this tab takes it, and its screen catches up (N3).
   */
  const adoptOtherTab = useCallback(
    (code: string): boolean => {
      const record = groupRef.current;
      const s = sessionRef.current;
      if (!record || record.code !== code || !s) return false;
      const saved = loadGroupGame(code);
      if (!saved || saved.seq <= record.seq) return false;
      const game = parseSoloGame(saved.game, s.config.deck.cards.length);
      if (!game) return false;
      const next = { code, game, seq: saved.seq, share: saved.share };
      groupRef.current = next;
      setGroup(next);
      dispatch({ type: 'stepChanged', step: groupStep(game, saved.share) });
      return true;
    },
    [],
  );

  const groupCode = group?.code ?? null;
  useEffect(() => (groupCode ? watchGroupGame(groupCode, () => void adoptOtherTab(groupCode)) : undefined), [groupCode, adoptOtherTab]);

  /**
   * Makes the server show what this device knows: its progress counts and its share choice.
   * Runs after every change and every update heard, so anything lost while offline goes again.
   */
  const reconcile = useCallback(
    (force = false) => {
      const s = sessionRef.current;
      const record = groupRef.current;
      const conn = connection.current;
      if (!record || !s || !me || !conn || s.code !== record.code || s.phase !== 'active') return;
      // Another tab of this browser moved on since this one last looked: take its sort rather
      // than send an older one (N3).
      if (adoptOtherTab(record.code)) return;
      const report = progressOf(record.game);
      const server = s.participants[me]?.progress;
      const serverSeq = server?.seq ?? 0;
      // The server has a later action of this player than this tab knows: another tab (or a
      // save this tab can't see yet) is ahead. Its save reaches this tab; until then this tab
      // sends nothing, so it never sets the count or the share back (N3).
      if (serverSeq > record.seq) return;
      if (!progressMatches(server, report) || serverSeq < record.seq) {
        const key = JSON.stringify([report, record.seq]);
        const recent = lastSent.current && lastSent.current.key === key && Date.now() - lastSent.current.at < RESEND_AFTER_MS;
        if (force || !recent) {
          // The counts differ at the same number: a report the server took once, then this game was
          // restored from an older save. Number it past the server's so it isn't ignored.
          let seq = record.seq;
          if (seq <= serverSeq) {
            seq = serverSeq + 1;
            storeGroup({ ...record, seq });
          }
          lastSent.current = { key, at: Date.now() };
          conn.sendIntent({ type: 'reportProgress', ...report, seq });
        }
      }
      const last = s.config.rounds.length;
      const revealed = !!s.reveals[me]?.[last];
      const want = record.share === 'shared' && record.game.step === 'done';
      if (want !== revealed) {
        const key = want ? 'reveal' : 'unreveal';
        const recent = lastShareSent.current && lastShareSent.current.key === key && Date.now() - lastShareSent.current.at < RESEND_AFTER_MS;
        if (force || !recent) {
          lastShareSent.current = { key, at: Date.now() };
          if (want) conn.sendIntent({ type: 'reveal', round: last, snapshot: { cards: record.game.ranking, ranked: s.config.rounds[last - 1]!.rank, revealedAt: Date.now() } });
          else conn.sendIntent({ type: 'unreveal', round: last });
        }
      }
    },
    [me, storeGroup, adoptOtherTab],
  );

  // Starting or resuming this player's own sort once the facilitator starts the game, and
  // checking the server still shows it after every update.
  useEffect(() => {
    if (!session || player.kind !== 'inSession' || session.phase === 'lobby') return;
    let record = groupRef.current?.code === session.code ? groupRef.current : readGroup(session.code, session);
    // A save that can't be read is never written over without a word: the player chooses (N11).
    if (record === 'unreadable') {
      setUnreadableSave(true);
      return;
    }
    if (!record && session.phase === 'active') {
      record = { code: session.code, game: startSoloGame(session.config.deck.cards.length, session.config.rounds, crypto.randomUUID()), seq: 0, share: null };
    }
    if (!record) return;
    if (record !== groupRef.current) storeGroup(record);
    const step = groupStep(record.game, record.share);
    if (player.phase === 'active' && player.step !== step) dispatch({ type: 'stepChanged', step });
    reconcile();
  }, [session, player, storeGroup, reconcile]);

  // Back online: send what changed while away straight away.
  useEffect(() => {
    if (link === 'online') reconcile(true);
  }, [link, reconcile]);

  /** The number for this player's next action: past this tab's last and the server's last. */
  const nextSeq = useCallback(
    (record: GroupRecord) => {
      const s = sessionRef.current;
      const serverSeq = (me && s?.participants[me]?.progress.seq) || 0;
      return Math.max(record.seq, serverSeq) + 1;
    },
    [me],
  );

  const groupAct = useCallback(
    (action: SoloAction) => {
      const record = groupRef.current;
      if (!record) return;
      const game = soloReduce(record.game, action);
      if (game === record.game) return;
      // Every action of the player's is numbered past anything the server has, so the latest one
      // wins wherever it was made (N3).
      storeGroup({ ...record, game, seq: nextSeq(record) });
      if (game.step !== record.game.step) dispatch({ type: 'stepChanged', step: groupStep(game, record.share) });
      reconcile(true);
    },
    [storeGroup, reconcile, nextSeq],
  );

  // Back to private, and say why, so the screen never waits on a share that won't land.
  onShareRefused.current = (message: string, onlyIfWaiting = false) => {
    const record = groupRef.current;
    const s = sessionRef.current;
    const waiting = !!record && record.share === 'shared' && !!me && !!s && !s.reveals[me]?.[s.config.rounds.length];
    if (onlyIfWaiting && !waiting) return false;
    if (record && record.share === 'shared') storeGroup({ ...record, share: 'private' });
    setShareError(message);
    return true;
  };

  const setShare = useCallback(
    (share: SavedGroupGame['share']) => {
      const record = groupRef.current;
      if (!record) return;
      setShareError(null);
      storeGroup({ ...record, share, seq: nextSeq(record) });
      dispatch({ type: 'stepChanged', step: groupStep(record.game, share) });
      reconcile(true);
    },
    [storeGroup, reconcile, nextSeq],
  );

  const leave = useCallback(() => {
    connection.current?.close();
    connection.current = null;
    stopWaiting();
    setSession(null);
    setMe(null);
    setError(null);
    setProblem(null);
    setLink('online');
    groupRef.current = null;
    setGroup(null);
    dispatch({ type: 'left' });
  }, [stopWaiting]);

  const inGroup = player.kind === 'inSession' && group !== null && session !== null && group.code === session.code;

  const solo = useMemo<SoloProps | null>(() => {
    if (player.kind === 'solo' && soloGame) {
      return {
        game: soloGame,
        cards: SOLO_CARDS,
        act,
        leave,
        startOver: () => {
          clearSoloGame();
          beginSolo(newSoloGame());
        },
      };
    }
    if (inGroup) return { game: group!.game, cards: session!.config.deck.cards, act: groupAct, leave, startOver: () => undefined };
    return null;
  }, [player.kind, soloGame, act, leave, beginSolo, inGroup, group, session, groupAct]);

  const groupProps = useMemo<GroupProps | null>(
    () =>
      inGroup
        ? {
            isFacilitator: me !== null && session!.participants[me]?.role === 'facilitator',
            link,
            share: group!.share,
            shareError,
            shareResult: () => setShare('shared'),
            keepPrivate: () => setShare('private'),
            stopSharing: () => setShare('unshared'),
          }
        : null,
    [inGroup, me, session, link, group, setShare, shareError],
  );

  const actions: ScreenProps['actions'] = {
    chooseCreate: () => dispatch({ type: 'createChosen' }),
    enterCode: (code) => dispatch({ type: 'codeEntered', code: code.trim().toUpperCase() }),
    async create(name) {
      setError(null);
      setConnecting(true);
      try {
        const { code, creatorToken } = await createSession();
        saveCredentials(code, { creatorToken });
        connect(code, { type: 'join', intentId: crypto.randomUUID(), name, creatorToken });
      } catch {
        setConnecting(false);
        setError("We couldn't start a session just now. Check your connection and try again.");
      }
    },
    join(code, name) {
      if (resume(code)) return;
      const { creatorToken } = loadCredentials(code);
      connect(code, { type: 'join', intentId: crypto.randomUUID(), name, ...(creatorToken ? { creatorToken } : {}) });
    },
    leave,
    playSolo: () => beginSolo(readSavedSolo() ?? newSoloGame()),
    newSolo: () => {
      clearSoloGame();
      beginSolo(newSoloGame());
    },
    startGame: () => connection.current?.sendIntent({ type: 'startGame' }),
    resume: (code) => {
      resume(code);
    },
  };

  const problemActions: ScreenProps['problemActions'] = {
    // Join the same session again as a new entry; the sort saved on this device comes back (N2).
    joinAgain: () => {
      const s = sessionRef.current;
      setProblem(null);
      if (!s) return;
      const name = (me && s.participants[me]?.name) || 'Player';
      const { creatorToken } = loadCredentials(s.code);
      saveCredentials(s.code, { participantId: undefined, participantToken: undefined });
      setMe(null);
      // The host's pass comes along: if it still holds, they come back as the host.
      connect(s.code, { type: 'join', intentId: crypto.randomUUID(), name, ...(creatorToken ? { creatorToken } : {}) });
    },
    dismiss: () => setProblem(null),
  };

  const releaseActions: ScreenProps['releaseActions'] = {
    reload: () => location.reload(),
    startNewSort: () => {
      const s = sessionRef.current;
      setUnreadableSave(false);
      if (!s || s.phase !== 'active') return;
      const serverSeq = (me && s.participants[me]?.progress.seq) || 0;
      storeGroup({ code: s.code, game: startSoloGame(s.config.deck.cards.length, s.config.rounds, crypto.randomUUID()), seq: serverSeq + 1, share: null });
      dispatch({ type: 'stepChanged', step: 'sorting' });
      reconcile(true);
    },
  };

  const screen = screenFor(player);
  const inviteLink = session ? `${location.origin}/join/${session.code}` : null;
  const lastSession = player.kind === 'landing' ? loadLastSession() : null;
  const props: ScreenProps = { player, session, me, error, connecting, link, inviteLink, savedSolo: soloGame, solo, group: groupProps, actions, lastSession, problem, problemActions, newRelease, unreadableSave, releaseActions };
  if (player.kind === 'inSession') {
    // Until this player's sort is ready (a moment after Start or a reload), say so rather than flash an empty screen.
    const GroupScreen = groupProps ? (GROUP_SCREENS[screen] ?? SCREENS[screen]) : screen === 'lobby' || screen === 'wall' ? SCREENS[screen] : GroupLoading;
    return (
      <MotionProvider>
        <GroupFrame {...props}>
          <GroupScreen {...props} />
        </GroupFrame>
      </MotionProvider>
    );
  }
  const ScreenComponent = (player.kind === 'solo' && solo ? SOLO_SCREENS[screen] : undefined) ?? SCREENS[screen];
  return (
    <MotionProvider>
      <ScreenComponent {...props} />
    </MotionProvider>
  );
}
