import { PROFILE_ID } from './profile';
import { openProfileDb, type KeyValueDB } from '../storage/db';

/**
 * The notification centre keeps a small, local-only list (IndexedDB
 * `notifications`, newest first, capped at 100). Nothing leaves the device.
 * Titles and bodies are i18n keys so switching language re-renders the history.
 */
export type NotificationKind =
  | 'finished'
  | 'permission'
  | 'error'
  | 'cooldown'
  | 'update'
  | 'backup'
  | 'transfer'
  | 'runtime';

export type NotificationFilter = 'all' | 'attention';

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  titleKey: string;
  bodyKey?: string;
  vars?: Record<string, string | number>;
  at: number;
  read: boolean;
  /** A permission or error that has been dealt with stays visible but resolved. */
  resolved?: boolean;
  sessionId?: string;
  href?: string;
  actionKey?: string;
}

export const NOTIFICATION_CAP = 100;

let cached: KeyValueDB | null = null;
const handle = async (): Promise<KeyValueDB> => {
  if (!cached) cached = await openProfileDb(PROFILE_ID);
  return cached;
};

export async function loadNotifications(): Promise<AppNotification[]> {
  try {
    const db = await handle();
    const all = (await db.getAll('notifications')) as AppNotification[];
    return all.sort((a, b) => b.at - a.at).slice(0, NOTIFICATION_CAP);
  } catch {
    // Private mode without IndexedDB: the in-memory list still works this tab.
    return [];
  }
}

export async function persistNotification(n: AppNotification): Promise<void> {
  try {
    const db = await handle();
    await db.put('notifications', n, n.id);
    const all = ((await db.getAll('notifications')) as AppNotification[]).sort((a, b) => b.at - a.at);
    for (const old of all.slice(NOTIFICATION_CAP)) await db.delete('notifications', old.id);
  } catch {
    // Not persisted; the store still shows it for this tab.
  }
}

export async function clearStoredNotifications(): Promise<void> {
  try {
    const db = await handle();
    await db.clear('notifications');
  } catch {
    // Nothing stored.
  }
}

export async function deleteStoredNotification(id: string): Promise<void> {
  try {
    const db = await handle();
    await db.delete('notifications', id);
  } catch {
    // Nothing stored.
  }
}

/** Unread count for the bell badge (99+ is a display rule, not a limit). */
export const unreadCount = (list: AppNotification[]): number => list.filter((n) => !n.read).length;

/** Document title prefix and the installed-PWA app badge. */
export function syncNotificationChrome(count: number): void {
  if (typeof document !== 'undefined') {
    const base = 'Freecode';
    document.title = count > 0 ? `(${count > 99 ? '99+' : count}) ${base}` : base;
  }
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  try {
    if (count > 0) void nav.setAppBadge?.(count);
    else void nav.clearAppBadge?.();
  } catch {
    // App badges are optional (installed PWA only).
  }
}
