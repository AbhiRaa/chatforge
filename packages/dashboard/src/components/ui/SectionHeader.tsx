import type { ReactNode } from 'react';

interface SectionHeaderProps {
  kicker: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}

/**
 * Page header matching the pageHeader() helper in ChatForge App v2.html.
 * Kicker (11.5px mono uppercase) + 28px H1 + optional subtitle + right actions.
 * Renders at the top of a page above the content area, with a bottom border.
 */
export function SectionHeader({ kicker, title, subtitle, actions }: SectionHeaderProps) {
  return (
    <div className="-mx-6 -mt-6 mb-6 px-8 pt-8 pb-5 border-b border-line bg-bg-elev">
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div className="min-w-0">
          <div className="text-[11.5px] mono uppercase tracking-wider text-fg-subtle mb-2">
            {kicker}
          </div>
          <h1 className="text-[28px] font-semibold tracking-tight text-fg leading-tight">
            {title}
          </h1>
          {subtitle && (
            <p className="text-[13.5px] text-fg-muted mt-1">{subtitle}</p>
          )}
        </div>
        {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
      </div>
    </div>
  );
}
