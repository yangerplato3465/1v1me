/** The way back into an online match for a page that was reloaded, which phones do to pages left in the background. */
export interface Rejoin {
  /** Colyseus's reconnection token. It changes with every reconnect. */
  token: string;
  practice: boolean;
  /** The 4-digit code of a code room, or null. */
  code: string | null;
}

const KEY = '1v1me.rejoin';
/** Kept per tab, so two tabs on one computer don't take each other's seat. Tests run without it. */
const store = (): Storage | undefined => globalThis.sessionStorage;

export function saveRejoin(rejoin: Rejoin): void {
  try {
    store()?.setItem(KEY, JSON.stringify(rejoin));
  } catch (err) {
    console.warn('The way back into the match could not be saved', err);
  }
}

export function clearRejoin(): void {
  store()?.removeItem(KEY);
}

export function loadRejoin(): Rejoin | null {
  try {
    const raw: unknown = JSON.parse(store()?.getItem(KEY) ?? 'null');
    if (typeof raw !== 'object' || raw === null) return null;
    const { token, practice, code } = raw as Record<string, unknown>;
    return typeof token === 'string' ? { token, practice: practice === true, code: typeof code === 'string' ? code : null } : null;
  } catch {
    return null;
  }
}
