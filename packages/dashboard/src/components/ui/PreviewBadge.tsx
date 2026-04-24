interface PreviewBadgeProps {
  /**
   * Target shipping version. Drives the tooltip copy; badge text stays
   * terse ("Preview") regardless so KPI strips don't wrap.
   */
  version?: string;
  /**
   * Override tooltip copy. Defaults to a standard "Sample values — live
   * tracking in v{version}" message.
   */
  title?: string;
}

/**
 * Inline "Preview" chip used to mark KPI cards and chart sections where
 * the displayed values are illustrative rather than backed by real source
 * tracking. Visual language mirrors FeaturePreviewCallout (chip-accent +
 * shipping-version copy) so redesign-era surfaces stay internally
 * consistent.
 */
export function PreviewBadge({ version = '1.1', title }: PreviewBadgeProps) {
  const tooltip =
    title ?? `Sample values shown for layout. Live tracking in v${version}.`;
  return (
    <span className="chip chip-accent shrink-0" title={tooltip}>
      Preview
    </span>
  );
}

/**
 * Inline "Sample data" sub-label paired with PreviewBadge for card
 * sections. Italic, subtle, single line — reads as supplemental caption.
 */
export function PreviewNote({ version = '1.1' }: { version?: string }) {
  return (
    <span className="text-[11px] italic text-fg-subtle">
      Sample data · live tracking in v{version}
    </span>
  );
}
