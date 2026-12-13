import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { initialPlayer, playerTransition, screenFor, type PlayerState, type Screen, type SessionState } from '@values-cards/shared';
import { SessionConnection, createSession } from './session/connection';
import { loadCredentials, saveCredentials } from './session/credentials';
import { Landing } from './screens/Landing';
import { Naming } from './screens/Naming';
import { Lobby } from './screens/Lobby';
import { NotBuiltYet } from './screens/NotBuiltYet';

export interface ScreenProps {
  player: PlayerState;
  session: SessionState | null;
  me: string | null;
  error: string | null;
  actions: {
    chooseCreate(): void;
    enterCode(code: string): void;
    create(name: string): Promise<void>;
    join(code: string, name: string): void;
    leave(): void;
  };
}

/** The one table from screen name to component. The screen comes from screenFor() only. */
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

function initialFromUrl(): PlayerState {
  const match = location.pathname.match(/^\/join\/([A-Z0-9]{6})$/i);
  return match ? playerTransition(initialPlayer, { type: 'codeEntered', code: match[1]!.toUpperCase() }) : initialPlayer;
}

export function App() {
  const [player, dispatch] = useReducer(playerTransition, undefined, initialFromUrl);
  const [session, setSession] = useState<SessionState | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const connection = useRef<SessionConnection | null>(null);

  const connect = useCallback((code: string, opening: Record<string, unknown>) => {
    connection.current?.close();
    setError(null);
    let first = true;
    const conn = new SessionConnection(code, {
      onWelcome: setMe,
      onSession: (s) => {
        setSession(s);
        dispatch(first ? { type: 'joined', code, phase: s.phase } : { type: 'phaseChanged', phase: s.phase });
        first = false;
      },
      onError: (errCode, message) => {
        if (errCode === 'NOT_FOUND' || errCode === 'EXPIRED') dispatch({ type: 'sessionMissing' });
        setError(message);
      },
    });
    connection.current = conn;
    conn.open(opening);
  }, []);

  // Keep the address bar in step with the state, never the other way round.
  useEffect(() => {
    const path = player.kind === 'inSession' ? `/s/${player.code}` : player.kind === 'naming' && player.code ? `/join/${player.code}` : '/';
    if (location.pathname !== path) history.replaceState(null, '', path);
  }, [player]);

  useEffect(() => () => connection.current?.close(), []);

  const actions: ScreenProps['actions'] = {
    chooseCreate: () => dispatch({ type: 'createChosen' }),
    enterCode: (code) => dispatch({ type: 'codeEntered', code: code.trim().toUpperCase() }),
    async create(name) {
      setError(null);
      try {
        const { code, creatorToken } = await createSession();
        saveCredentials(code, { creatorToken });
        connect(code, { type: 'join', intentId: crypto.randomUUID(), name, creatorToken });
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not create a session.');
      }
    },
    join(code, name) {
      const { creatorToken } = loadCredentials(code);
      connect(code, { type: 'join', intentId: crypto.randomUUID(), name, ...(creatorToken ? { creatorToken } : {}) });
    },
    leave() {
      connection.current?.close();
      setSession(null);
      setMe(null);
      dispatch({ type: 'left' });
    },
  };

  const ScreenComponent = SCREENS[screenFor(player)];
  return <ScreenComponent player={player} session={session} me={me} error={error} actions={actions} />;
}
