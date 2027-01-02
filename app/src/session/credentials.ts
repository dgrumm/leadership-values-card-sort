/**
 * The only module that touches browser storage. It keeps credentials for sessions this
 * browser has joined, so a refresh can rejoin. It never stores where the player is: the
 * screen always comes from the player state (F7), and the lint rule keeps storage out of
 * every other file.
 */
export interface Credentials {
  participantId?: string;
  participantToken?: string;
  creatorToken?: string;
}

const key = (code: string) => `vc:creds:${code}`;

export function loadCredentials(code: string): Credentials {
  try {
    return JSON.parse(localStorage.getItem(key(code)) ?? '{}') as Credentials;
  } catch {
    return {};
  }
}

export function saveCredentials(code: string, update: Credentials): void {
  try {
    localStorage.setItem(key(code), JSON.stringify({ ...loadCredentials(code), ...update }));
    if (update.participantToken) localStorage.setItem(LAST_KEY, JSON.stringify({ code, at: Date.now() }));
  } catch {
    // Storage blocked: this session just won't survive a reload.
  }
}

/** The last group session this device joined, so the landing page can offer the way back. */
const LAST_KEY = 'vc:last-session';
const LAST_FOR_MS = 24 * 60 * 60 * 1000;

export function loadLastSession(): string | null {
  try {
    const last = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null') as { code: string; at: number } | null;
    return last && Date.now() - last.at < LAST_FOR_MS && loadCredentials(last.code).participantToken ? last.code : null;
  } catch {
    return null;
  }
}

export function forgetLastSession(): void {
  try {
    localStorage.removeItem(LAST_KEY);
  } catch {
    // Nothing to forget.
  }
}

/*
 * Solo games (slice 1). The saved game is the sort itself (deck indices, never card text),
 * so a refresh resumes exactly where the player was (S5). The screen still comes from the
 * player state; this only lets the app rebuild that state after a reload.
 */
const SOLO_KEY = 'vc:solo';

export function loadSoloGame(): unknown {
  try {
    return JSON.parse(localStorage.getItem(SOLO_KEY) ?? 'null');
  } catch {
    return null;
  }
}

export function saveSoloGame(game: unknown): void {
  try {
    localStorage.setItem(SOLO_KEY, JSON.stringify(game));
  } catch {
    // Storage full or blocked (private mode): the game goes on, it just won't survive a reload.
  }
}

export function clearSoloGame(): void {
  try {
    localStorage.removeItem(SOLO_KEY);
  } catch {
    // Nothing to clear.
  }
}

/*
 * Group games (slice 2). Each player's sort stays on their own device, per session code, so
 * a refresh, a lost connection or a tab closed for an hour resumes the exact sort (R1, R3).
 * Only counts are ever sent. `seq` numbers the progress reports this device has sent; `share`
 * is the player's own choice on the result screen.
 */
export interface SavedGroupGame {
  game: unknown;
  seq: number;
  share: 'shared' | 'private' | 'unshared' | null;
}

const groupKey = (code: string) => `vc:group:${code}`;

export function loadGroupGame(code: string): SavedGroupGame | null {
  try {
    return JSON.parse(localStorage.getItem(groupKey(code)) ?? 'null') as SavedGroupGame | null;
  } catch {
    return null;
  }
}

/** Whether anything is saved for this session's sort, readable or not (N11). */
export function hasGroupGame(code: string): boolean {
  try {
    return localStorage.getItem(groupKey(code)) !== null;
  } catch {
    return false;
  }
}

export function saveGroupGame(code: string, saved: SavedGroupGame): void {
  try {
    localStorage.setItem(groupKey(code), JSON.stringify(saved));
  } catch {
    // Storage full or blocked: the game goes on, it just won't survive a reload.
  }
}

/**
 * Calls back when another tab of this browser saves this session's sort (the same person with
 * the session open twice), so this tab can catch up (N3). Returns the way to stop listening.
 */
export function watchGroupGame(code: string, changed: () => void): () => void {
  const listener = (event: StorageEvent) => {
    if (event.key === groupKey(code)) changed();
  };
  addEventListener('storage', listener);
  return () => removeEventListener('storage', listener);
}
