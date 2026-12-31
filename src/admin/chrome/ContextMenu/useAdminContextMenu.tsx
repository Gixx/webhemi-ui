import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import type { AdminMenuItem } from '../MenuPopup';
import { ContextMenu } from './ContextMenu';

export type AdminContextMenuOpenEvent = {
  preventDefault: () => void;
  stopPropagation: () => void;
  clientX: number;
  clientY: number;
};

type OpenState = {
  left: number;
  top: number;
  items: AdminMenuItem[];
  ariaLabel: string;
};

const VIEWPORT_PAD = 4;
const PRODUCT_Z_INDEX = 20000;

function portalRoot(): HTMLElement {
  return (
    document.querySelector<HTMLElement>('[data-wh-theme="admin"]') ??
    document.body
  );
}

function clampToViewport(
  left: number,
  top: number,
  width: number,
  height: number,
): { left: number; top: number } {
  const maxLeft = Math.max(VIEWPORT_PAD, window.innerWidth - width - VIEWPORT_PAD);
  const maxTop = Math.max(VIEWPORT_PAD, window.innerHeight - height - VIEWPORT_PAD);
  return {
    left: Math.min(Math.max(VIEWPORT_PAD, left), maxLeft),
    top: Math.min(Math.max(VIEWPORT_PAD, top), maxTop),
  };
}

/**
 * Product context-menu host: open at pointer, suppress the native menu,
 * dismiss on outside click / Escape / scroll.
 */
export function useAdminContextMenu(): {
  openContextMenu: (
    event: AdminContextMenuOpenEvent | ReactMouseEvent,
    items: AdminMenuItem[],
    ariaLabel: string,
  ) => void;
  closeContextMenu: () => void;
  contextMenu: ReactNode;
  contextMenuOpen: boolean;
} {
  const [state, setState] = useState<OpenState | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const closeContextMenu = useCallback(() => {
    setState(null);
  }, []);

  const openContextMenu = useCallback(
    (
      event: AdminContextMenuOpenEvent | ReactMouseEvent,
      items: AdminMenuItem[],
      ariaLabel: string,
    ) => {
      event.preventDefault();
      event.stopPropagation();
      if (items.length === 0) {
        setState(null);
        return;
      }
      setState({
        left: event.clientX,
        top: event.clientY,
        items,
        ariaLabel,
      });
    },
    [],
  );

  useLayoutEffect(() => {
    if (!state) {
      return;
    }
    const node = menuRef.current;
    if (!node) {
      return;
    }
    // Host is a 0×0 fixed point; the visible popup is the absolutely positioned child.
    const popup =
      node.querySelector<HTMLElement>(':scope > .menu-popup') ?? node;
    const rect = popup.getBoundingClientRect();
    const next = clampToViewport(state.left, state.top, rect.width, rect.height);
    if (next.left !== state.left || next.top !== state.top) {
      setState({ ...state, left: next.left, top: next.top });
    }
  }, [state]);

  useEffect(() => {
    if (!state) {
      return;
    }

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && menuRef.current?.contains(target)) {
        return;
      }
      closeContextMenu();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeContextMenu();
      }
    };
    const onScroll = () => {
      closeContextMenu();
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', closeContextMenu);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', closeContextMenu);
    };
  }, [state, closeContextMenu]);

  const contextMenu =
    state && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            className="admin-context-menu-host"
            data-admin-context-menu=""
            style={{
              position: 'fixed',
              left: state.left,
              top: state.top,
              zIndex: PRODUCT_Z_INDEX,
            }}
          >
            <ContextMenu
              open
              position="absolute"
              left={0}
              top={0}
              items={state.items}
              aria-label={state.ariaLabel}
              onItemActivate={() => closeContextMenu()}
            />
          </div>,
          portalRoot(),
        )
      : null;

  return {
    openContextMenu,
    closeContextMenu,
    contextMenu,
    contextMenuOpen: state != null,
  };
}
