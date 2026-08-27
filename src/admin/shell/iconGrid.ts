/** Match admin98 `ICON_GRID_*` / icon box size (chrome `_icon.scss`). */
export const ICON_GRID_ORIGIN_PX = 20;
export const ICON_GRID_STEP_PX = 90;
export const DESKTOP_ICON_SIZE_PX = 90;

export type IconPoint = { left: number; top: number };

export type IconBox = IconPoint & { width: number; height: number };

type Rect = IconBox & { right: number; bottom: number };

function overlaps(a: Rect, b: Rect): boolean {
  return !(
    a.right <= b.left ||
    a.left >= b.right ||
    a.bottom <= b.top ||
    a.top >= b.bottom
  );
}

function toBox(left: number, top: number, width: number, height: number): Rect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  };
}

/** Snap a point to the icon grid inside the desktop work area. */
export function clampToIconGrid(
  left: number,
  top: number,
  workWidth: number,
  workHeight: number,
  iconWidth: number = DESKTOP_ICON_SIZE_PX,
  iconHeight: number = DESKTOP_ICON_SIZE_PX,
  origin: number = ICON_GRID_ORIGIN_PX,
  step: number = ICON_GRID_STEP_PX,
): IconPoint {
  const maxLeft = Math.max(origin, workWidth - iconWidth);
  const maxTop = Math.max(origin, workHeight - iconHeight);
  const maxCol = Math.max(0, Math.floor((maxLeft - origin) / step));
  const maxRow = Math.max(0, Math.floor((maxTop - origin) / step));
  const col = Math.min(maxCol, Math.max(0, Math.round((left - origin) / step)));
  const row = Math.min(maxRow, Math.max(0, Math.round((top - origin) / step)));

  return {
    left: origin + col * step,
    top: origin + row * step,
  };
}

function isFree(
  left: number,
  top: number,
  iconWidth: number,
  iconHeight: number,
  others: IconBox[],
): boolean {
  const box = toBox(left, top, iconWidth, iconHeight);
  return !others.some((other) =>
    overlaps(
      box,
      toBox(other.left, other.top, other.width, other.height),
    ),
  );
}

/**
 * Prefer the snapped cell; if occupied, spiral outward for the nearest free cell
 * (admin98 `nearestFreePosition`).
 */
export function nearestFreePosition(
  left: number,
  top: number,
  others: IconBox[],
  workWidth: number,
  workHeight: number,
  iconWidth: number = DESKTOP_ICON_SIZE_PX,
  iconHeight: number = DESKTOP_ICON_SIZE_PX,
  origin: number = ICON_GRID_ORIGIN_PX,
  step: number = ICON_GRID_STEP_PX,
): IconPoint {
  const preferred = clampToIconGrid(
    left,
    top,
    workWidth,
    workHeight,
    iconWidth,
    iconHeight,
    origin,
    step,
  );

  if (isFree(preferred.left, preferred.top, iconWidth, iconHeight, others)) {
    return preferred;
  }

  const maxLeft = Math.max(origin, workWidth - iconWidth);
  const maxTop = Math.max(origin, workHeight - iconHeight);
  const maxCol = Math.max(0, Math.floor((maxLeft - origin) / step));
  const maxRow = Math.max(0, Math.floor((maxTop - origin) / step));
  const startCol = Math.round((preferred.left - origin) / step);
  const startRow = Math.round((preferred.top - origin) / step);
  const maxRadius = Math.max(maxCol, maxRow) + 1;
  let best: IconPoint | null = null;
  let bestDist = Infinity;

  for (let radius = 1; radius <= maxRadius; radius += 1) {
    for (let dCol = -radius; dCol <= radius; dCol += 1) {
      for (let dRow = -radius; dRow <= radius; dRow += 1) {
        if (Math.max(Math.abs(dCol), Math.abs(dRow)) !== radius) {
          continue;
        }

        const col = startCol + dCol;
        const row = startRow + dRow;

        if (col < 0 || row < 0 || col > maxCol || row > maxRow) {
          continue;
        }

        const next = {
          left: origin + col * step,
          top: origin + row * step,
        };

        if (!isFree(next.left, next.top, iconWidth, iconHeight, others)) {
          continue;
        }

        const dist =
          (next.left - preferred.left) ** 2 + (next.top - preferred.top) ** 2;

        if (dist < bestDist) {
          bestDist = dist;
          best = next;
        }
      }
    }

    if (best) {
      return best;
    }
  }

  return preferred;
}

/** Column-major pack (matches flex column + wrap desktop list). */
export function defaultPackedPosition(
  index: number,
  workWidth: number,
  workHeight: number,
): IconPoint {
  const origin = ICON_GRID_ORIGIN_PX;
  const step = ICON_GRID_STEP_PX;
  const maxTop = Math.max(origin, workHeight - DESKTOP_ICON_SIZE_PX);
  const rows = Math.max(1, Math.floor((maxTop - origin) / step) + 1);
  const row = index % rows;
  const col = Math.floor(index / rows);
  return clampToIconGrid(
    origin + col * step,
    origin + row * step,
    workWidth,
    workHeight,
  );
}

/** Stable desktop icon id for persistence / DOM. */
export function siteDesktopIconId(siteId: number): string {
  return `desktop-icon-site-${siteId}`;
}
