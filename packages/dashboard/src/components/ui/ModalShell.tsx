import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

type ModalSize = 'sm' | 'default' | 'lg' | 'xl';

interface ModalShellProps {
  open: boolean;
  onClose: () => void;
  size?: ModalSize;
  labelledBy?: string;
  style?: CSSProperties;
  children: ReactNode;
}

/**
 * Base modal shell. Handles scrim, escape-to-close, portal mount, and animation.
 * Compose <ModalHeader/>, <ModalBody/>, <ModalFooter/> as children.
 */
export function ModalShell({
  open,
  onClose,
  size = 'default',
  labelledBy,
  style,
  children,
}: ModalShellProps) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  // Diagnostic: log the modal's geometry after render+animation settle so we
  // can compare where each modal actually lands. Remove once centering
  // question on ApiKeysPage is resolved.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      const el = dialogRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      // eslint-disable-next-line no-console
      console.log('[modal-shell]', labelledBy ?? '(no-id)', {
        viewport_w: window.innerWidth,
        left: r.left,
        right: r.right,
        width: r.width,
        center: r.left + r.width / 2,
        cssLeft: cs.left,
        cssTransform: cs.transform,
      });
    }, 250);
    return () => clearTimeout(t);
  }, [open, labelledBy]);

  if (!open) return null;

  const sizeClass =
    size === 'sm' ? 'size-sm' : size === 'lg' ? 'size-lg' : size === 'xl' ? 'size-xl' : '';

  const content = (
    <>
      <div className="modal-scrim" onClick={onClose} aria-hidden />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        className={`modal-shell ${sizeClass}`.trim()}
        style={style}
      >
        <button
          type="button"
          className="modal-close"
          onClick={onClose}
          aria-label="Close"
        >
          <X size={14} />
        </button>
        {children}
      </div>
    </>
  );

  return createPortal(content, document.body);
}

interface ModalHeaderProps {
  icon?: ReactNode;
  kind?: 'accent' | 'danger' | 'success' | null;
  title: string;
  subtitle?: string;
  titleId?: string;
}

export function ModalHeader({ icon, kind, title, subtitle, titleId }: ModalHeaderProps) {
  const kindClass = kind ? kind : '';
  return (
    <div className="modal-head">
      {icon && <div className={`modal-icon ${kindClass}`.trim()}>{icon}</div>}
      <div className="min-w-0 flex-1">
        <h2 id={titleId} className="text-[15px] font-medium leading-tight text-fg truncate">
          {title}
        </h2>
        {subtitle && (
          <p className="text-[12.5px] text-fg-muted mt-1 leading-snug">{subtitle}</p>
        )}
      </div>
    </div>
  );
}

export function ModalBody({ children }: { children: ReactNode }) {
  return <div className="modal-body">{children}</div>;
}

interface ModalFooterProps {
  primaryLabel?: string;
  onPrimary?: () => void;
  onCancel?: () => void;
  cancelLabel?: string;
  destructive?: boolean;
  extra?: ReactNode;
  primaryDisabled?: boolean;
  primaryLoading?: boolean;
}

export function ModalFooter({
  primaryLabel,
  onPrimary,
  onCancel,
  cancelLabel = 'Cancel',
  destructive = false,
  extra,
  primaryDisabled = false,
  primaryLoading = false,
}: ModalFooterProps) {
  const primaryClass = destructive ? 'btn btn-danger' : 'btn btn-primary';
  return (
    <div className={`modal-foot ${extra ? 'modal-foot-split' : ''}`.trim()}>
      {extra ? <div className="flex items-center gap-2">{extra}</div> : null}
      <div className="flex items-center gap-2">
        {onCancel && (
          <button type="button" onClick={onCancel} className="btn btn-ghost">
            {cancelLabel}
          </button>
        )}
        {primaryLabel && (
          <button
            type="button"
            onClick={onPrimary}
            disabled={primaryDisabled || primaryLoading}
            className={primaryClass}
          >
            {primaryLoading ? 'Working…' : primaryLabel}
          </button>
        )}
      </div>
    </div>
  );
}

interface RadioCardProps {
  selected: boolean;
  onClick: () => void;
  title: string;
  subtitle?: string;
  chip?: ReactNode;
}

export function RadioCard({ selected, onClick, title, subtitle, chip }: RadioCardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`radio-card ${selected ? 'is-sel' : ''}`.trim()}
      aria-pressed={selected}
    >
      <span className="dot" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[13.5px] font-medium text-fg truncate">{title}</span>
          {chip}
        </div>
        {subtitle && (
          <div className="text-[12px] text-fg-muted mt-0.5 leading-snug">{subtitle}</div>
        )}
      </div>
    </button>
  );
}

interface CalloutProps {
  kind: 'accent' | 'warn' | 'danger';
  icon?: ReactNode;
  children: ReactNode;
}

export function Callout({ kind, icon, children }: CalloutProps) {
  return (
    <div className={`callout ${kind}`}>
      {icon && <span className="shrink-0 mt-0.5">{icon}</span>}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function useConfirmSlug(expected: string) {
  const [value, setValue] = useState('');
  return { value, setValue, confirmed: value === expected };
}

interface FeaturePreviewCalloutProps {
  version?: string;
  children: ReactNode;
}

/**
 * Honest-disabled preview banner for modals whose backend ships in a later
 * release. Renders an accent-tinted Callout with a "Shipping in v{version}"
 * chip + descriptive copy. Compose inside ModalBody, above the form.
 */
export function FeaturePreviewCallout({
  version = '1.1',
  children,
}: FeaturePreviewCalloutProps) {
  return (
    <div className="mb-4">
      <Callout kind="accent">
        <div className="flex items-start gap-2 flex-wrap">
          <span className="chip chip-accent shrink-0">Shipping in v{version}</span>
          <span className="text-[12.5px] leading-snug">{children}</span>
        </div>
      </Callout>
    </div>
  );
}
