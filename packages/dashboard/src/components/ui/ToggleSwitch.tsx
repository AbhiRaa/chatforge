import type { CSSProperties } from 'react';

interface ToggleSwitchProps {
  on: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
  disabled?: boolean;
}

/**
 * Accessible toggle switch rendered as `<button role="switch">` rather than
 * a hidden checkbox + label. The label pattern caused the invisible sr-only
 * input to be focused on click and Chrome's "scroll focused element into
 * view" behavior jumped the AppShell outlet to the top — making the page
 * look like it flew upwards every time a user flipped a toggle.
 */
export function ToggleSwitch({
  on,
  onChange,
  ariaLabel,
  disabled = false,
}: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => !disabled && onChange(!on)}
      className={`relative inline-block w-9 h-5 rounded-full transition-colors shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-bg-elev ${
        on ? 'bg-accent' : 'bg-bg-sunken border border-line'
      } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
      style={{ ['--tw-ring-color' as string]: 'var(--accent)' } as CSSProperties}
    >
      <span
        className={`absolute top-0.5 w-4 h-4 rounded-full bg-bg-elev border border-line transition-all ${
          on ? 'left-[18px]' : 'left-0.5'
        }`}
      />
    </button>
  );
}
