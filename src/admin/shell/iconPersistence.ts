import type { IconPoint } from './iconGrid';

export const DESKTOP_ICONS_STORAGE_KEY = 'webhemi.admin.desktop.icons.v1';

export type PersistedIconEntry = IconPoint;

export type PersistedDesktopIconsState = {
  v: 1;
  icons: Record<string, PersistedIconEntry>;
};

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Derive icons key from the windows persistence key (or disable when false). */
export function iconsStorageKeyFromWindowsKey(
  windowsKey: string | false | null | undefined,
): string | null {
  if (windowsKey === false || windowsKey == null) {
    return null;
  }
  if (windowsKey.includes('.windows.')) {
    return windowsKey.replace('.windows.', '.icons.');
  }
  if (windowsKey === 'webhemi.admin.desktop.windows.v1') {
    return DESKTOP_ICONS_STORAGE_KEY;
  }
  return `${windowsKey}.icons`;
}

export function loadPersistedDesktopIcons(
  storageKey: string = DESKTOP_ICONS_STORAGE_KEY,
): PersistedDesktopIconsState | null {
  if (typeof localStorage === 'undefined') {
    return null;
  }
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    const data = parsed as Record<string, unknown>;
    if (data.v !== 1 || !data.icons || typeof data.icons !== 'object') {
      return null;
    }
    const icons: Record<string, PersistedIconEntry> = {};
    for (const [id, value] of Object.entries(
      data.icons as Record<string, unknown>,
    )) {
      if (!value || typeof value !== 'object') {
        continue;
      }
      const entry = value as Record<string, unknown>;
      if (!isFiniteNumber(entry.left) || !isFiniteNumber(entry.top)) {
        continue;
      }
      icons[id] = { left: entry.left, top: entry.top };
    }
    return { v: 1, icons };
  } catch {
    return null;
  }
}

export function savePersistedDesktopIcons(
  state: PersistedDesktopIconsState,
  storageKey: string = DESKTOP_ICONS_STORAGE_KEY,
): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // Quota / private mode — ignore.
  }
}
