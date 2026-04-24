import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { ModalShell, ModalHeader, ModalBody, ModalFooter } from './ModalShell.js';

type ModalSize = 'md' | 'lg' | 'xl';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: ModalSize;
}

const sizeClass: Record<ModalSize, string> = {
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

export function Modal({ open, onClose, title, children, footer, size = 'md' }: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open && typeof dialog.showModal === 'function') {
        dialog.showModal();
      }
    } else if (dialog.open && typeof dialog.close === 'function') {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };

    dialog.addEventListener('cancel', handleCancel);
    return () => dialog.removeEventListener('cancel', handleCancel);
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      className={`rounded-xl p-0 backdrop:bg-black/50 w-full overflow-hidden max-h-[85vh] ${sizeClass[size]}`}
    >
      <div className="flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 shrink-0 bg-white">
          <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="text-gray-400 hover:text-gray-600 transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        <div className="px-6 py-4 overflow-y-auto">{children}</div>

        {footer && (
          <div className="px-6 py-4 border-t border-gray-200 bg-gray-50 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
}

interface ConfirmModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  variant?: 'danger' | 'primary';
  loading?: boolean;
}

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  variant = 'primary',
  loading = false,
}: ConfirmModalProps) {
  const titleId = 'confirm-modal-title';
  return (
    <ModalShell open={open} onClose={onClose} size="sm" labelledBy={titleId}>
      <ModalHeader
        kind={variant === 'danger' ? 'danger' : null}
        title={title}
        titleId={titleId}
      />
      <ModalBody>
        {description && (
          <p className="text-[13px] leading-relaxed text-fg-muted">{description}</p>
        )}
      </ModalBody>
      <ModalFooter
        primaryLabel={confirmLabel}
        onPrimary={onConfirm}
        onCancel={onClose}
        destructive={variant === 'danger'}
        primaryLoading={loading}
      />
    </ModalShell>
  );
}
