import React from 'react';
import { AlertBox, Button, Modal, inputCls } from './ui';

export function LinkModal({ info, onClose, onToast }) {
  if (!info) return null;
  const copy = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(info.link).then(
        () => onToast('Link copied. Open it in a private window to test.'),
        () => window.prompt('Copy this link:', info.link)
      );
    } else {
      window.prompt('Copy this link:', info.link);
    }
  };
  return (
    <Modal open={!!info} onClose={onClose} title={info.title}>
      <AlertBox kind="info" title="Development mode">
        No email provider is configured, so the message was printed in the server console instead of
        being sent. Use this link to continue:
      </AlertBox>
      <input
        className={inputCls(false)}
        readOnly
        value={info.link}
        onFocus={e => e.target.select()}
        aria-label="Link"
      />
      <div className="flex justify-end gap-3">
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
        <Button onClick={copy}>Copy link</Button>
      </div>
    </Modal>
  );
}
