import {
  useEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react';

interface PopoverProps {
  open: boolean;
  onClose: () => void;
  /**
   * Ref to the trigger button. Needed for (a) click-outside detection (clicks
   * on the trigger shouldn't close + reopen the popover on the same tick), and
   * (b) returning focus to the trigger on close for keyboard users.
   */
  triggerRef: RefObject<HTMLElement | null>;
  /** Horizontal alignment relative to the trigger. Defaults to `end`. */
  align?: 'start' | 'end';
  /** Width in px. Defaults to 240. */
  width?: number;
  children: ReactNode;
}

/**
 * Minimal popover panel. Renders absolute-positioned under its trigger button
 * in the same stacking context — callers wrap the trigger in a
 * `<div className="relative">` so positioning anchors correctly.
 *
 * Closes on ESC and on outside-click. No portal, no focus trap; the first
 * focusable child inside the panel receives focus on open, which is enough
 * for the small Status/Flag dropdown case this was built for.
 */
export function Popover({
  open,
  onClose,
  triggerRef,
  align = 'end',
  width = 240,
  children,
}: PopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  // ESC to close + click-outside to close.
  useEffect(() => {
    if (!open) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        triggerRef.current?.focus();
      }
    };

    const onClick = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      onClose();
    };

    document.addEventListener('keydown', onKey);
    // Use mousedown so the close fires before any click handler on an
    // unrelated element (e.g. another button).
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open, onClose, triggerRef]);

  // Move focus into the panel on open so keyboard users can tab through the
  // controls without pressing Tab-many times from the page root.
  useEffect(() => {
    if (!open || !panelRef.current) return;
    const first = panelRef.current.querySelector<HTMLElement>(
      'input, select, textarea, button, [tabindex]:not([tabindex="-1"])',
    );
    first?.focus();
  }, [open]);

  if (!open) return null;

  const alignClass = align === 'end' ? 'right-0' : 'left-0';

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="false"
      className={`absolute z-20 ${alignClass} mt-2 rounded-lg border border-line bg-bg-elev shadow-lg p-3`}
      style={{ width }}
    >
      {children}
    </div>
  );
}
