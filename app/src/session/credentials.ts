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
  localStorage.setItem(key(code), JSON.stringify({ ...loadCredentials(code), ...update }));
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
