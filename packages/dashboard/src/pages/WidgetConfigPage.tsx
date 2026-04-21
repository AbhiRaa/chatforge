import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, useEffect } from 'react';
import {
  Copy,
  Check,
  GripVertical,
  X,
  MessageSquare,
  ExternalLink,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  ConfirmModal,
  useToast,
  SectionHeader,
  SegmentedControl,
} from '../components/ui/index.js';

type DarkMode = 'auto' | 'light' | 'dark';

interface WidgetConfig {
  botName?: string;
  headerTitle?: string;
  companyName?: string;
  darkMode?: DarkMode;
  theme?: {
    primaryColor?: string;
    secondaryColor?: string;
    fontFamily?: string;
    borderRadius?: string;
  };
  avatar?: string;
  welcomeMessage?: string;
  quickActions?: string[];
  proactiveTrigger?: {
    message: string;
    delayMs: number;
  };
  showPoweredBy?: boolean;
  handoff?: {
    enabled?: boolean;
    whatsappNumber?: string;
    message?: string;
    buttonText?: string;
  };
}

interface ApiKeyRecord {
  id: string;
  type: 'publishable' | 'secret';
  keyPrefix: string;
  label: string;
  createdAt: string;
}

const DEFAULTS = {
  botName: '',
  headerTitle: '',
  companyName: '',
  darkMode: 'auto' as DarkMode,
  theme: {
    // Match widget.service.ts defaults so an unsaved tenant's dashboard
    // preview and embedded widget show the same palette.
    primaryColor: '#009688',
    secondaryColor: '#f5f7fa',
    fontFamily: 'inherit',
    borderRadius: '14px',
  },
  welcomeMessage: 'Hi! How can I help you today?',
  quickActions: [] as string[],
  showPoweredBy: false,
} satisfies WidgetConfig;

const PRIMARY_PRESETS = [
  '#009688',
  '#4F46E5',
  '#0EA5E9',
  '#10B981',
  '#EC4899',
  '#111827',
];

const SECONDARY_PRESETS = [
  '#F3F4F6',
  '#F5F7FA',
  '#FEF3C7',
  '#DBEAFE',
  '#DCFCE7',
  '#FCE7F3',
];

const FONT_OPTIONS: Array<{ label: string; value: string }> = [
  { label: 'System Default', value: 'inherit' },
  { label: 'Geist', value: 'Geist, sans-serif' },
  { label: 'Inter', value: 'Inter, sans-serif' },
  { label: 'SF Pro', value: "'SF Pro Display', -apple-system, sans-serif" },
];

const RADIUS_OPTIONS: Array<{ label: string; value: string }> = [
  { label: 'Sharp (4px)', value: '4px' },
  { label: 'Subtle (8px)', value: '8px' },
  { label: 'Rounded (12px)', value: '12px' },
  { label: 'Soft (14px)', value: '14px' },
  { label: 'More Rounded (16px)', value: '16px' },
  { label: 'Pill (24px)', value: '24px' },
];

const DELAY_OPTIONS: Array<{ label: string; value: number }> = [
  { label: '5s', value: 5000 },
  { label: '10s', value: 10000 },
  { label: '30s', value: 30000 },
  { label: '1 min', value: 60000 },
];

const WELCOME_MAX = 200;
const HANDOFF_MESSAGE_MAX = 500;
const HANDOFF_BUTTON_MAX = 30;
const DEFAULT_HANDOFF_MESSAGE =
  'Would you like to continue this conversation on WhatsApp? Our team is available to help.';
const DEFAULT_HANDOFF_BUTTON_TEXT = 'Chat on WhatsApp';

const MODE_OPTS = [
  { id: 'light' as DarkMode, label: 'Light' },
  { id: 'auto' as DarkMode, label: 'Auto' },
  { id: 'dark' as DarkMode, label: 'Dark' },
] as const;

function mergeWithDefaults(config: WidgetConfig | undefined): WidgetConfig {
  if (!config) return { ...DEFAULTS, theme: { ...DEFAULTS.theme } };
  return {
    ...DEFAULTS,
    ...config,
    theme: { ...DEFAULTS.theme, ...(config.theme ?? {}) },
  };
}

// Collapse ephemeral/empty fields so the on-load baseline matches the
// `handleSave` payload shape. Prevents false-positive "dirty" flags when
// the only difference between form and config is e.g. an empty
// `proactiveTrigger` stub or a blank `headerTitle: ''` vs server-side
// `undefined`.
function normalizeForCompare(
  cfg: WidgetConfig,
  proactiveOn: boolean,
): WidgetConfig {
  const out: WidgetConfig = { ...cfg };
  if (!proactiveOn || !out.proactiveTrigger?.message?.trim()) {
    delete out.proactiveTrigger;
  }
  // Empty-string fields round-trip as undefined through the server, so
  // normalize both sides to the same "absent" representation.
  if (!out.botName?.trim()) delete out.botName;
  if (!out.headerTitle?.trim()) delete out.headerTitle;
  if (!out.companyName?.trim()) delete out.companyName;
  if (!out.avatar?.trim()) delete out.avatar;
  if (!out.welcomeMessage?.trim()) delete out.welcomeMessage;
  if (out.handoff) {
    const h = { ...out.handoff };
    if (!h.whatsappNumber?.trim()) delete h.whatsappNumber;
    if (!h.message?.trim()) delete h.message;
    if (!h.buttonText?.trim()) delete h.buttonText;
    const hasAny = h.enabled !== undefined || h.whatsappNumber || h.message || h.buttonText;
    if (hasAny) out.handoff = h;
    else delete out.handoff;
  }
  return out;
}

export function WidgetConfigPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: config, isLoading, isError, error, refetch } = useQuery<WidgetConfig>({
    queryKey: ['widget-config'],
    queryFn: () => api.get('/admin/widget-config').then((r) => r.data),
  });

  const { data: apiKeys } = useQuery<ApiKeyRecord[]>({
    queryKey: ['api-keys'],
    queryFn: () => api.get('/admin/api-keys').then((r) => r.data),
  });

  const [form, setForm] = useState<WidgetConfig>({});
  const [quickActionInput, setQuickActionInput] = useState('');
  const [proactiveEnabled, setProactiveEnabled] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [embedCopied, setEmbedCopied] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  useEffect(() => {
    if (config) {
      // Merge server config over defaults so nested objects (theme,
      // handoff) are fully populated and subsequent saves never drop
      // unmodified sections from the payload.
      setForm(mergeWithDefaults(config));
      setProactiveEnabled(Boolean(config.proactiveTrigger?.message));
    }
  }, [config]);

  const saveMutation = useMutation({
    mutationFn: (data: WidgetConfig) => api.put('/admin/widget-config', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['widget-config'] });
      toast.success('Widget configuration saved');
      try {
        const bc = new BroadcastChannel('chatforge-config');
        bc.postMessage({ type: 'config-updated', at: Date.now() });
        bc.close();
      } catch {
        // BroadcastChannel unsupported — silent no-op
      }
    },
    onError: () => {
      toast.error('Failed to save widget configuration');
    },
  });

  const isDirty = useMemo(() => {
    if (!config) return false;
    const baseline = normalizeForCompare(
      mergeWithDefaults(config),
      Boolean(config.proactiveTrigger?.message?.trim()),
    );
    const current = normalizeForCompare(form, proactiveEnabled);
    return JSON.stringify(current) !== JSON.stringify(baseline);
  }, [form, config, proactiveEnabled]);

  const handleSave = () => {
    const payload: WidgetConfig = { ...form };
    if (!proactiveEnabled || !payload.proactiveTrigger?.message?.trim()) {
      delete payload.proactiveTrigger;
    }
    saveMutation.mutate(payload);
  };

  const handleReset = () => {
    setForm({ ...DEFAULTS, theme: { ...DEFAULTS.theme } });
    setProactiveEnabled(false);
    setShowResetConfirm(false);
  };

  const updateTheme = (patch: Partial<NonNullable<WidgetConfig['theme']>>) => {
    setForm((f) => ({ ...f, theme: { ...f.theme, ...patch } }));
  };

  const reorderQuickActions = (from: number, to: number) => {
    const list = [...(form.quickActions ?? [])];
    if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return;
    const [moved] = list.splice(from, 1);
    if (moved === undefined) return;
    list.splice(to, 0, moved);
    setForm({ ...form, quickActions: list });
  };

  if (isLoading) {
    return (
      <div className="cf-page px-8 py-6">
        <div className="animate-pulse h-96 bg-bg-sunken rounded-lg" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="cf-page">
        <SectionHeader kicker="Appearance" title="Widget Configuration" />
        <div className="px-8 py-6">
          <ErrorBanner
            message={(error as Error)?.message ?? 'Something went wrong'}
            onRetry={() => refetch()}
          />
        </div>
      </div>
    );
  }

  const primaryColor = form.theme?.primaryColor ?? DEFAULTS.theme.primaryColor;
  const secondaryColor = form.theme?.secondaryColor ?? DEFAULTS.theme.secondaryColor;
  const fontFamily = form.theme?.fontFamily ?? DEFAULTS.theme.fontFamily;
  const borderRadius = form.theme?.borderRadius ?? DEFAULTS.theme.borderRadius;
  const botDisplayName = form.botName?.trim() || form.companyName?.trim() || 'Assistant';
  const headerName = form.headerTitle?.trim() || botDisplayName;
  const welcome = form.welcomeMessage ?? DEFAULTS.welcomeMessage;
  const showPoweredBy = form.showPoweredBy === true;
  const handoffEnabled = form.handoff?.enabled === true;
  const handoffMessageValue = form.handoff?.message ?? '';
  const handoffButtonValue = form.handoff?.buttonText ?? '';
  // wa.me URL with digits-only number; undefined when no number is set
  // (button doesn't render). Preview and real widget use identical URL
  // construction (see packages/widget/src/ui/message-list.ts buildWaUrl).
  const handoffWaUrl = form.handoff?.whatsappNumber
    ? `https://wa.me/${form.handoff.whatsappNumber.replace(/[^\d]/g, '')}`
    : undefined;
  const publishableKey = apiKeys?.find((k) => k.type === 'publishable');
  const mode: DarkMode = form.darkMode ?? 'auto';
  // Preview light/dark rendering is driven purely by the `darkMode` form
  // field (same as main). The preview subtree is wrapped in
  // `.theme-light-scope` so a dark *dashboard* never forces the preview
  // into its own dark palette — the tenant's choice is the source of truth.
  const isDark = form.darkMode === 'dark';

  return (
    <div className="cf-page">
      <SectionHeader
        kicker="Appearance"
        title="Widget Configuration"
        subtitle="Tune how your assistant looks and behaves on your site"
        actions={
          <>
            {isDirty && (
              <span className="hidden md:inline-flex items-center gap-1.5 text-[11.5px] mono text-accent-ink">
                <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                Unsaved
              </span>
            )}
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setShowResetConfirm(true)}
            >
              Revert
            </button>
            <button
              type="button"
              className="btn btn-accent"
              onClick={handleSave}
              disabled={!isDirty || saveMutation.isPending}
            >
              {saveMutation.isPending ? 'Saving…' : 'Save changes'}
            </button>
          </>
        }
      />

      <div className="px-8 py-6 grid grid-cols-12 gap-6">
        {/* Left column: forms */}
        <div className="col-span-12 lg:col-span-7 space-y-4">
          {/* Branding */}
          <section className="cf-card p-6">
            <div className="lbl mb-4">Branding</div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-[12.5px] text-fg-muted">Bot Name</label>
                <input
                  className="input mt-1"
                  value={form.botName ?? ''}
                  onChange={(e) => setForm({ ...form, botName: e.target.value })}
                  placeholder="Assistant"
                  maxLength={60}
                />
              </div>
              <div>
                <label className="text-[12.5px] text-fg-muted">Brand Name</label>
                <input
                  className="input mt-1"
                  value={form.companyName ?? ''}
                  onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                  placeholder="Your Brand"
                />
              </div>
              <div className="col-span-2">
                <label className="text-[12.5px] text-fg-muted">Header Title</label>
                <input
                  className="input mt-1"
                  value={form.headerTitle ?? ''}
                  onChange={(e) => setForm({ ...form, headerTitle: e.target.value })}
                  placeholder="Leave blank to use Bot Name"
                  maxLength={60}
                />
                <div className="text-[11.5px] text-fg-subtle mt-1">
                  Shown in the widget header. Override if you want a different title
                  than the bot&rsquo;s name (e.g. &ldquo;Support&rdquo;).
                </div>
              </div>
              <div className="col-span-2">
                <div className="flex items-center justify-between">
                  <label className="text-[12.5px] text-fg-muted">Welcome Message</label>
                  <span
                    className={`text-[11px] mono ${
                      welcome.length > WELCOME_MAX
                        ? 'text-[color:var(--warning)]'
                        : 'text-fg-subtle'
                    }`}
                  >
                    {welcome.length} / {WELCOME_MAX}
                  </span>
                </div>
                <textarea
                  rows={2}
                  className="input mt-1"
                  value={welcome}
                  onChange={(e) =>
                    setForm({ ...form, welcomeMessage: e.target.value })
                  }
                />
              </div>
            </div>
          </section>

          {/* Appearance */}
          <section className="cf-card p-6">
            <div className="lbl mb-4">Appearance</div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-[12.5px] text-fg-muted">Primary Color</label>
                <div className="flex gap-1.5 mt-1 items-center">
                  {PRIMARY_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => updateTheme({ primaryColor: c })}
                      className={`w-8 h-8 rounded-md border border-line ${
                        primaryColor.toLowerCase() === c.toLowerCase()
                          ? 'ring-2 ring-offset-2 ring-offset-bg-elev'
                          : ''
                      }`}
                      style={
                        {
                          background: c,
                          ['--tw-ring-color' as string]: 'var(--accent)',
                        } as React.CSSProperties
                      }
                      aria-label={`Use ${c}`}
                    />
                  ))}
                  <input
                    type="color"
                    value={primaryColor}
                    onChange={(e) => updateTheme({ primaryColor: e.target.value })}
                    className="w-8 h-8 rounded-md border border-line cursor-pointer bg-transparent"
                    aria-label="Custom primary color"
                    title="Custom color"
                  />
                </div>
              </div>
              <div>
                <label className="text-[12.5px] text-fg-muted">Dark Mode</label>
                <div className="mt-1">
                  <SegmentedControl
                    options={MODE_OPTS}
                    value={mode}
                    onChange={(v) => setForm({ ...form, darkMode: v })}
                  />
                </div>
              </div>
              <div>
                <label className="text-[12.5px] text-fg-muted">Font Family</label>
                <select
                  className="input mt-1"
                  value={fontFamily}
                  onChange={(e) => updateTheme({ fontFamily: e.target.value })}
                >
                  {FONT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[12.5px] text-fg-muted">Border Radius</label>
                <select
                  className="input mt-1"
                  value={borderRadius}
                  onChange={(e) => updateTheme({ borderRadius: e.target.value })}
                >
                  {RADIUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-2">
                <label className="text-[12.5px] text-fg-muted">Avatar URL</label>
                <div className="mt-1 flex items-center gap-3">
                  <AvatarThumb
                    url={form.avatar}
                    primaryColor={primaryColor}
                    fallback={botDisplayName}
                  />
                  <input
                    className="input flex-1"
                    value={form.avatar ?? ''}
                    onChange={(e) => setForm({ ...form, avatar: e.target.value })}
                    placeholder="https://…"
                  />
                  {form.avatar && (
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, avatar: '' })}
                      className="text-fg-subtle hover:text-[color:var(--danger)] shrink-0"
                      aria-label="Clear avatar"
                      title="Clear avatar"
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
              </div>
              <div className="col-span-2">
                <label className="text-[12.5px] text-fg-muted">Secondary Color</label>
                <div className="mt-1 flex gap-1.5 items-center">
                  {SECONDARY_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => updateTheme({ secondaryColor: c })}
                      className={`w-8 h-8 rounded-md border border-line ${
                        secondaryColor.toLowerCase() === c.toLowerCase()
                          ? 'ring-2 ring-offset-2 ring-offset-bg-elev'
                          : ''
                      }`}
                      style={
                        {
                          background: c,
                          ['--tw-ring-color' as string]: 'var(--accent)',
                        } as React.CSSProperties
                      }
                      aria-label={`Use ${c}`}
                    />
                  ))}
                  <input
                    type="color"
                    value={secondaryColor}
                    onChange={(e) => updateTheme({ secondaryColor: e.target.value })}
                    className="w-8 h-8 rounded-md border border-line cursor-pointer bg-transparent"
                    aria-label="Custom secondary color"
                    title="Custom color"
                  />
                  <input
                    className="input mono flex-1"
                    value={secondaryColor}
                    onChange={(e) => updateTheme({ secondaryColor: e.target.value })}
                    placeholder="#f5f7fa"
                    spellCheck={false}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Quick Actions */}
          <section className="cf-card p-6">
            <div className="lbl mb-4">Quick Actions</div>
            <ul className="space-y-2">
              {(form.quickActions ?? []).map((action, i) => (
                <li
                  key={`${action}-${i}`}
                  draggable
                  onDragStart={() => setDragIndex(i)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIndex !== null) reorderQuickActions(dragIndex, i);
                    setDragIndex(null);
                  }}
                  onDragEnd={() => setDragIndex(null)}
                  className={`flex items-center gap-2 border border-line rounded-md px-3 py-2 bg-bg-elev ${
                    dragIndex === i ? 'opacity-50' : ''
                  }`}
                >
                  <GripVertical size={14} className="text-fg-subtle cursor-grab" />
                  <span className="text-fg-subtle mono text-[11px] shrink-0">{i + 1}.</span>
                  <input
                    className="flex-1 bg-transparent text-[13px] outline-none text-fg"
                    value={action}
                    onChange={(e) => {
                      const list = [...(form.quickActions ?? [])];
                      list[i] = e.target.value;
                      setForm({ ...form, quickActions: list });
                    }}
                  />
                  {i < 3 && (
                    <span className="chip chip-accent text-[10px]">shown</span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        quickActions: form.quickActions?.filter((_, j) => j !== i),
                      })
                    }
                    className="text-fg-subtle hover:text-danger"
                    aria-label={`Remove ${action}`}
                  >
                    <X size={14} />
                  </button>
                </li>
              ))}
              {(form.quickActions ?? []).length === 0 && (
                <li className="text-[12.5px] text-fg-subtle italic">No quick actions yet.</li>
              )}
            </ul>
            <div className="mt-3 flex gap-2">
              <input
                className="input flex-1"
                value={quickActionInput}
                onChange={(e) => setQuickActionInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && quickActionInput.trim()) {
                    e.preventDefault();
                    setForm({
                      ...form,
                      quickActions: [
                        ...(form.quickActions ?? []),
                        quickActionInput.trim(),
                      ],
                    });
                    setQuickActionInput('');
                  }
                }}
                placeholder="Type and press Enter to add"
              />
              <button
                type="button"
                className="btn btn-ghost"
                disabled={!quickActionInput.trim()}
                onClick={() => {
                  if (!quickActionInput.trim()) return;
                  setForm({
                    ...form,
                    quickActions: [...(form.quickActions ?? []), quickActionInput.trim()],
                  });
                  setQuickActionInput('');
                }}
              >
                + Add
              </button>
            </div>
          </section>

          {/* Proactive Message */}
          <section className="cf-card p-6">
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="lbl">Proactive Message</div>
                <div className="text-[13px] mt-1 text-fg-muted">
                  Open the widget after a delay with a custom message
                </div>
              </div>
              <ToggleSwitch
                on={proactiveEnabled}
                ariaLabel="Enable proactive message"
                onChange={(enabled) => {
                  setProactiveEnabled(enabled);
                  if (enabled && !form.proactiveTrigger) {
                    setForm({
                      ...form,
                      proactiveTrigger: { message: '', delayMs: 5000 },
                    });
                  }
                }}
              />
            </div>
            <div className={proactiveEnabled ? '' : 'opacity-50 pointer-events-none'}>
              <input
                className="input"
                value={form.proactiveTrigger?.message ?? ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    proactiveTrigger: {
                      message: e.target.value,
                      delayMs: form.proactiveTrigger?.delayMs ?? 5000,
                    },
                  })
                }
                placeholder="Need help finding something? I'm right here."
              />
              <div className="mt-2 flex items-center gap-2">
                <span className="text-[11.5px] text-fg-subtle">Delay</span>
                <select
                  className="input max-w-[120px]"
                  value={form.proactiveTrigger?.delayMs ?? 5000}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      proactiveTrigger: {
                        message: form.proactiveTrigger?.message ?? '',
                        delayMs: Number(e.target.value),
                      },
                    })
                  }
                >
                  {DELAY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* WhatsApp Handoff */}
          <section className="cf-card p-6">
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="lbl">WhatsApp Handoff</div>
                <div className="text-[13px] mt-1 text-fg-muted">
                  Offer visitors to continue with your human team on WhatsApp
                  when the bot hits its limits.
                </div>
              </div>
              <ToggleSwitch
                on={handoffEnabled}
                ariaLabel="Enable WhatsApp handoff"
                onChange={(enabled) =>
                  setForm({
                    ...form,
                    handoff: { ...(form.handoff ?? {}), enabled },
                  })
                }
              />
            </div>
            <div
              className={`space-y-3 ${handoffEnabled ? '' : 'opacity-50 pointer-events-none'}`}
            >
              <div>
                <label className="text-[12.5px] text-fg-muted">
                  WhatsApp Business Number
                </label>
                <input
                  className="input mono mt-1"
                  value={form.handoff?.whatsappNumber ?? ''}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      handoff: {
                        ...(form.handoff ?? {}),
                        whatsappNumber: e.target.value,
                      },
                    })
                  }
                  placeholder="+91xxxxxxxxxx"
                />
                <div className="text-[11.5px] text-fg-subtle mt-1">
                  International format preferred (E.164): + followed by country
                  code and number.
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-[12.5px] text-fg-muted">
                    Handoff offer message
                  </label>
                  <span
                    className={`text-[11px] mono ${
                      handoffMessageValue.length > HANDOFF_MESSAGE_MAX
                        ? 'text-[color:var(--warning)]'
                        : 'text-fg-subtle'
                    }`}
                  >
                    {handoffMessageValue.length} / {HANDOFF_MESSAGE_MAX}
                  </span>
                </div>
                <textarea
                  rows={3}
                  className="input mt-1"
                  maxLength={HANDOFF_MESSAGE_MAX}
                  value={handoffMessageValue}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      handoff: { ...(form.handoff ?? {}), message: e.target.value },
                    })
                  }
                  placeholder={DEFAULT_HANDOFF_MESSAGE}
                />
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-[12.5px] text-fg-muted">Button text</label>
                  <span
                    className={`text-[11px] mono ${
                      handoffButtonValue.length > HANDOFF_BUTTON_MAX
                        ? 'text-[color:var(--warning)]'
                        : 'text-fg-subtle'
                    }`}
                  >
                    {handoffButtonValue.length} / {HANDOFF_BUTTON_MAX}
                  </span>
                </div>
                <input
                  className="input mt-1"
                  maxLength={HANDOFF_BUTTON_MAX}
                  value={handoffButtonValue}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      handoff: {
                        ...(form.handoff ?? {}),
                        buttonText: e.target.value,
                      },
                    })
                  }
                  placeholder={DEFAULT_HANDOFF_BUTTON_TEXT}
                />
              </div>
            </div>
          </section>

          {/* Attribution */}
          <section className="cf-card p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="lbl">Attribution</div>
                <div className="text-[13px] mt-1 text-fg-muted">
                  Show &ldquo;Powered by ChatForge&rdquo; in the widget footer.
                </div>
                <div className="text-[11.5px] text-fg-subtle mt-1">
                  Off by default for full white-label. Enable if you want to
                  credit ChatForge in your widget.
                </div>
              </div>
              <ToggleSwitch
                on={showPoweredBy}
                ariaLabel="Show Powered by ChatForge attribution"
                onChange={(enabled) => setForm({ ...form, showPoweredBy: enabled })}
              />
            </div>
          </section>

          {/* Embed snippet */}
          <section className="cf-card p-6">
            <div className="lbl mb-3">Embed Snippet</div>
            {publishableKey ? (
              <EmbedSnippet
                publishableKeyPrefix={publishableKey.keyPrefix}
                copied={embedCopied}
                onCopy={async (snippet) => {
                  await navigator.clipboard.writeText(snippet);
                  setEmbedCopied(true);
                  toast.success('Embed code copied');
                  setTimeout(() => setEmbedCopied(false), 2000);
                }}
              />
            ) : (
              <div className="text-[13px] text-fg-muted rounded-lg border border-line bg-bg-sunken px-3 py-2.5">
                No publishable key yet.{' '}
                <Link
                  to="/api-keys"
                  className="text-accent-ink hover:underline inline-flex items-center gap-1"
                >
                  Create one <ExternalLink size={12} />
                </Link>{' '}
                to generate the embed code.
              </div>
            )}
          </section>
        </div>

        {/* Right column: live preview.
            `lg:sticky lg:top-6 lg:self-start` must be on the SAME element —
            sticky's containing block is the grid row (which IS tall because
            of the left column); `self-start` prevents the grid from
            stretching this column to match, so the sticky element can slide
            with the scroll. `.theme-light-scope` forces the Tailwind gray
            tokens to light-mode values inside the preview subtree so the
            preview always renders on a neutral canvas regardless of the
            dashboard's own theme — the preview's own light/dark switches
            are driven by `form.darkMode` via the `isDark` flag. */}
        <div className="col-span-12 lg:col-span-5 lg:sticky lg:top-6 lg:self-start theme-light-scope">
          <div className="lbl mb-2">Live Preview</div>
          <WidgetPreview
            form={form}
            primaryColor={primaryColor}
            secondaryColor={secondaryColor}
            fontFamily={fontFamily}
            borderRadius={borderRadius}
            headerName={headerName}
            botDisplayName={botDisplayName}
            welcome={welcome}
            showPoweredBy={showPoweredBy}
            handoffEnabled={handoffEnabled}
            handoffButtonText={handoffButtonValue.trim()}
            handoffWaUrl={handoffWaUrl}
            proactiveEnabled={proactiveEnabled}
            isDark={isDark}
          />
          <p className="text-[11.5px] text-fg-subtle mt-3 text-center">
            Preview is approximate. Test on a real page for final fidelity.
          </p>
        </div>
      </div>

      <ConfirmModal
        open={showResetConfirm}
        onClose={() => setShowResetConfirm(false)}
        onConfirm={handleReset}
        title="Reset to defaults"
        description="Discard current values and load defaults? You'll still need to click Save to persist."
        confirmLabel="Reset"
      />
    </div>
  );
}

/**
 * WhatsApp brand glyph. Same path as the widget runtime's `ICON_WHATSAPP`
 * (see `packages/widget/src/ui/message-list.ts`) so the preview matches
 * the shipped widget pixel for pixel.
 */
function WhatsAppIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.966-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.247-.694.247-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
    </svg>
  );
}

/**
 * Accessible toggle switch rendered as a `<button role="switch">` rather
 * than a hidden `<input type="checkbox">` + `<label>`. The label pattern
 * caused the invisible `.sr-only` input to be focused on click and
 * Chrome's "scroll focused element into view" behavior jumped the
 * AppShell outlet to the top — making the page look like it flew
 * upwards every time a user flipped any toggle.
 */
function ToggleSwitch({
  on,
  onChange,
  ariaLabel,
}: {
  on: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={ariaLabel}
      onClick={() => onChange(!on)}
      className={`relative inline-block w-9 h-5 rounded-full transition-colors shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-bg-elev ${
        on ? 'bg-accent' : 'bg-bg-sunken border border-line'
      }`}
      style={{ ['--tw-ring-color' as string]: 'var(--accent)' } as React.CSSProperties}
    >
      <span
        className={`absolute top-0.5 w-4 h-4 rounded-full bg-bg-elev border border-line transition-all ${
          on ? 'left-[18px]' : 'left-0.5'
        }`}
      />
    </button>
  );
}

function AvatarThumb({
  url,
  primaryColor,
  fallback,
}: {
  url?: string;
  primaryColor: string;
  fallback: string;
}) {
  const [errored, setErrored] = useState(false);
  useEffect(() => {
    setErrored(false);
  }, [url]);

  if (!url) {
    const initial = (fallback.trim().charAt(0) || 'A').toUpperCase();
    return (
      <div
        className="w-10 h-10 rounded-full flex items-center justify-center text-white font-semibold flex-shrink-0 border border-line"
        style={{ background: primaryColor }}
        title="No avatar set"
      >
        {initial}
      </div>
    );
  }
  if (errored) {
    return (
      <div
        className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 border"
        style={{
          background: 'var(--danger-weak)',
          borderColor: 'var(--danger)',
          color: 'var(--danger)',
        }}
        title="Failed to load image"
      >
        <X size={16} />
      </div>
    );
  }
  return (
    <img
      src={url}
      alt="Avatar preview"
      className="w-10 h-10 rounded-full object-cover border border-line flex-shrink-0 bg-bg-sunken"
      onError={() => setErrored(true)}
    />
  );
}

function PreviewAvatar({ url, fallback }: { url?: string; fallback: string }) {
  const [errored, setErrored] = useState(false);
  useEffect(() => {
    setErrored(false);
  }, [url]);

  const initial = (fallback.trim().charAt(0) || 'A').toUpperCase();
  if (!url || errored) {
    return (
      <div className="w-8 h-8 rounded-full bg-white/20 grid place-items-center text-[14px] font-semibold flex-shrink-0">
        {initial}
      </div>
    );
  }
  return (
    <img
      src={url}
      alt=""
      className="w-8 h-8 rounded-full object-cover bg-white/20 flex-shrink-0"
      onError={() => setErrored(true)}
    />
  );
}

function WidgetPreview({
  form,
  primaryColor,
  secondaryColor,
  fontFamily,
  borderRadius,
  headerName,
  botDisplayName,
  welcome,
  showPoweredBy,
  handoffEnabled,
  handoffButtonText,
  handoffWaUrl,
  proactiveEnabled,
  isDark,
}: {
  form: WidgetConfig;
  primaryColor: string;
  secondaryColor: string;
  fontFamily: string;
  borderRadius: string;
  headerName: string;
  botDisplayName: string;
  welcome: string;
  showPoweredBy: boolean;
  handoffEnabled: boolean;
  handoffButtonText: string;
  handoffWaUrl: string | undefined;
  proactiveEnabled: boolean;
  isDark: boolean;
}) {
  // `isDark` reflects the tenant's `darkMode` form choice — NOT the
  // dashboard's own theme. The enclosing `.theme-light-scope` wrapper
  // forces the Tailwind gray-* tokens to their light-palette values, so
  // `bg-gray-100` stays "light host surface" and `bg-gray-800` stays
  // "dark host surface" no matter what the dashboard itself is doing.
  // Hex literals (`#374151`, `#f9fafb`) match main's preview exactly so
  // pixel parity with the pre-redesign branch holds.
  //
  // Welcome heading order mirrors the real widget: botName > companyName
  // > generic fallback (see widget/src/ui/chat-window.ts:34 — `botLabel =
  // botName ?? tenantName`, where tenantName already falls back to the
  // brand/company name on the server side).
  const welcomeHeading = form.botName || form.companyName || 'Assistant';

  return (
    <div
      className="cf-card overflow-hidden relative"
      style={{
        background: 'linear-gradient(180deg, var(--bg-sunken), var(--bg))',
        fontFamily,
      }}
    >
      <div className="stripes absolute inset-0 opacity-30" aria-hidden />
      <div className="absolute top-3 left-3 text-[11px] mono text-fg-subtle z-10">
        {form.companyName
          ? `${slugForUrl(form.companyName)}.com/cart`
          : 'yourbrand.com/cart'}
      </div>

      {/* Scene that hosts the proactive popup + widget window. `min-h`
          matches main's ~520px target so the stage has substantial
          presence. Widget pushed to the bottom via `justify-end`;
          proactive popup flows above it. */}
      <div className="relative p-6 pt-12 flex flex-col items-end justify-end gap-3 min-h-[520px]">
        {/* Proactive popup — rendered above the widget, right-aligned so
            the visual relationship mirrors the real widget's bottom-right
            stack. Flips on `isDark` so it reads on either stage. */}
        {proactiveEnabled && form.proactiveTrigger?.message?.trim() && (
          <div
            className={`max-w-[240px] px-3 py-2 text-[12.5px] shadow-sm border ${
              isDark
                ? 'bg-gray-900 border-gray-700 text-gray-100'
                : 'bg-white border-gray-200 text-gray-700'
            }`}
            style={{ borderRadius }}
          >
            {form.proactiveTrigger.message}
          </div>
        )}

        {/* Widget window */}
        <div
          className={`w-[320px] overflow-hidden border ${
            isDark ? 'bg-gray-900 border-gray-700' : 'bg-white border-gray-200'
          }`}
          style={{
            boxShadow: '0 20px 60px rgba(0,0,0,.12)',
            borderRadius,
          }}
        >
          <div
            className="flex items-center gap-2 p-3"
            style={{ background: primaryColor, color: '#fff' }}
          >
            <PreviewAvatar url={form.avatar} fallback={botDisplayName} />
            <div className="min-w-0">
              <div className="text-[13px] font-semibold truncate">
                {headerName}
                {form.companyName ? ` · ${form.companyName}` : ''}
              </div>
              <div className="text-[10.5px] opacity-80 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-green-400 inline-block" />
                Online
              </div>
            </div>
            <button
              type="button"
              className="ml-auto opacity-80"
              aria-label="Close preview widget"
              tabIndex={-1}
            >
              <X size={14} />
            </button>
          </div>
          <div
            className={`p-3 space-y-2.5 text-[13px] ${
              isDark ? 'bg-gray-900' : 'bg-white'
            }`}
          >
            {/* Welcome banner — main-style centered heading + muted body
                paragraph. Bound to form fields so it updates live. */}
            <div className="text-center py-4 px-2">
              <div
                className={`text-base font-semibold mb-2 ${
                  isDark ? 'text-gray-100' : 'text-gray-900'
                }`}
              >
                {welcomeHeading}
              </div>
              <div
                className={`text-sm ${isDark ? 'text-gray-400' : 'text-gray-500'}`}
              >
                {welcome}
              </div>
            </div>

            {/* Quick actions — centered to mirror main's layout. */}
            {(form.quickActions?.length ?? 0) > 0 && (
              <div className="flex flex-wrap gap-1.5 justify-center pt-1">
                {form.quickActions?.slice(0, 3).map((action, i) => (
                  <span
                    key={i}
                    className="text-[11.5px] px-2.5 py-1 border"
                    style={{
                      borderColor: primaryColor,
                      color: primaryColor,
                      borderRadius,
                    }}
                  >
                    {action}
                  </span>
                ))}
              </div>
            )}

            {/* Sample user turn. */}
            <div
              className="max-w-[80%] px-3 py-2 ml-auto text-sm text-white"
              style={{
                background: primaryColor,
                borderRadius: `${borderRadius} ${borderRadius} 4px ${borderRadius}`,
              }}
            >
              Hi, I have a question
            </div>

            {/* Sample bot reply — paints tenant's `secondaryColor` in
                light mode so the picker actually has a visible effect;
                hard-wired dark-surface hex in dark mode for contrast. */}
            <div
              className={`max-w-[80%] px-3 py-2 text-sm ${
                isDark ? 'text-gray-100' : 'text-gray-700'
              }`}
              style={{
                background: isDark ? '#374151' : secondaryColor,
                borderRadius: `${borderRadius} ${borderRadius} ${borderRadius} 4px`,
              }}
            >
              Of course! What can I help with?
            </div>

            {/* Handoff button — real <a> so it behaves in the preview the
                same as in the shipped widget. Clicking opens wa.me in a
                new tab. Colors + WhatsApp glyph kept in sync with
                `.cf-handoff-button` in `packages/widget/src/styles.ts`.
                When `handoffButtonText` is blank the button renders
                icon-only, matching the widget's behavior. */}
            {handoffEnabled && handoffWaUrl && (
              <div className="flex">
                <a
                  href={handoffWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={handoffButtonText || 'Chat on WhatsApp'}
                  className={`text-[12.5px] rounded-full border inline-flex items-center font-medium transition-colors ${
                    handoffButtonText
                      ? 'px-3 py-1.5 gap-1.5'
                      : 'h-8 w-8 justify-center'
                  }`}
                  style={{
                    background: isDark ? 'rgba(27, 127, 74, 0.18)' : '#e7f5ec',
                    color: isDark ? '#6bd598' : '#1b7f4a',
                    borderColor: isDark ? '#6bd598' : '#1b7f4a',
                    textDecoration: 'none',
                  }}
                >
                  <WhatsAppIcon size={14} />
                  {handoffButtonText && <span>{handoffButtonText}</span>}
                </a>
              </div>
            )}
          </div>
          <div
            className={`p-2 border-t flex items-center gap-2 ${
              isDark ? 'border-gray-700' : 'border-gray-200'
            }`}
          >
            <input
              className={`flex-1 bg-transparent text-[13px] outline-none px-2 ${
                isDark ? 'text-gray-500' : 'text-gray-400'
              }`}
              placeholder={`Message ${botDisplayName}…`}
              disabled
            />
            <button
              type="button"
              className="h-7 w-7 grid place-items-center rounded-md text-white"
              style={{ background: primaryColor }}
              aria-label="Send"
              tabIndex={-1}
            >
              <MessageSquare size={13} />
            </button>
          </div>
          {showPoweredBy && (
            <div
              className={`px-3 py-1.5 border-t text-center text-[10.5px] ${
                isDark
                  ? 'border-gray-700 bg-gray-900 text-gray-500'
                  : 'border-gray-200 bg-white text-gray-500'
              }`}
            >
              Powered by{' '}
              <span
                className={`font-medium ${
                  isDark ? 'text-gray-300' : 'text-gray-700'
                }`}
              >
                ChatForge
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function slugForUrl(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24) || 'yourbrand'
  );
}

function EmbedSnippet({
  publishableKeyPrefix,
  copied,
  onCopy,
}: {
  publishableKeyPrefix: string;
  copied: boolean;
  onCopy: (snippet: string) => void;
}) {
  const widgetSrc =
    (import.meta.env.VITE_EMBED_WIDGET_SRC as string | undefined) ??
    'https://cdn.chatforge.io/widget.js';
  const apiBase =
    (import.meta.env.VITE_EMBED_API_URL as string | undefined) ??
    'https://api.chatforge.io';
  const cleanApi = apiBase.replace(/\/api\/?$/, '').replace(/\/$/, '');
  const placeholder = `${publishableKeyPrefix}_REPLACE_WITH_FULL_KEY`;
  const snippet = `<!-- Chat widget -->
<script async
  src="${widgetSrc}"
  data-tenant="${placeholder}"
  data-api-url="${cleanApi}"></script>`;

  return (
    <div>
      <pre className="rounded-lg bg-bg-sunken border border-line p-4 text-[12px] mono overflow-x-auto leading-relaxed">
        {snippet}
      </pre>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => onCopy(snippet)}
        >
          {copied ? (
            <>
              <Check size={13} className="text-[color:var(--success)]" /> Copied
            </>
          ) : (
            <>
              <Copy size={13} /> Copy
            </>
          )}
        </button>
      </div>
    </div>
  );
}
