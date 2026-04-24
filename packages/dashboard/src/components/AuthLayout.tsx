import type { ReactNode } from 'react';
import { FlameMark, ThemeToggle } from './ui/index.js';

interface AuthLayoutProps {
  /** Form-side H2 title */
  title: string;
  /** Form-side sub-line */
  subtitle?: string;
  /** Form body */
  children: ReactNode;
  /** Footer text shown below the form */
  footer?: ReactNode;
}

/**
 * Two-column auth shell (outside AppShell).
 * - Left panel (lg+): sunken bg, flame mark, sell copy, radial glow.
 * - Right panel: centered 380px form.
 * - Single column on sm.
 */
export function AuthLayout({ title, subtitle, children, footer }: AuthLayoutProps) {
  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-bg">
      <div className="fixed top-4 right-4 z-10">
        <ThemeToggle />
      </div>

      {/* Left — brand panel */}
      <div
        className="hidden lg:flex lg:col-span-7 flex-col justify-between p-10 relative overflow-hidden"
        style={{ background: 'var(--bg-sunken)' }}
      >
        <div className="flex items-center gap-2.5 relative z-10">
          <FlameMark size={36} />
          <span className="text-[15px] font-semibold text-fg">ChatForge</span>
        </div>

        <div className="relative z-10 max-w-md">
          <div className="text-[11.5px] mono uppercase tracking-[0.12em] text-fg-subtle mb-3">
            Forged from your content
          </div>
          <h1 className="text-[36px] leading-[1.1] font-semibold tracking-tight text-fg">
            Your product knowledge, ready to answer.
          </h1>
          <p className="text-[14px] text-fg-muted mt-4">
            Connect your store, upload policies, embed a widget — Forge handles the rest and tells
            you exactly when to step in.
          </p>
          <div className="mt-8 flex items-center gap-3 text-[12px] text-fg-muted">
            <div className="flex -space-x-1">
              {['JP', 'MT', 'PR', 'SD'].map((i) => (
                <span
                  key={i}
                  className="w-6 h-6 rounded-full border border-line bg-bg-elev text-[9.5px] grid place-items-center mono text-fg-muted"
                >
                  {i}
                </span>
              ))}
            </div>
            <span>Trusted by 1,200+ teams</span>
          </div>
        </div>

        {/* Radial glow ornament */}
        <div
          className="absolute right-[-120px] bottom-[-120px] w-[400px] h-[400px] rounded-full pointer-events-none"
          style={{
            background:
              'radial-gradient(closest-side, var(--accent-weak), transparent)',
            opacity: 0.9,
          }}
          aria-hidden
        />

        <div className="text-[11.5px] mono text-fg-subtle relative z-10">
          © 2026 ChatForge · Open source · MIT
        </div>
      </div>

      {/* Right — form panel */}
      <div className="lg:col-span-5 flex items-center justify-center p-8">
        <div className="w-full max-w-[380px]">
          <div className="lg:hidden flex items-center gap-2.5 mb-8">
            <FlameMark size={28} />
            <span className="text-[15px] font-semibold text-fg">ChatForge</span>
          </div>
          <h2 className="text-[24px] font-semibold tracking-tight text-fg">{title}</h2>
          {subtitle && (
            <p className="text-[13.5px] text-fg-muted mt-1">{subtitle}</p>
          )}
          <div className="mt-6">{children}</div>
          {footer && (
            <div className="mt-6 text-[12.5px] text-fg-muted text-center">{footer}</div>
          )}
        </div>
      </div>
    </div>
  );
}
