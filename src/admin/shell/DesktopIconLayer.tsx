import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { siteFaviconFileUrl, siteGlyphKind } from '../lib/siteIcon';
import { DesktopIcon } from './DesktopIcon';
import { getDesktopWorkSize } from './geometry';
import {
  DESKTOP_ICON_SIZE_PX,
  defaultPackedPosition,
  nearestFreePosition,
  siteDesktopIconId,
  type IconBox,
  type IconPoint,
} from './iconGrid';
import {
  iconsStorageKeyFromWindowsKey,
  loadPersistedDesktopIcons,
  savePersistedDesktopIcons,
  type PersistedDesktopIconsState,
} from './iconPersistence';

const PERSIST_DEBOUNCE_MS = 200;

export type DesktopIconSite = {
  id: number;
  name: string;
  slug?: string;
  faviconMediaId?: number | null;
};

export type DesktopIconLayerProps = {
  sites: DesktopIconSite[];
  apiBaseUrl?: string;
  /** Windows persistence key; icons use a sibling `.icons.` key. `false` disables. */
  windowsPersistenceKey?: string | false;
  onOpenSite: (site: DesktopIconSite) => void;
  onSiteContextMenu?: (
    site: DesktopIconSite,
    event: ReactMouseEvent<HTMLDivElement>,
  ) => void;
};

function layoutIconPositions(
  siteIds: string[],
  preferred: Record<string, IconPoint | undefined>,
  workWidth: number,
  workHeight: number,
): Record<string, IconPoint> {
  const next: Record<string, IconPoint> = {};
  const placed: IconBox[] = [];

  siteIds.forEach((id, index) => {
    const hint = preferred[id] ?? defaultPackedPosition(index, workWidth, workHeight);
    const point = nearestFreePosition(
      hint.left,
      hint.top,
      placed,
      workWidth,
      workHeight,
    );
    next[id] = point;
    placed.push({
      left: point.left,
      top: point.top,
      width: DESKTOP_ICON_SIZE_PX,
      height: DESKTOP_ICON_SIZE_PX,
    });
  });

  return next;
}

/**
 * Absolutely positioned, draggable desktop site icons (admin98 icon grid).
 */
export function DesktopIconLayer({
  sites,
  apiBaseUrl,
  windowsPersistenceKey,
  onOpenSite,
  onSiteContextMenu,
}: DesktopIconLayerProps) {
  const storageKey = iconsStorageKeyFromWindowsKey(windowsPersistenceKey);
  const persistedRef = useRef<PersistedDesktopIconsState | null>(
    storageKey ? loadPersistedDesktopIcons(storageKey) : null,
  );
  const listRef = useRef<HTMLDivElement>(null);
  const [positions, setPositions] = useState<Record<string, IconPoint>>({});

  const siteIds = useMemo(
    () => sites.map((site) => siteDesktopIconId(site.id)),
    [sites],
  );
  const siteIdsKey = siteIds.join(',');

  const relayout = useCallback(
    (preferred: Record<string, IconPoint | undefined>) => {
      const dashboard = listRef.current?.closest('.dashboard');
      if (!(dashboard instanceof HTMLElement)) {
        return;
      }
      const work = getDesktopWorkSize(dashboard);
      setPositions(layoutIconPositions(siteIds, preferred, work.width, work.height));
    },
    [siteIds],
  );

  useLayoutEffect(() => {
    const saved = persistedRef.current?.icons ?? {};
    const preferred: Record<string, IconPoint | undefined> = { ...saved };
    for (const id of siteIds) {
      if (positions[id]) {
        preferred[id] = positions[id];
      }
    }
    relayout(preferred);
    // Only when the site set changes (or first mount).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- positions intentionally omitted
  }, [siteIdsKey, relayout]);

  useEffect(() => {
    if (!storageKey) {
      return;
    }
    const timer = window.setTimeout(() => {
      const icons: Record<string, IconPoint> = {};
      for (const id of siteIds) {
        const point = positions[id];
        if (point) {
          icons[id] = point;
        }
      }
      const next: PersistedDesktopIconsState = { v: 1, icons };
      persistedRef.current = next;
      savePersistedDesktopIcons(next, storageKey);
    }, PERSIST_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [positions, siteIds, storageKey]);

  const moveIcon = useCallback((id: string, left: number, top: number) => {
    setPositions((prev) => ({ ...prev, [id]: { left, top } }));
  }, []);

  const endIconDrag = useCallback(
    (id: string, left: number, top: number) => {
      const dashboard = listRef.current?.closest('.dashboard');
      if (!(dashboard instanceof HTMLElement)) {
        return;
      }
      const work = getDesktopWorkSize(dashboard);
      const others: IconBox[] = Object.entries(positions)
        .filter(([otherId]) => otherId !== id)
        .map(([, point]) => ({
          left: point.left,
          top: point.top,
          width: DESKTOP_ICON_SIZE_PX,
          height: DESKTOP_ICON_SIZE_PX,
        }));
      const snapped = nearestFreePosition(
        left,
        top,
        others,
        work.width,
        work.height,
      );
      setPositions((prev) => ({ ...prev, [id]: snapped }));
    },
    [positions],
  );

  return (
    <div ref={listRef} className="icon-list">
      {sites.map((site) => {
        const id = siteDesktopIconId(site.id);
        const point = positions[id];
        if (!point) {
          return null;
        }
        const glyph = siteGlyphKind(site.slug);
        const iconUrl = siteFaviconFileUrl(
          site.id,
          site.faviconMediaId,
          apiBaseUrl,
        );
        return (
          <DesktopIcon
            key={site.id}
            id={id}
            kind={glyph}
            iconUrl={iconUrl}
            label={site.name}
            labelTone="light"
            left={point.left}
            top={point.top}
            onPositionChange={(left, top) => moveIcon(id, left, top)}
            onIconDragEnd={(left, top) => endIconDrag(id, left, top)}
            onOpen={() => onOpenSite(site)}
            onContextMenu={
              onSiteContextMenu
                ? (event) => onSiteContextMenu(site, event)
                : undefined
            }
          />
        );
      })}
    </div>
  );
}
