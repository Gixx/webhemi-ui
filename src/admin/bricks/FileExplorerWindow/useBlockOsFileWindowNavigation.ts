import { useEffect } from 'react';
import { dataTransferHasOsFiles, isExplorerInternalDrag } from './explorerDnd';

export const MEDIA_UPLOAD_DROPZONE_ATTR = 'data-media-upload-dropzone';

/**
 * While OS files are dragged over the admin UI:
 * - cursor is “no” (`dropEffect = none`) unless over a media upload dropzone
 * - drop outside a dropzone is cancelled so the browser does not navigate
 */
export function useBlockOsFileWindowNavigation(): void {
  useEffect(() => {
    const isOsFileDrag = (event: DragEvent) =>
      dataTransferHasOsFiles(event.dataTransfer) && !isExplorerInternalDrag();

    const inMediaDropzone = (event: DragEvent) => {
      const node = event.target;
      if (!(node instanceof Element)) {
        return false;
      }
      return Boolean(node.closest(`[${MEDIA_UPLOAD_DROPZONE_ATTR}="true"]`));
    };

    const onDragOver = (event: DragEvent) => {
      if (!isOsFileDrag(event)) {
        return;
      }
      event.preventDefault();
      try {
        if (event.dataTransfer) {
          event.dataTransfer.dropEffect = inMediaDropzone(event) ? 'copy' : 'none';
        }
      } catch {
        // ignore
      }
    };

    const onDrop = (event: DragEvent) => {
      if (!isOsFileDrag(event)) {
        return;
      }
      if (!inMediaDropzone(event)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    window.addEventListener('dragover', onDragOver, true);
    window.addEventListener('drop', onDrop, true);
    return () => {
      window.removeEventListener('dragover', onDragOver, true);
      window.removeEventListener('drop', onDrop, true);
    };
  }, []);
}
