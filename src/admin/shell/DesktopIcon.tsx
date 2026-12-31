import {
  useEffect,
  useRef,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { cn } from '../../lib/cn';
import {
  SystemIcon,
  type SystemIconProps,
} from '../chrome/SystemIcon';
import { clampDesktopPosition, DRAG_THRESHOLD_PX } from './geometry';

export type DesktopIconProps = Omit<SystemIconProps, 'draggable' | 'style'> & {
  /** Absolute left within `.dashboard`. */
  left: number;
  /** Absolute top within `.dashboard`. */
  top: number;
  /** Live position while dragging (unsnapped). */
  onPositionChange?: (left: number, top: number) => void;
  /**
   * Called when an active drag ends (after threshold).
   * Parent should snap to grid / nearest free cell.
   */
  onIconDragEnd?: (left: number, top: number) => void;
  onContextMenu?: (event: ReactMouseEvent<HTMLDivElement>) => void;
};

type DragSession = {
  pointerId: number;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  active: boolean;
  left: number;
  top: number;
};

/**
 * Desktop site icon with admin98-style pointer drag (threshold, capture, no HTML5 DnD).
 */
export function DesktopIcon({
  left,
  top,
  onPositionChange,
  onIconDragEnd,
  onOpen,
  onContextMenu,
  className,
  linkProps,
  onPointerDown,
  ...rest
}: DesktopIconProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const didDragRef = useRef(false);
  const onPositionChangeRef = useRef(onPositionChange);
  const onIconDragEndRef = useRef(onIconDragEnd);
  const leftRef = useRef(left);
  const topRef = useRef(top);

  useEffect(() => {
    onPositionChangeRef.current = onPositionChange;
  }, [onPositionChange]);

  useEffect(() => {
    onIconDragEndRef.current = onIconDragEnd;
  }, [onIconDragEnd]);

  useEffect(() => {
    leftRef.current = left;
    topRef.current = top;
  }, [left, top]);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const session = dragRef.current;
      const node = rootRef.current;
      if (!session || !node || event.pointerId !== session.pointerId) {
        return;
      }

      if (!session.active) {
        const dx = event.clientX - session.startX;
        const dy = event.clientY - session.startY;
        if (dx * dx + dy * dy < DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) {
          return;
        }
        session.active = true;
        didDragRef.current = true;
        node.classList.add('is-dragging');
        try {
          if (typeof node.setPointerCapture === 'function') {
            node.setPointerCapture(session.pointerId);
          }
        } catch {
          // Synthetic pointer sequences (Chromatic) may reject capture.
        }
        event.preventDefault();
      }

      const dashboard = node.closest('.dashboard');
      const change = onPositionChangeRef.current;
      if (!(dashboard instanceof HTMLElement) || !change) {
        return;
      }

      const origin = dashboard.getBoundingClientRect();
      const next = clampDesktopPosition(
        dashboard,
        node.offsetWidth,
        node.offsetHeight,
        event.clientX - origin.left - session.offsetX,
        event.clientY - origin.top - session.offsetY,
      );
      session.left = next.left;
      session.top = next.top;
      change(next.left, next.top);
    };

    const onUp = (event: PointerEvent) => {
      const session = dragRef.current;
      const node = rootRef.current;
      if (!session || event.pointerId !== session.pointerId) {
        return;
      }

      if (
        node &&
        typeof node.releasePointerCapture === 'function' &&
        node.hasPointerCapture?.(session.pointerId)
      ) {
        node.releasePointerCapture(session.pointerId);
      }
      node?.classList.remove('is-dragging');
      dragRef.current = null;

      if (session.active) {
        onIconDragEndRef.current?.(session.left, session.top);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    onPointerDown?.(event);
    if (event.defaultPrevented || event.button !== 0) {
      return;
    }
    const node = rootRef.current;
    if (!node) {
      return;
    }
    const rect = node.getBoundingClientRect();
    didDragRef.current = false;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      active: false,
      left: leftRef.current,
      top: topRef.current,
    };
  };

  const handleDragStart = (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault();
  };

  const handleOpen = () => {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    onOpen?.();
  };

  return (
    <SystemIcon
      {...rest}
      ref={rootRef}
      draggable
      className={cn(className)}
      linkProps={{
        ...linkProps,
        onClick: (event) => {
          linkProps?.onClick?.(event);
          if (didDragRef.current) {
            event.preventDefault();
            event.stopPropagation();
            didDragRef.current = false;
          }
        },
      }}
      onOpen={handleOpen}
      onPointerDown={handlePointerDown}
      onDragStart={handleDragStart}
      onContextMenu={onContextMenu}
      style={{ left, top }}
    />
  );
}
