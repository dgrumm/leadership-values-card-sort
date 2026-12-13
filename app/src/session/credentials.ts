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
