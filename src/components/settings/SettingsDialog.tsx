import { useId } from 'react';
import { createPortal } from 'react-dom';
import { DialogCloseButton, ModalDialog } from '../ui/ModalDialog';
import { SettingsPage } from './SettingsPage';

export function SettingsDialog({ onClose, initialSection, permissionRunId }: {
  onClose: () => void;
  initialSection?: string;
  permissionRunId?: string;
}) {
  const title = useId();
  return createPortal(
    <ModalDialog className="qd-settings-dialog" aria-labelledby={title} dismissOnBackdrop onDismiss={onClose}
      fallbackFocus=".qd-product-brand" initialFocus=".qd-settings-tabs [aria-selected=true]"
      onKeyDown={event => {
        if (event.key === 'Escape' && event.currentTarget.querySelector('[role="dialog"]')) event.preventDefault();
      }}>
      <DialogCloseButton label="关闭我的设置" className="qd-icon-btn qd-settings-close" onClick={onClose} />
      <SettingsPage titleId={title} initialSection={initialSection} permissionRunId={permissionRunId}/>
    </ModalDialog>, document.body);
}
