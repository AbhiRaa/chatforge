import { AlertCircle, CheckCircle2, Info, AlertTriangle, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export type AlertVariant = 'error' | 'success' | 'info' | 'warning';

interface AlertProps {
  variant?: AlertVariant;
  title?: string;
  icon?: LucideIcon | null;
  children: ReactNode;
  className?: string;
}

const STYLES: Record<AlertVariant, { wrap: string; icon: string; defaultIcon: LucideIcon }> = {
  error: {
    wrap: 'bg-red-50 border-red-200 text-red-800 dark:bg-red-950/40 dark:border-red-900 dark:text-red-200',
    icon: 'text-red-600 dark:text-red-400',
    defaultIcon: AlertCircle,
  },
  success: {
    wrap: 'bg-green-50 border-green-200 text-green-800 dark:bg-green-950/40 dark:border-green-900 dark:text-green-200',
    icon: 'text-green-600 dark:text-green-400',
    defaultIcon: CheckCircle2,
  },
  info: {
    wrap: 'bg-blue-50 border-blue-200 text-blue-800 dark:bg-blue-950/40 dark:border-blue-900 dark:text-blue-200',
    icon: 'text-blue-600 dark:text-blue-400',
    defaultIcon: Info,
  },
  warning: {
    wrap: 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-900 dark:text-amber-200',
    icon: 'text-amber-600 dark:text-amber-400',
    defaultIcon: AlertTriangle,
  },
};

export function Alert({
  variant = 'info',
  title,
  icon,
  children,
  className = '',
}: AlertProps) {
  const style = STYLES[variant];
  const Icon = icon === null ? null : (icon ?? style.defaultIcon);

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={`rounded-lg border p-3 flex items-start gap-2 text-sm ${style.wrap} ${className}`}
    >
      {Icon && <Icon size={16} className={`shrink-0 mt-0.5 ${style.icon}`} aria-hidden="true" />}
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium">{title}</p>}
        <div className={title ? 'mt-0.5' : ''}>{children}</div>
      </div>
    </div>
  );
}
