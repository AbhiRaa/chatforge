import type { ReactNode } from 'react';
import { AlertTriangle, DoorOpen, PhoneCall, Tag as TagIcon, ShoppingBag } from 'lucide-react';

interface TagMeta {
  label: string;
  icon: ReactNode;
  className: string;
}

const TAG_META: Record<string, TagMeta> = {
  bulk_inquiry: {
    label: 'Bulk inquiry',
    icon: <ShoppingBag size={10} />,
    className: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  exit_intent: {
    label: 'Exit intent',
    icon: <DoorOpen size={10} />,
    className: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  handoff_requested: {
    label: 'Handoff requested',
    icon: <PhoneCall size={10} />,
    className: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  out_of_stock: {
    label: 'Out of stock',
    icon: <AlertTriangle size={10} />,
    className: 'bg-red-50 text-red-700 border-red-200',
  },
};

const FALLBACK: TagMeta = {
  label: '',
  icon: <TagIcon size={10} />,
  className: 'bg-gray-50 text-gray-700 border-gray-200',
};

function prettify(raw: string): string {
  return raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function getTagMeta(raw: string): TagMeta {
  const meta = TAG_META[raw];
  if (meta) return meta;
  return { ...FALLBACK, label: prettify(raw) };
}

export function TagPill({ tag, size = 'sm' }: { tag: string; size?: 'xs' | 'sm' }) {
  const meta = getTagMeta(tag);
  const sizeCls =
    size === 'xs' ? 'text-[10px] px-1.5 py-0.5 gap-1' : 'text-[11px] px-2 py-0.5 gap-1';
  return (
    <span
      className={`inline-flex items-center rounded-full border font-medium ${meta.className} ${sizeCls}`}
    >
      {meta.icon}
      {meta.label}
    </span>
  );
}
