import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { FieldBorder } from '../../chrome/FieldBorder';
import { Scrollable } from '../../chrome/Scrollable';
import { TreeToggle, TreeView } from '../../chrome/TreeView';
import { useAdminContextMenu } from '../../chrome/ContextMenu';
import { cn } from '../../../lib/cn';
import { PaneWindowShell, type PaneWindowShellProps } from '../_lib/PaneWindowShell';
import { ExplorerContent } from './ExplorerContent';
import {
  explorerBackgroundContextMenu,
  explorerItemContextMenu,
  type ExplorerCommandState,
} from './explorerContextMenus';
import {
  dataTransferHasOsFiles,
  endExplorerDrag,
  isExplorerInternalDrag,
  readExplorerDragIds,
} from './explorerDnd';
import { ExplorerMenuBar } from './ExplorerMenuBar';
import { ExplorerSplitter } from './ExplorerSplitter';
import { ExplorerToolbar } from './ExplorerToolbar';
import {
  explorerTreeChildren,
  findExplorerAncestorIds,
  findExplorerItem,
  isExplorerLocation,
  isExplorerTreeExpandable,
  type ExplorerItem,
  type ExplorerView,
} from './types';
import type { DragEvent as ReactDragEvent } from 'react';

const DEFAULT_TREE_WIDTH = 200;
const MIN_TREE_WIDTH = 120;
const MAX_TREE_WIDTH = 480;

export type FileExplorerWindowProps = Omit<PaneWindowShellProps, 'children' | 'onSelect'> & {
  /** Forest of root nodes (site, media library, trash, …). */
  tree: ExplorerItem[];
  /** Content-pane listing for the current location (parent-owned). */
  items: ExplorerItem[];
  view?: ExplorerView;
  onViewChange?: (view: ExplorerView) => void;
  /**
   * Current content location (tree highlight + ancestor auto-expand).
   * Keep separate from `selectedId` (content-pane highlight).
   */
  locationId?: string | null;
  /** Highlighted items in the content pane (multi-select). */
  selectedIds?: string[];
  /** Ghost cut clipboard items in the content pane. */
  cutItemIds?: string[];
  /** Tree navigation (changes location / listing). */
  onTreeSelect?: (item: ExplorerItem) => void;
  /** Content-pane click selection (supports Ctrl/Cmd/Shift modifiers). */
  onSelect?: (
    item: ExplorerItem,
    modifiers: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
  ) => void;
  /** Content-pane double-click open. */
  onOpen?: (item: ExplorerItem) => void;
  /** Drop dragged content ids onto a location (content folder or tree node). */
  onItemsDrop?: (itemIds: string[], targetId: string) => void;
  /** OS file drop in the content pane (Media Library upload). */
  onOsFilesDrop?: (files: File[], targetFolderId?: string | null) => void;
  /** Pale yellow Media Library hint above the file list. */
  mediaUploadNotice?: boolean;
  onLevelUp?: () => void;
  /** When true, Up is disabled (forest root / no parent). */
  levelUpDisabled?: boolean;
  onCut?: () => void;
  onCopy?: () => void;
  onPaste?: () => void;
  onUndo?: () => void;
  onDelete?: () => void;
  onProperties?: () => void;
  /** File menu / title-bar Close. */
  onClose?: () => void;
  onNewFolder?: () => void;
  onNewPage?: () => void;
  onUploadMedia?: () => void;
  onRename?: () => void;
  onSelectAll?: () => void;
  onRefresh?: () => void;
  /** Site-root folder context menu: open the public site in a new tab. */
  onOpenSite?: () => void;
  onOpenSiteDisabled?: boolean;
  /** Site-root folder context menu: open the site settings window. */
  onOpenSettings?: () => void;
  /** Clear content-pane selection (empty-area context menu). */
  onClearSelection?: () => void;
  statusBarVisible?: boolean;
  onStatusBarToggle?: () => void;
  onAbout?: () => void;
  /** Total pane height (toolbar + split). */
  paneHeight?: number | string;
  /** Tree pane width in px (splitter when numeric). */
  treeWidth?: number;
  onTreeWidthChange?: (width: number) => void;
  minTreeWidth?: number;
  maxTreeWidth?: number;
  /** Drag/keyboard resize between tree and content. Default true. */
  treePaneResizable?: boolean;
};

function treeGlyphKind(node: ExplorerItem, expanded: boolean): ExplorerItem['kind'] {
  if ((node.kind === 'folder' || node.role === 'folder') && expanded) {
    return 'folder-open';
  }
  return node.kind;
}

function TreeNodeLabel({
  node,
  expanded = false,
}: {
  node: ExplorerItem;
  expanded?: boolean;
}) {
  return (
    <span className={cn('explorer-tree-node', node.disabled && 'is-disabled')}>
      <span className={cn('explorer-glyph', treeGlyphKind(node, expanded))} aria-hidden />
      <span className="tree-view-label">{node.label}</span>
    </span>
  );
}

function readDraggedIds(event: ReactDragEvent): string[] {
  return readExplorerDragIds(event);
}

function TreeDropLink({
  node,
  isCurrent,
  onTreeSelect,
  onTreeContextMenu,
  onItemsDrop,
  children,
}: {
  node: ExplorerItem;
  isCurrent: boolean;
  onTreeSelect?: (item: ExplorerItem) => void;
  onTreeContextMenu?: (item: ExplorerItem, event: ReactMouseEvent) => void;
  onItemsDrop?: (itemIds: string[], targetId: string) => void;
  children: ReactNode;
}) {
  const droppable = Boolean(onItemsDrop) && isExplorerLocation(node) && !node.disabled;
  const [dragOver, setDragOver] = useState(false);

  return (
    <a
      href="#"
      aria-current={isCurrent ? 'true' : undefined}
      className={cn(droppable && dragOver && 'is-drag-over')}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onTreeSelect?.(node);
      }}
      onContextMenu={
        onTreeContextMenu
          ? (event) => {
              event.preventDefault();
              event.stopPropagation();
              onTreeContextMenu(node, event);
            }
          : undefined
      }
      onDragEnter={
        droppable
          ? (event) => {
              event.preventDefault();
              setDragOver(true);
            }
          : undefined
      }
      onDragLeave={
        droppable
          ? () => {
              setDragOver(false);
            }
          : undefined
      }
      onDragOver={
        droppable
          ? (event) => {
              event.preventDefault();
              try {
                event.dataTransfer.dropEffect = 'move';
              } catch {
                // Synthetic drag events may expose a read-only dataTransfer.
              }
            }
          : undefined
      }
      onDrop={
        droppable
          ? (event) => {
              event.preventDefault();
              event.stopPropagation();
              setDragOver(false);
              const ids = readDraggedIds(event).filter((id) => id !== node.id);
              endExplorerDrag();
              if (ids.length > 0) {
                onItemsDrop?.(ids, node.id);
              }
            }
          : undefined
      }
    >
      {children}
    </a>
  );
}

function ExplorerTreeBranch({
  node,
  locationId,
  ancestorIds,
  onTreeSelect,
  onTreeContextMenu,
  onItemsDrop,
}: {
  node: ExplorerItem;
  locationId?: string | null;
  ancestorIds: Set<string>;
  onTreeSelect?: (item: ExplorerItem) => void;
  onTreeContextMenu?: (item: ExplorerItem, event: ReactMouseEvent) => void;
  onItemsDrop?: (itemIds: string[], targetId: string) => void;
}) {
  const kids = explorerTreeChildren(node);
  const [open, setOpen] = useState(node.role === 'site' || ancestorIds.has(node.id));

  useEffect(() => {
    if (ancestorIds.has(node.id)) {
      setOpen(true);
    }
  }, [ancestorIds, node.id]);

  const isCurrent = locationId === node.id;

  return (
    <li>
      <details open={open}>
        <summary
          tabIndex={-1}
          onClick={(event) => {
            event.preventDefault();
          }}
        >
          <TreeToggle
            expanded={open}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setOpen((value) => !value);
            }}
          />
          {node.disabled ? (
            <span className="explorer-tree-leaf is-disabled" aria-disabled="true">
              <TreeNodeLabel node={node} expanded={open} />
            </span>
          ) : (
            <TreeDropLink
              node={node}
              isCurrent={isCurrent}
              onTreeSelect={onTreeSelect}
              onTreeContextMenu={onTreeContextMenu}
              onItemsDrop={onItemsDrop}
            >
              <TreeNodeLabel node={node} expanded={open} />
            </TreeDropLink>
          )}
        </summary>
        <ul>
          {renderTreeNodes(
            kids,
            locationId,
            ancestorIds,
            onTreeSelect,
            onTreeContextMenu,
            onItemsDrop,
          )}
        </ul>
      </details>
    </li>
  );
}

function renderTreeNodes(
  nodes: ExplorerItem[],
  locationId: string | null | undefined,
  ancestorIds: Set<string>,
  onTreeSelect?: (item: ExplorerItem) => void,
  onTreeContextMenu?: (item: ExplorerItem, event: ReactMouseEvent) => void,
  onItemsDrop?: (itemIds: string[], targetId: string) => void,
): ReactNode {
  return nodes.map((node) => {
    const canExpand = isExplorerTreeExpandable(node);
    const isCurrent = locationId === node.id;

    if (canExpand) {
      return (
        <ExplorerTreeBranch
          key={node.id}
          node={node}
          locationId={locationId}
          ancestorIds={ancestorIds}
          onTreeSelect={onTreeSelect}
          onTreeContextMenu={onTreeContextMenu}
          onItemsDrop={onItemsDrop}
        />
      );
    }

    return (
      <li key={node.id} className={cn(node.disabled && 'is-disabled')}>
        {node.disabled ? (
          <span className="explorer-tree-leaf is-disabled" aria-disabled="true">
            <TreeNodeLabel node={node} />
          </span>
        ) : (
          <TreeDropLink
            node={node}
            isCurrent={isCurrent}
            onTreeSelect={onTreeSelect}
            onTreeContextMenu={onTreeContextMenu}
            onItemsDrop={onItemsDrop}
          >
            <TreeNodeLabel node={node} />
          </TreeDropLink>
        )}
      </li>
    );
  });
}

/**
 * File explorer product brick: toolbar + tree | content (large-icons / list / details).
 * Site-management window — not an IconPanelWindow variant.
 */
export function FileExplorerWindow({
  tree,
  items,
  view = 'large-icons',
  onViewChange,
  locationId = null,
  selectedIds = [],
  cutItemIds = [],
  onTreeSelect,
  onSelect,
  onOpen,
  onItemsDrop,
  onOsFilesDrop,
  mediaUploadNotice = false,
  onLevelUp,
  levelUpDisabled = false,
  onCut,
  onCopy,
  onPaste,
  onUndo,
  onDelete,
  onProperties,
  onClose,
  onNewFolder,
  onNewPage,
  onUploadMedia,
  onRename,
  onSelectAll,
  onRefresh,
  onOpenSite,
  onOpenSiteDisabled,
  onOpenSettings,
  onClearSelection,
  statusBarVisible = true,
  onStatusBarToggle,
  onAbout,
  className,
  paneHeight = 360,
  treeWidth = DEFAULT_TREE_WIDTH,
  onTreeWidthChange,
  minTreeWidth = MIN_TREE_WIDTH,
  maxTreeWidth = MAX_TREE_WIDTH,
  treePaneResizable = true,
  resizable = true,
  ...shell
}: FileExplorerWindowProps) {
  const [uncontrolledTreeWidth, setUncontrolledTreeWidth] = useState(treeWidth);
  const isTreeWidthControlled = onTreeWidthChange !== undefined;
  const resolvedTreeWidth = isTreeWidthControlled ? treeWidth : uncontrolledTreeWidth;

  useEffect(() => {
    if (!isTreeWidthControlled) {
      setUncontrolledTreeWidth(treeWidth);
    }
  }, [treeWidth, isTreeWidthControlled]);

  const setTreeWidth = (width: number) => {
    if (isTreeWidthControlled) {
      onTreeWidthChange(width);
    } else {
      setUncontrolledTreeWidth(width);
    }
  };

  const paneStyle: CSSProperties = {
    height: typeof paneHeight === 'number' ? `${paneHeight}px` : paneHeight,
  };
  const treeStyle: CSSProperties = {
    flexBasis: `${resolvedTreeWidth}px`,
    width: `${resolvedTreeWidth}px`,
  };

  const ancestorIds = useMemo(
    () => new Set(findExplorerAncestorIds(tree, locationId)),
    [tree, locationId],
  );

  const primarySelectedId = selectedIds.length > 0 ? selectedIds[selectedIds.length - 1] : null;
  const selectedItem =
    findExplorerItem(tree, primarySelectedId) ??
    items.find((item) => item.id === primarySelectedId) ??
    null;
  const currentLocation = findExplorerItem(tree, locationId);

  const { openContextMenu, contextMenu } = useAdminContextMenu();
  const commandRef = useRef<ExplorerCommandState>({ view });
  commandRef.current = {
    view,
    onViewChange,
    onFileOpen:
      onOpen && selectedItem
        ? () => {
            onOpen(selectedItem);
          }
        : undefined,
    fileOpenDisabled: !selectedItem,
    onNewFolder,
    onNewPage,
    onUploadMedia,
    onRename,
    onDelete,
    onProperties,
    onCut,
    onCopy,
    onPaste,
    onSelectAll,
    onRefresh,
    onOpenSite: currentLocation?.role === 'site' ? onOpenSite : undefined,
    onOpenSiteDisabled,
    onOpenSettings:
      currentLocation?.role === 'site' ? onOpenSettings : undefined,
    statusBarVisible,
    onStatusBarToggle,
  };

  const openItemMenu = (event: ReactMouseEvent) => {
    const latest = commandRef.current;
    openContextMenu(event, explorerItemContextMenu(latest), 'Item');
  };

  const openBackgroundMenu = (event: ReactMouseEvent) => {
    openContextMenu(
      event,
      explorerBackgroundContextMenu(commandRef.current),
      'Folder',
    );
  };

  const handleItemContextMenu = (
    item: ExplorerItem,
    event: ReactMouseEvent,
  ) => {
    if (!selectedIds.includes(item.id)) {
      flushSync(() => {
        onSelect?.(item, { ctrlKey: false, metaKey: false, shiftKey: false });
      });
    }
    openItemMenu(event);
  };

  const handlePaneContextMenu = (event: ReactMouseEvent) => {
    flushSync(() => {
      onClearSelection?.();
    });
    openBackgroundMenu(event);
  };

  const handleTreeContextMenu = (
    node: ExplorerItem,
    event: ReactMouseEvent,
  ) => {
    flushSync(() => {
      onTreeSelect?.(node);
    });
    openBackgroundMenu(event);
  };

  const onContentHostDragOver = (event: ReactDragEvent) => {
    if (!onOsFilesDrop || !dataTransferHasOsFiles(event.dataTransfer) || isExplorerInternalDrag()) {
      return;
    }
    event.preventDefault();
    try {
      event.dataTransfer.dropEffect = 'copy';
    } catch {
      // ignore
    }
  };

  const onContentHostDrop = (event: ReactDragEvent) => {
    if (!onOsFilesDrop || !dataTransferHasOsFiles(event.dataTransfer) || isExplorerInternalDrag()) {
      return;
    }
    event.preventDefault();
    const list = event.dataTransfer.files;
    if (!list || list.length === 0) {
      return;
    }
    onOsFilesDrop(Array.from(list), null);
  };

  return (
    <PaneWindowShell
      className={cn('w-window-xl file-explorer-window', className)}
      resizable={resizable}
      {...shell}
    >
      <div className="window-pane explorer-panel-layout" style={paneStyle}>
        <ExplorerMenuBar
          view={view}
          onViewChange={onViewChange}
          onFileOpen={
            onOpen
              ? () => {
                  if (selectedItem) {
                    onOpen(selectedItem);
                  }
                }
              : undefined
          }
          fileOpenDisabled={!selectedItem}
          onNewFolder={onNewFolder}
          onNewPage={onNewPage}
          onUploadMedia={onUploadMedia}
          onRename={onRename}
          onDelete={onDelete}
          onProperties={onProperties}
          onClose={onClose}
          onUndo={onUndo}
          onCut={onCut}
          onCopy={onCopy}
          onPaste={onPaste}
          onSelectAll={onSelectAll}
          onRefresh={onRefresh}
          statusBarVisible={statusBarVisible}
          onStatusBarToggle={onStatusBarToggle}
          onAbout={onAbout}
        />
        <div className="explorer-chrome-separator" role="separator" />
        <ExplorerToolbar
          view={view}
          onViewChange={onViewChange}
          onLevelUp={onLevelUp}
          levelUpDisabled={levelUpDisabled}
          onCut={onCut}
          onCopy={onCopy}
          onPaste={onPaste}
          onUndo={onUndo}
          onDelete={onDelete}
          onProperties={onProperties}
        />
        <div className="explorer-split">
          <FieldBorder
            scrollable
            className="panel explorer-tree"
            style={treeStyle}
            onContextMenu={(event) => {
              const target = event.target as HTMLElement;
              if (target.closest('a, .explorer-tree-leaf')) {
                return;
              }
              handlePaneContextMenu(event);
            }}
          >
            <div className="explorer-tree-inner">
              <TreeView>
                {renderTreeNodes(
                  tree,
                  locationId,
                  ancestorIds,
                  onTreeSelect,
                  handleTreeContextMenu,
                  onItemsDrop,
                )}
              </TreeView>
            </div>
          </FieldBorder>
          {treePaneResizable ? (
            <ExplorerSplitter
              value={resolvedTreeWidth}
              onChange={setTreeWidth}
              min={minTreeWidth}
              max={maxTreeWidth}
            />
          ) : (
            <div className="explorer-splitter is-static" aria-hidden />
          )}
          <FieldBorder
            className="panel explorer-content-host"
            {...(onOsFilesDrop
              ? {
                  'data-media-upload-dropzone': 'true',
                  onDragOver: onContentHostDragOver,
                  onDrop: onContentHostDrop,
                }
              : {})}
          >
            {mediaUploadNotice ? (
              <div className="explorer-media-notice" role="status">
                <span className="explorer-media-notice-text">
                  Drag and drop media files from your computer
                </span>
              </div>
            ) : null}
            <Scrollable className="explorer-content">
              <ExplorerContent
                view={view}
                items={items}
                selectedIds={selectedIds}
                cutItemIds={cutItemIds}
                onSelect={onSelect}
                onOpen={onOpen}
                onItemsDrop={onItemsDrop}
                onOsFilesDrop={onOsFilesDrop}
                onItemContextMenu={handleItemContextMenu}
                onPaneContextMenu={handlePaneContextMenu}
              />
            </Scrollable>
          </FieldBorder>
        </div>
      </div>
      {contextMenu}
    </PaneWindowShell>
  );
}
