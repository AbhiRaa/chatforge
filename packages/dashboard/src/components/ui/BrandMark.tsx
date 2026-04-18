import { Flame } from 'lucide-react';

type BrandMarkSize = 'sm' | 'md' | 'lg';

interface BrandMarkProps {
  showWordmark?: boolean;
  size?: BrandMarkSize;
}

const MARK_SIZE: Record<BrandMarkSize, string> = {
  sm: 'w-7 h-7 rounded-lg',
  md: 'w-9 h-9 rounded-xl',
  lg: 'w-12 h-12 rounded-2xl',
};

const FLAME_SIZE: Record<BrandMarkSize, number> = {
  sm: 14,
  md: 18,
  lg: 24,
};

const WORDMARK_SIZE: Record<BrandMarkSize, string> = {
  sm: 'text-lg',
  md: 'text-xl',
  lg: 'text-2xl',
};

export function BrandMark({ showWordmark = true, size = 'md' }: BrandMarkProps) {
  return (
    <div className="flex items-center gap-2.5">
      <div
        className={`relative ${MARK_SIZE[size]} bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 flex items-center justify-center animate-logo-glow shrink-0`}
      >
        <Flame
          size={FLAME_SIZE[size]}
          className="text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.25)] animate-flame-flicker"
          strokeWidth={2.5}
          aria-hidden="true"
        />
        <span className="sr-only">ChatForge</span>
      </div>
      {showWordmark && (
        <div className="flex items-baseline tracking-tight leading-none">
          <span className={`${WORDMARK_SIZE[size]} font-extrabold text-gray-900`}>Chat</span>
          <span
            className={`${WORDMARK_SIZE[size]} font-extrabold bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 bg-clip-text text-transparent animate-gradient-shift`}
          >
            Forge
          </span>
        </div>
      )}
    </div>
  );
}
