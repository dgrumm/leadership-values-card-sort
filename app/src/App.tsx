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
  type SessionState,
  type SoloAction,
  type SoloGame,
  type SortStep,
} from '@values-cards/shared';
import { CLASSIC_TEMPLATE } from '@values-cards/decks/templates.js';
import { SessionConnection, createSession, type LinkStatus } from './session/connection';
import { clearSoloGame, loadCredentials, loadGroupGame, loadSoloGame, saveCredentials, saveGroupGame, saveSoloGame, type SavedGroupGame } from './session/credentials';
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

const SOLO_CARDS: readonly Card[] = CLASSIC_TEMPLATE.deck.cards;
const CONNECT_TIMEOUT_MS = 10_000;
const CANT_REACH = "We couldn't reach the session. Check your connection and try again.";
/** Don't send the same progress twice within this long while waiting to hear it back. */
const RESEND_AFTER_MS = 3_000;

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
  shareResult(): void;
  keepPrivate(): void;
  stopSharing(): void;
}

export interface ScreenProps {
  player: PlayerState;
  session: SessionState | null;
  me: string | null;
  error: string | null;
  connecting: boolean;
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
  };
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

function initialFromUrl(): PlayerState {
  const match = location.pathname.match(/^\/join\/([A-Z0-9]{6})$/i);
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

function readGroup(code: string, session: SessionState): GroupRecord | null {
  const saved = loadGroupGame(code);
  if (!saved) return null;
  const game = parseSoloGame(saved.game, session.config.deck.cards.length);
  return game ? { code, game, seq: saved.seq, share: saved.share } : null;
}

export function App() {
  const [player, dispatch] = useReducer(playerTransition, undefined, initialFromUrl);
  const [session, setSession] = useState<SessionState | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [link, setLink] = useState<LinkStatus>('online');
  const [soloGame, setSoloGame] = useState<SoloGame | null>(readSavedSolo);
  const [group, setGroup] = useState<GroupRecord | null>(null);
  const connection = useRef<SessionConnection | null>(null);
  const connectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The latest group sort and the last report sent, read synchronously so fast taps never act on a stale copy.
  const groupRef = useRef<GroupRecord | null>(null);
  const lastSent = useRef<{ key: string; at: number } | null>(null);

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
      // I2 and I4: never leave someone looking at a button that silently did nothing.
      connectTimer.current = setTimeout(() => {
        setConnecting(false);
        setError(CANT_REACH);
      }, CONNECT_TIMEOUT_MS);
      let first = true;
      const conn = new SessionConnection(code, {
        onWelcome: setMe,
        onSession: (s) => {
          stopWaiting();
          setSession(s);
          dispatch(first ? { type: 'joined', code, phase: s.phase } : { type: 'phaseChanged', phase: s.phase });
          first = false;
        },
        onError: (errCode, message) => {
          stopWaiting();
          if (errCode === 'NOT_FOUND' || errCode === 'EXPIRED') dispatch({ type: 'sessionMissing' });
          // Once in a session, a refused intent is not news for the player: the screen already shows the truth.
          if (!first && errCode !== 'NETWORK') return;
          setError(errCode === 'NETWORK' ? CANT_REACH : message);
        },
        onStatus: setLink,
      });
      connection.current = conn;
      conn.open(opening);
    },
    [stopWaiting],
  );

  // A reload inside a session (R2, R3): rejoin with this device's token.
  useEffect(() => {
    const match = location.pathname.match(SESSION_PATH);
    if (!match) return;
    const code = match[1]!.toUpperCase();
    const { participantId, participantToken } = loadCredentials(code);
    if (!participantId || !participantToken) {
      history.replaceState(null, '', '/');
      return;
    }
    setMe(participantId);
    connect(code, { type: 'rejoin', intentId: crypto.randomUUID(), token: participantToken });
  }, [connect]);

  // Keep the address bar in step with the state, never the other way round.
  useEffect(() => {
    if (player.kind === 'landing' && connecting && SESSION_PATH.test(location.pathname)) return;
    const path =
      player.kind === 'inSession' ? `/s/${player.code}` : player.kind === 'naming' && player.code ? `/join/${player.code}` : player.kind === 'solo' ? '/solo' : '/';
    if (location.pathname !== path) history.replaceState(null, '', path);
  }, [player, connecting]);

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

  const sessionRef = useRef<SessionState | null>(null);
  sessionRef.current = session;

  const storeGroup = useCallback((record: GroupRecord) => {
    groupRef.current = record;
    setGroup(record);
    saveGroupGame(record.code, { game: record.game, seq: record.seq, share: record.share });
  }, []);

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
      const report = progressOf(record.game);
      if (!progressMatches(s.participants[me]?.progress, report)) {
        const key = JSON.stringify(report);
        const recent = lastSent.current && lastSent.current.key === key && Date.now() - lastSent.current.at < RESEND_AFTER_MS;
        if (force || !recent) {
          const next = { ...record, seq: record.seq + 1 };
          storeGroup(next);
          lastSent.current = { key, at: Date.now() };
          conn.sendIntent({ type: 'reportProgress', ...report, seq: next.seq });
        }
      }
      const last = s.config.rounds.length;
      const revealed = !!s.reveals[me]?.[last];
      if (record.share === 'shared' && !revealed && record.game.step === 'done') {
        conn.sendIntent({ type: 'reveal', round: last, snapshot: { cards: record.game.ranking, ranked: s.config.rounds[last - 1]!.rank, revealedAt: Date.now() } });
      } else if (record.share !== 'shared' && revealed) {
        conn.sendIntent({ type: 'unreveal', round: last });
      }
    },
    [me, storeGroup],
  );

  // Starting or resuming this player's own sort once the facilitator starts the game, and
  // checking the server still shows it after every update.
  useEffect(() => {
    if (!session || player.kind !== 'inSession' || session.phase === 'lobby') return;
    let record = groupRef.current?.code === session.code ? groupRef.current : readGroup(session.code, session);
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

  const groupAct = useCallback(
    (action: SoloAction) => {
      const record = groupRef.current;
      if (!record) return;
      const game = soloReduce(record.game, action);
      if (game === record.game) return;
      storeGroup({ ...record, game });
      if (game.step !== record.game.step) dispatch({ type: 'stepChanged', step: groupStep(game, record.share) });
      reconcile(true);
    },
    [storeGroup, reconcile],
  );

  const setShare = useCallback(
    (share: SavedGroupGame['share']) => {
      const record = groupRef.current;
      if (!record) return;
      storeGroup({ ...record, share });
      dispatch({ type: 'stepChanged', step: groupStep(record.game, share) });
      reconcile(true);
    },
    [storeGroup, reconcile],
  );

  const leave = useCallback(() => {
    connection.current?.close();
    connection.current = null;
    stopWaiting();
    setSession(null);
    setMe(null);
    setError(null);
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
            shareResult: () => setShare('shared'),
            keepPrivate: () => setShare('private'),
            stopSharing: () => setShare('unshared'),
          }
        : null,
    [inGroup, me, session, link, group, setShare],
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
  };

  const screen = screenFor(player);
  const inviteLink = session ? `${location.origin}/join/${session.code}` : null;
  const props: ScreenProps = { player, session, me, error, connecting, inviteLink, savedSolo: soloGame, solo, group: groupProps, actions };
  if (player.kind === 'inSession') {
    const GroupScreen = (groupProps ? GROUP_SCREENS[screen] : undefined) ?? SCREENS[screen];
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
