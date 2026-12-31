import type { ReactNode } from 'react';

/** 16×16 toolbar glyph for command menu rows (never used on checkable items). */
export function menuGlyph(kind: string): ReactNode {
  return <span className={`menu-popup-glyph ${kind}`} />;
}
