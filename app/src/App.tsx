import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  initialPlayer,
  parseSoloGame,
  playerTransition,
  screenFor,
  soloReduce,
  startSoloGame,
  type Card,
  type PlayerState,
  type Screen,
  type SessionState,
  type SoloAction,
  type SoloGame,
} from '@values-cards/shared';
import { CLASSIC_TEMPLATE } from '@values-cards/decks/templates.js';
import { SessionConnection, createSession } from './session/connection';
import { clearSoloGame, loadCredentials, loadSoloGame, saveCredentials, saveSoloGame } from './session/credentials';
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

const SOLO_CARDS: readonly Card[] = CLASSIC_TEMPLATE.deck.cards;
const CONNECT_TIMEOUT_MS = 10_000;
const CANT_REACH = "We couldn't reach the session. Check your connection and try again.";

export interface SoloProps {
  game: SoloGame;
  cards: readonly Card[];
  act(action: SoloAction): void;
  /** Back to the landing page. The game stays saved on this device. */
  leave(): void;
  /** Clears the saved game and starts a fresh one. */
  startOver(): void;
}

export interface ScreenProps {
  player: PlayerState;
  session: SessionState | null;
  me: string | null;
  error: string | null;
  connecting: boolean;
  /** A solo game saved on this device, if any, so the landing page can offer to continue it. */
  savedSolo: SoloGame | null;
  solo: SoloProps | null;
  actions: {
    chooseCreate(): void;
    enterCode(code: string): void;
    create(name: string): Promise<void>;
    join(code: string, name: string): void;
    leave(): void;
    playSolo(): void;
    newSolo(): void;
  };
}

/** Group screens that slice 2 and 3 build. Solo play has its own versions of the shared ones. */
const SCREENS: Record<Screen, (props: ScreenProps) => React.ReactElement> = {
  landing: Landing,
  join: Naming,
  lobby: Lobby,
  round: NotBuiltYet,
  reflection: NotBuiltYet,
  trim: NotBuiltYet,
  rank: NotBuiltYet,
  result: NotBuiltYet,
  wall: NotBuiltYet,
};

const SOLO_SCREENS: Partial<Record<Screen, (props: ScreenProps) => React.ReactElement>> = {
  round: SoloRound,
  trim: SoloTrim,
  reflection: SoloReflection,
  rank: SoloRank,
  result: SoloResult,
};

function readSavedSolo(): SoloGame | null {
  return parseSoloGame(loadSoloGame(), SOLO_CARDS.length);
}

function newSoloGame(): SoloGame {
  return startSoloGame(SOLO_CARDS.length, CLASSIC_TEMPLATE.rounds, crypto.randomUUID());
}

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

export function App() {
  const [player, dispatch] = useReducer(playerTransition, undefined, initialFromUrl);
  const [session, setSession] = useState<SessionState | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [soloGame, setSoloGame] = useState<SoloGame | null>(readSavedSolo);
  const connection = useRef<SessionConnection | null>(null);
  const connectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
          setError(errCode === 'NETWORK' ? CANT_REACH : message);
        },
      });
      connection.current = conn;
      conn.open(opening);
    },
    [stopWaiting],
  );

  // Keep the address bar in step with the state, never the other way round.
  useEffect(() => {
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

  const leave = useCallback(() => {
    connection.current?.close();
    stopWaiting();
    setSession(null);
    setMe(null);
    setError(null);
    dispatch({ type: 'left' });
  }, [stopWaiting]);

  const solo = useMemo<SoloProps | null>(
    () =>
      player.kind === 'solo' && soloGame
        ? {
            game: soloGame,
            cards: SOLO_CARDS,
            act,
            leave,
            startOver: () => {
              clearSoloGame();
              beginSolo(newSoloGame());
            },
          }
        : null,
    [player.kind, soloGame, act, leave, beginSolo],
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
  };

  const screen = screenFor(player);
  const ScreenComponent = (player.kind === 'solo' && solo ? SOLO_SCREENS[screen] : undefined) ?? SCREENS[screen];
  return (
    <MotionProvider>
      <ScreenComponent player={player} session={session} me={me} error={error} connecting={connecting} savedSolo={soloGame} solo={solo} actions={actions} />
    </MotionProvider>
  );
}
