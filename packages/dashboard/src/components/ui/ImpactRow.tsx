import type { ReactNode } from 'react';

interface ImpactRowProps {
  icon: ReactNode;
  iconBg: string;
  title: string;
  detail: string;
}

export function ImpactRow({ icon, iconBg, title, detail }: ImpactRowProps) {
  return (
    <div className="flex items-start gap-3 px-3 py-2.5">
      <div className={`w-7 h-7 rounded-md ${iconBg} flex items-center justify-center shrink-0`}>
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-sm font-medium text-gray-900">{title}</div>
        <div className="text-xs text-gray-500 mt-0.5">{detail}</div>
      </div>
    </div>
  );
}
