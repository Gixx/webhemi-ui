import type { AdminMenuItem } from '../../chrome/MenuPopup';
import { menuGlyph } from '../../chrome/ContextMenu';
import type { ExplorerView } from './types';

export type ExplorerCommandState = {
  view: ExplorerView;
  onViewChange?: (view: ExplorerView) => void;
  onFileOpen?: () => void;
  fileOpenDisabled?: boolean;
  onNewFolder?: () => void;
  onNewPage?: () => void;
  onUploadMedia?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  onProperties?: () => void;
  onCut?: () => void;
  onCopy?: () => void;
  onPaste?: () => void;
  onSelectAll?: () => void;
  onRefresh?: () => void;
  /** Site root only: open the public site in a new tab. */
  onOpenSite?: () => void;
  onOpenSiteDisabled?: boolean;
  /** Site root only: open the site settings window. */
  onOpenSettings?: () => void;
  statusBarVisible?: boolean;
  onStatusBarToggle?: () => void;
};

function viewSubmenu(state: ExplorerCommandState): AdminMenuItem[] {
  const { view, onViewChange, onRefresh, statusBarVisible = true, onStatusBarToggle } =
    state;
  return [
    {
      kind: 'item',
      id: 'large-icons',
      label: 'Large Icons',
      accessKey: 'G',
      role: 'menuitemradio',
      checked: view === 'large-icons',
      disabled: !onViewChange,
      onSelect: () => onViewChange?.('large-icons'),
    },
    {
      kind: 'item',
      id: 'list',
      label: 'List',
      accessKey: 'L',
      role: 'menuitemradio',
      checked: view === 'list',
      disabled: !onViewChange,
      onSelect: () => onViewChange?.('list'),
    },
    {
      kind: 'item',
      id: 'details',
      label: 'Details',
      accessKey: 'D',
      role: 'menuitemradio',
      checked: view === 'details',
      disabled: !onViewChange,
      onSelect: () => onViewChange?.('details'),
    },
    { kind: 'separator', id: 'view-sep-1' },
    {
      kind: 'item',
      id: 'refresh',
      label: 'Refresh',
      accessKey: 'R',
      disabled: !onRefresh,
      onSelect: onRefresh,
    },
    {
      kind: 'item',
      id: 'status-bar',
      label: 'Status Bar',
      accessKey: 'B',
      role: 'menuitemcheckbox',
      checked: statusBarVisible,
      disabled: !onStatusBarToggle,
      onSelect: onStatusBarToggle,
    },
  ];
}

/** Content-pane / tree item: Open + clipboard + File commands. */
export function explorerItemContextMenu(
  state: ExplorerCommandState,
): AdminMenuItem[] {
  const {
    onFileOpen,
    fileOpenDisabled = false,
    onCut,
    onCopy,
    onPaste,
    onRename,
    onDelete,
    onProperties,
  } = state;

  return [
    {
      kind: 'item',
      id: 'open',
      label: 'Open',
      accessKey: 'O',
      disabled: !onFileOpen || fileOpenDisabled,
      onSelect: onFileOpen,
    },
    { kind: 'separator', id: 'item-sep-1' },
    {
      kind: 'item',
      id: 'cut',
      label: 'Cut',
      accessKey: 'T',
      icon: menuGlyph('cut'),
      disabled: !onCut,
      onSelect: onCut,
    },
    {
      kind: 'item',
      id: 'copy',
      label: 'Copy',
      accessKey: 'C',
      icon: menuGlyph('copy'),
      disabled: !onCopy,
      onSelect: onCopy,
    },
    {
      kind: 'item',
      id: 'paste',
      label: 'Paste',
      accessKey: 'P',
      icon: menuGlyph('paste'),
      disabled: !onPaste,
      onSelect: onPaste,
    },
    { kind: 'separator', id: 'item-sep-2' },
    {
      kind: 'item',
      id: 'rename',
      label: 'Rename',
      accessKey: 'M',
      disabled: !onRename,
      onSelect: onRename,
    },
    {
      kind: 'item',
      id: 'delete',
      label: 'Delete',
      accessKey: 'D',
      icon: menuGlyph('delete'),
      disabled: !onDelete,
      onSelect: onDelete,
    },
    { kind: 'separator', id: 'item-sep-3' },
    {
      kind: 'item',
      id: 'properties',
      label: 'Properties',
      accessKey: 'R',
      icon: menuGlyph('properties'),
      disabled: !onProperties,
      onSelect: onProperties,
    },
  ];
}

/** Empty content / current folder: View, New, Paste, Select All. */
export function explorerBackgroundContextMenu(
  state: ExplorerCommandState,
): AdminMenuItem[] {
  const {
    onNewFolder,
    onNewPage,
    onUploadMedia,
    onPaste,
    onSelectAll,
    onOpenSite,
    onOpenSiteDisabled = false,
    onOpenSettings,
  } = state;

  const items: AdminMenuItem[] = [
    {
      kind: 'item',
      id: 'view',
      label: 'View',
      accessKey: 'V',
      children: viewSubmenu(state),
    },
    { kind: 'separator', id: 'bg-sep-1' },
    {
      kind: 'item',
      id: 'paste',
      label: 'Paste',
      accessKey: 'P',
      icon: menuGlyph('paste'),
      disabled: !onPaste,
      onSelect: onPaste,
    },
    {
      kind: 'item',
      id: 'new-folder',
      label: 'New Folder',
      accessKey: 'F',
      disabled: !onNewFolder,
      onSelect: onNewFolder,
    },
  ];

  if (onUploadMedia) {
    items.push({
      kind: 'item',
      id: 'upload-media',
      label: 'Upload…',
      accessKey: 'U',
      onSelect: onUploadMedia,
    });
  } else {
    items.push({
      kind: 'item',
      id: 'new-page',
      label: 'New Page',
      accessKey: 'N',
      disabled: !onNewPage,
      onSelect: onNewPage,
    });
  }

  if (onOpenSite || onOpenSettings) {
    items.push({ kind: 'separator', id: 'bg-sep-settings' });
    if (onOpenSite) {
      items.push({
        kind: 'item',
        id: 'open-site',
        label: 'Open site',
        disabled: onOpenSiteDisabled,
        icon: menuGlyph('website'),
        onSelect: onOpenSite,
      });
    }
    if (onOpenSettings) {
      items.push({
        kind: 'item',
        id: 'settings',
        label: 'Settings',
        accessKey: 'S',
        icon: menuGlyph('settings'),
        onSelect: onOpenSettings,
      });
    }
  }

  items.push(
    { kind: 'separator', id: 'bg-sep-2' },
    {
      kind: 'item',
      id: 'select-all',
      label: 'Select All',
      accessKey: 'A',
      disabled: !onSelectAll,
      onSelect: onSelectAll,
    },
  );

  return items;
}
