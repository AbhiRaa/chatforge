import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { X, CheckCircle2, AlertCircle, Info, AlertTriangle } from 'lucide-react';

type ToastVariant = 'success' | 'error' | 'info' | 'warning';

interface ToastOptions {
  title?: string;
  duration?: number;
  action?: { label: string; onClick: () => void };
}

interface Toast {
  id: string;
  message: string;
  variant: ToastVariant;
  title?: string;
  duration: number;
  action?: { label: string; onClick: () => void };
}

type ToastInput = string | (ToastOptions & { message: string });

interface ToastContextValue {
  addToast: (input: ToastInput, variant: ToastVariant, options?: ToastOptions) => string;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const DEFAULT_DURATION = 4000;
const EXIT_DURATION_MS = 200;

const variantStyles: Record<
  ToastVariant,
  {
    icon: typeof CheckCircle2;
    iconColor: string;
    iconBg: string;
    border: string;
    progress: string;
    action: string;
    role: 'status' | 'alert';
  }
> = {
  success: {
    icon: CheckCircle2,
    iconColor: 'text-success',
    iconBg: 'bg-success-weak',
    border: 'border-l-success',
    progress: 'bg-success',
    action: 'text-success',
    role: 'status',
  },
  error: {
    icon: AlertCircle,
    iconColor: 'text-danger',
    iconBg: 'bg-danger-weak',
    border: 'border-l-danger',
    progress: 'bg-danger',
    action: 'text-danger',
    role: 'alert',
  },
  warning: {
    icon: AlertTriangle,
    iconColor: 'text-warning',
    iconBg: 'bg-warning-weak',
    border: 'border-l-warning',
    progress: 'bg-warning',
    action: 'text-warning',
    role: 'alert',
  },
  info: {
    icon: Info,
    iconColor: 'text-info',
    iconBg: 'bg-info-weak',
    border: 'border-l-info',
    progress: 'bg-info',
    action: 'text-info',
    role: 'status',
  },
};

let toastId = 0;

function normalize(input: ToastInput, options?: ToastOptions): {
  message: string;
  opts: ToastOptions;
} {
  if (typeof input === 'string') {
    return { message: input, opts: options ?? {} };
  }
  const { message, ...rest } = input;
  return { message, opts: { ...rest, ...options } };
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (input: ToastInput, variant: ToastVariant, options?: ToastOptions): string => {
      const id = String(++toastId);
      const { message, opts } = normalize(input, options);
      const duration = opts.duration ?? DEFAULT_DURATION;
      const toast: Toast = {
        id,
        message,
        variant,
        duration,
        ...(opts.title !== undefined ? { title: opts.title } : {}),
        ...(opts.action !== undefined ? { action: opts.action } : {}),
      };
      setToasts((prev) => [...prev, toast]);
      return id;
    },
    [],
  );

  const value = useMemo(() => ({ addToast, dismissToast }), [addToast, dismissToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {createPortal(
        <div
          className="fixed top-4 right-4 z-50 flex flex-col gap-2 pointer-events-none"
          aria-live="polite"
          aria-atomic="false"
        >
          {toasts.map((toast) => (
            <ToastItem key={toast.id} toast={toast} onDismiss={() => dismissToast(toast.id)} />
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const [exiting, setExiting] = useState(false);
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(toast.duration);
  const startedAtRef = useRef(Date.now());
  const timerRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);

  const style = variantStyles[toast.variant];
  const Icon = style.icon;

  const beginExit = useCallback(() => {
    if (exiting) return;
    setExiting(true);
    exitTimerRef.current = window.setTimeout(onDismiss, EXIT_DURATION_MS);
  }, [exiting, onDismiss]);

  useEffect(() => {
    if (paused || exiting) return;
    startedAtRef.current = Date.now();
    timerRef.current = window.setTimeout(() => {
      beginExit();
    }, remainingRef.current);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        remainingRef.current = Math.max(
          0,
          remainingRef.current - (Date.now() - startedAtRef.current),
        );
      }
    };
  }, [paused, exiting, beginExit]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
    };
  }, []);

  return (
    <div
      role={style.role}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={`pointer-events-auto relative bg-bg-elev rounded-xl border border-line border-l-4 ${style.border} cf-toast-shadow min-w-[320px] max-w-[400px] overflow-hidden ${
        exiting ? 'animate-slide-out' : 'animate-slide-in'
      }`}
    >
      <div
        className={`flex gap-3 px-4 py-3 ${
          toast.title || toast.action ? 'items-start' : 'items-center'
        }`}
      >
        <div
          className={`w-8 h-8 rounded-lg ${style.iconBg} flex items-center justify-center shrink-0`}
        >
          <Icon size={16} className={style.iconColor} aria-hidden="true" />
        </div>
        <div className="flex-1 min-w-0">
          {toast.title && (
            <p className="text-sm font-semibold text-fg leading-tight">{toast.title}</p>
          )}
          <p
            className={`text-sm text-fg-muted leading-snug ${
              toast.title ? 'mt-0.5' : ''
            } whitespace-pre-wrap break-words`}
          >
            {toast.message}
          </p>
          {toast.action && (
            <button
              type="button"
              onClick={() => {
                toast.action!.onClick();
                beginExit();
              }}
              className={`mt-2 text-sm font-medium ${style.action} hover:underline underline-offset-2`}
            >
              {toast.action.label}
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={beginExit}
          aria-label="Dismiss notification"
          className={`p-1 rounded-md text-fg-subtle hover:text-fg hover:bg-bg-sunken transition-colors shrink-0 ${
            toast.title || toast.action ? '-mt-0.5' : ''
          }`}
        >
          <X size={14} />
        </button>
      </div>
      <div
        className={`absolute bottom-0 left-0 right-0 h-0.5 ${style.progress} opacity-60 animate-toast-progress`}
        style={{
          animationDuration: `${toast.duration}ms`,
          animationPlayState: paused || exiting ? 'paused' : 'running',
        }}
        aria-hidden="true"
      />
    </div>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }

  const toast = useMemo(
    () => ({
      success: (input: ToastInput, options?: ToastOptions) =>
        context.addToast(input, 'success', options),
      error: (input: ToastInput, options?: ToastOptions) =>
        context.addToast(input, 'error', options),
      warning: (input: ToastInput, options?: ToastOptions) =>
        context.addToast(input, 'warning', options),
      info: (input: ToastInput, options?: ToastOptions) =>
        context.addToast(input, 'info', options),
      dismiss: (id: string) => context.dismissToast(id),
    }),
    [context],
  );

  return { toast };
}
