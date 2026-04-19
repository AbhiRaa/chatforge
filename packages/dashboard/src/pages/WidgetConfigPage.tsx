import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, useEffect } from 'react';
import {
  Save,
  MessageSquare,
  Tag,
  Palette,
  MessageCircle,
  Zap,
  Code,
  Copy,
  Check,
  RotateCcw,
  GripVertical,
  X,
  ExternalLink,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { PageHeader, Button, ConfirmModal, useToast } from '../components/ui/index.js';

type DarkMode = 'auto' | 'light' | 'dark';

interface WidgetConfig {
  botName?: string;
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
  companyName: '',
  darkMode: 'auto' as DarkMode,
  theme: {
    primaryColor: '#4F46E5',
    secondaryColor: '#F3F4F6',
    fontFamily: 'inherit',
    borderRadius: '12px',
  },
  welcomeMessage: 'Hi! How can I help you today?',
  quickActions: [] as string[],
} satisfies WidgetConfig;

const PRIMARY_PRESETS = ['#4F46E5', '#009688', '#0EA5E9', '#10B981', '#F59E0B', '#EF4444', '#EC4899', '#111827'];
const SECONDARY_PRESETS = ['#F3F4F6', '#F5F7FA', '#FEF3C7', '#DBEAFE', '#DCFCE7', '#FCE7F3', '#E5E7EB', '#1F2937'];

const FONT_OPTIONS: Array<{ label: string; value: string }> = [
  { label: 'System Default', value: 'inherit' },
  { label: 'Inter', value: 'Inter, sans-serif' },
  { label: 'Roboto', value: "'Roboto', sans-serif" },
  { label: 'System UI', value: 'system-ui, sans-serif' },
  { label: 'SF Pro', value: "'SF Pro Display', -apple-system, sans-serif" },
  { label: 'Georgia (serif)', value: 'Georgia, serif' },
];

const WELCOME_SOFT_MAX = 140;
const PROACTIVE_SOFT_MAX = 80;
const QUICK_ACTION_SOFT_MAX = 30;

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
      setForm(config);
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
    return JSON.stringify(form) !== JSON.stringify(config);
  }, [form, config]);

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
    return <div className="animate-pulse h-96 bg-gray-200 rounded-xl" />;
  }

  if (isError) {
    return (
      <div>
        <PageHeader title="Widget Configuration" />
        <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
      </div>
    );
  }

  const primaryColor = form.theme?.primaryColor ?? DEFAULTS.theme.primaryColor;
  const secondaryColor = form.theme?.secondaryColor ?? DEFAULTS.theme.secondaryColor;
  const fontFamily = form.theme?.fontFamily ?? DEFAULTS.theme.fontFamily;
  const borderRadius = form.theme?.borderRadius ?? DEFAULTS.theme.borderRadius;
  const headerName = form.botName?.trim() || form.companyName?.trim() || 'Assistant';
  const isDark = form.darkMode === 'dark';
  const publishableKey = apiKeys?.find((k) => k.type === 'publishable');

  const headerActions = (
    <div className="flex items-center gap-3">
      {isDirty && (
        <span className="hidden md:inline-flex items-center gap-1.5 text-xs text-amber-600">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
          Unsaved changes
        </span>
      )}
      <Button
        variant="secondary"
        onClick={() => setShowResetConfirm(true)}
        icon={<RotateCcw size={14} />}
      >
        Reset
      </Button>
      <Button
        onClick={handleSave}
        loading={saveMutation.isPending}
        disabled={!isDirty}
        icon={<Save size={14} />}
      >
        Save Changes
      </Button>
    </div>
  );

  return (
    <div className="p-6">
      <PageHeader title="Widget Configuration" actions={headerActions} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Settings Form */}
        <div className="space-y-4">
          {/* Branding */}
          <SectionCard icon={<Tag size={16} />} title="Branding">
            <Field label="Bot Name" hint="Shown in the chat header.">
              <input
                type="text"
                value={form.botName ?? ''}
                onChange={(e) => setForm({ ...form, botName: e.target.value })}
                placeholder="Assistant"
                className={inputCls}
              />
            </Field>
            <Field
              label="Brand Name"
              hint="Customer-visible brand used in greetings and the chat header fallback."
            >
              <input
                type="text"
                value={form.companyName ?? ''}
                onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                placeholder="Your Brand"
                className={inputCls}
              />
            </Field>
          </SectionCard>

          {/* Appearance */}
          <SectionCard icon={<Palette size={16} />} title="Appearance">
            <Field label="Dark Mode">
              <select
                value={form.darkMode ?? 'auto'}
                onChange={(e) => setForm({ ...form, darkMode: e.target.value as DarkMode })}
                className={inputCls}
              >
                <option value="auto">Auto (follows user preference)</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </Field>

            <Field label="Primary Color" hint="Buttons, header, and user messages.">
              <ColorInput
                value={primaryColor}
                onChange={(v) => updateTheme({ primaryColor: v })}
                presets={PRIMARY_PRESETS}
              />
            </Field>

            <Field label="Secondary Color" hint="Assistant message bubble background.">
              <ColorInput
                value={secondaryColor}
                onChange={(v) => updateTheme({ secondaryColor: v })}
                presets={SECONDARY_PRESETS}
              />
            </Field>

            <Field label="Font Family">
              <select
                value={fontFamily}
                onChange={(e) => updateTheme({ fontFamily: e.target.value })}
                className={inputCls}
                style={{ fontFamily }}
              >
                {FONT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value} style={{ fontFamily: opt.value }}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Border Radius">
              <select
                value={borderRadius}
                onChange={(e) => updateTheme({ borderRadius: e.target.value })}
                className={inputCls}
              >
                <option value="4px">Sharp (4px)</option>
                <option value="8px">Subtle (8px)</option>
                <option value="12px">Rounded (12px)</option>
                <option value="14px">Soft (14px)</option>
                <option value="16px">More Rounded (16px)</option>
                <option value="24px">Pill (24px)</option>
              </select>
            </Field>

            <Field label="Avatar URL" hint="Optional. Square image, ideally 64×64 or larger.">
              <div className="flex items-center gap-3">
                <AvatarThumb url={form.avatar} primaryColor={primaryColor} />
                <input
                  type="text"
                  value={form.avatar ?? ''}
                  onChange={(e) => setForm({ ...form, avatar: e.target.value })}
                  placeholder="https://..."
                  className={inputCls}
                />
                {form.avatar && (
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, avatar: '' })}
                    className="text-gray-400 hover:text-red-600 transition-colors flex-shrink-0"
                    aria-label="Clear avatar"
                    title="Clear avatar"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            </Field>
          </SectionCard>

          {/* Messages */}
          <SectionCard icon={<MessageCircle size={16} />} title="Messages">
            <Field
              label="Welcome Message"
              hint={`Recommended ≤ ${WELCOME_SOFT_MAX} characters.`}
              counter={`${(form.welcomeMessage ?? '').length}/${WELCOME_SOFT_MAX}`}
              counterOver={(form.welcomeMessage ?? '').length > WELCOME_SOFT_MAX}
            >
              <textarea
                value={form.welcomeMessage ?? ''}
                onChange={(e) => setForm({ ...form, welcomeMessage: e.target.value })}
                rows={3}
                placeholder={DEFAULTS.welcomeMessage}
                className={`${inputCls} resize-none`}
              />
            </Field>

            <div className="rounded-lg border border-gray-200 p-3 bg-gray-50/50">
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-3">
                <input
                  type="checkbox"
                  checked={proactiveEnabled}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    setProactiveEnabled(enabled);
                    if (enabled && !form.proactiveTrigger) {
                      setForm({
                        ...form,
                        proactiveTrigger: { message: '', delayMs: 5000 },
                      });
                    }
                  }}
                  className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                />
                Enable proactive trigger
              </label>

              <div className={proactiveEnabled ? '' : 'opacity-50 pointer-events-none'}>
                <Field
                  label="Trigger Message"
                  hint={`Recommended ≤ ${PROACTIVE_SOFT_MAX} characters.`}
                  counter={`${(form.proactiveTrigger?.message ?? '').length}/${PROACTIVE_SOFT_MAX}`}
                  counterOver={(form.proactiveTrigger?.message ?? '').length > PROACTIVE_SOFT_MAX}
                >
                  <input
                    type="text"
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
                    placeholder="Need help? Ask me anything!"
                    className={inputCls}
                    disabled={!proactiveEnabled}
                  />
                </Field>

                <Field label="Delay (seconds)">
                  <input
                    type="number"
                    value={Math.round((form.proactiveTrigger?.delayMs ?? 5000) / 1000)}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        proactiveTrigger: {
                          message: form.proactiveTrigger?.message ?? '',
                          delayMs: Math.max(1, Number(e.target.value)) * 1000,
                        },
                      })
                    }
                    min={1}
                    className={inputCls}
                    disabled={!proactiveEnabled}
                  />
                </Field>
              </div>
            </div>
          </SectionCard>

          {/* Quick Actions */}
          <SectionCard
            icon={<Zap size={16} />}
            title="Quick Actions"
            description="First 3 are shown in the widget. Drag to reorder. 4–6 max recommended."
          >
            <div className="space-y-2 mb-3">
              {(form.quickActions ?? []).map((action, i) => (
                <div
                  key={`${action}-${i}`}
                  draggable
                  onDragStart={() => setDragIndex(i)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIndex !== null) reorderQuickActions(dragIndex, i);
                    setDragIndex(null);
                  }}
                  onDragEnd={() => setDragIndex(null)}
                  className={`flex items-center gap-2 px-3 py-2 bg-white border rounded-lg text-sm cursor-grab active:cursor-grabbing transition-shadow ${
                    dragIndex === i ? 'opacity-50 border-indigo-400' : 'border-gray-200 hover:shadow-sm'
                  }`}
                >
                  <GripVertical size={14} className="text-gray-400 flex-shrink-0" />
                  <span className="flex-1 text-gray-700">{action}</span>
                  {i < 3 && (
                    <span className="text-xs text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded">
                      shown
                    </span>
                  )}
                  <button
                    onClick={() =>
                      setForm({
                        ...form,
                        quickActions: form.quickActions?.filter((_, j) => j !== i),
                      })
                    }
                    className="text-gray-400 hover:text-red-600 transition-colors"
                    aria-label={`Remove ${action}`}
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
              {(form.quickActions ?? []).length === 0 && (
                <p className="text-xs text-gray-500 italic">No quick actions yet.</p>
              )}
            </div>
            <div>
              <input
                type="text"
                value={quickActionInput}
                onChange={(e) => setQuickActionInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && quickActionInput.trim()) {
                    e.preventDefault();
                    setForm({
                      ...form,
                      quickActions: [...(form.quickActions ?? []), quickActionInput.trim()],
                    });
                    setQuickActionInput('');
                  }
                }}
                placeholder="Type and press Enter to add"
                className={inputCls}
              />
              <div className="flex justify-between mt-1">
                <span className="text-xs text-gray-500">
                  Recommended ≤ {QUICK_ACTION_SOFT_MAX} characters per action.
                </span>
                <span
                  className={`text-xs ${
                    quickActionInput.length > QUICK_ACTION_SOFT_MAX ? 'text-amber-600' : 'text-gray-400'
                  }`}
                >
                  {quickActionInput.length}/{QUICK_ACTION_SOFT_MAX}
                </span>
              </div>
            </div>
          </SectionCard>

          {/* Install / Embed Code */}
          <SectionCard icon={<Code size={16} />} title="Install" description="Embed snippet for your website.">
            {publishableKey ? (
              <EmbedCodeBlock
                publishableKeyPrefix={publishableKey.keyPrefix}
                onCopy={async (snippet) => {
                  await navigator.clipboard.writeText(snippet);
                  setEmbedCopied(true);
                  toast.success('Embed code copied');
                  setTimeout(() => setEmbedCopied(false), 2000);
                }}
                copied={embedCopied}
              />
            ) : (
              <div className="text-sm text-gray-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                No publishable key yet.{' '}
                <Link to="/api-keys" className="text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1">
                  Create one <ExternalLink size={12} />
                </Link>{' '}
                to generate the embed code.
              </div>
            )}
          </SectionCard>
        </div>

        {/* Live Preview — force-light scope so the widget renders its own brand
            colors and configured dark/light mode regardless of dashboard theme. */}
        <div className="lg:sticky lg:top-6 self-start theme-light-scope">
          <div className={`rounded-xl border p-5 transition-colors ${isDark ? 'bg-gray-900 border-gray-700' : 'bg-white border-gray-200'}`}>
            <div className="flex items-center justify-between mb-4">
              <h3 className={`font-medium ${isDark ? 'text-gray-100' : 'text-gray-900'}`}>Live Preview</h3>
              {form.darkMode === 'auto' && (
                <span className={`text-xs px-2 py-0.5 rounded-full ${isDark ? 'bg-gray-700 text-gray-300' : 'bg-gray-100 text-gray-600'}`}>
                  Auto
                </span>
              )}
            </div>
            <div
              className={`rounded-xl p-4 flex justify-end items-end min-h-[520px] relative overflow-hidden ${
                isDark ? 'bg-gray-800' : 'bg-gray-100'
              }`}
              style={{ fontFamily }}
            >
              {/* Proactive popup */}
              {proactiveEnabled && form.proactiveTrigger?.message && (
                <div
                  className="absolute bottom-24 right-4 max-w-[240px] bg-white rounded-2xl shadow-lg px-4 py-3 text-sm text-gray-700 border border-gray-200 animate-in"
                  style={{ borderRadius }}
                >
                  {form.proactiveTrigger.message}
                  <div className="absolute -bottom-2 right-6 w-3 h-3 bg-white border-r border-b border-gray-200 transform rotate-45" />
                </div>
              )}

              {/* Chat Window Preview */}
              <div
                className={`w-full max-w-sm shadow-xl overflow-hidden ${isDark ? 'bg-gray-900' : 'bg-white'}`}
                style={{ borderRadius }}
              >
                <div
                  className="px-4 py-3 flex items-center gap-3 text-white"
                  style={{ backgroundColor: primaryColor }}
                >
                  <PreviewAvatar url={form.avatar} />

                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm truncate">{headerName}</p>
                    <p className="text-xs opacity-80 flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-green-400" />
                      Online
                    </p>
                  </div>
                </div>

                <div className="p-4 space-y-3 min-h-[220px]">
                  {form.welcomeMessage && (
                    <div className="text-center py-4 px-2">
                      <div
                        className={`text-base font-semibold mb-2 ${isDark ? 'text-gray-100' : 'text-gray-900'}`}
                      >
                        {form.companyName || form.botName || 'Assistant'}
                      </div>
                      <div className={`text-sm ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                        {form.welcomeMessage}
                      </div>
                    </div>
                  )}

                  {(form.quickActions?.length ?? 0) > 0 && (
                    <div className="flex flex-wrap gap-1.5 justify-center pt-1">
                      {form.quickActions?.slice(0, 3).map((action, i) => (
                        <span
                          key={i}
                          className="text-xs px-2.5 py-1 border"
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

                  <div
                    className="px-3 py-2 text-sm text-white max-w-[80%] ml-auto"
                    style={{ backgroundColor: primaryColor, borderRadius }}
                  >
                    Hi, I have a question
                  </div>
                  <div
                    className={`px-3 py-2 text-sm max-w-[80%] ${isDark ? 'text-gray-100' : 'text-gray-700'}`}
                    style={{
                      backgroundColor: isDark ? '#374151' : secondaryColor,
                      borderRadius,
                    }}
                  >
                    Of course! What can I help with?
                  </div>
                </div>


                <div className="px-4 pb-4">
                  <div
                    className={`flex items-center gap-2 px-3 py-2 border ${
                      isDark ? 'border-gray-700' : 'border-gray-200'
                    }`}
                    style={{ borderRadius }}
                  >
                    <span className={`text-sm flex-1 ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>
                      Type a message...
                    </span>
                    <div
                      className="w-7 h-7 rounded-full flex items-center justify-center text-white"
                      style={{ backgroundColor: primaryColor }}
                    >
                      <MessageSquare size={14} />
                    </div>
                  </div>
                </div>
              </div>

              {/* Floating bubble */}
              <div
                className="absolute bottom-4 right-4 w-14 h-14 rounded-full shadow-lg flex items-center justify-center text-white pointer-events-none opacity-0"
                style={{ backgroundColor: primaryColor }}
              >
                <MessageSquare size={22} />
              </div>
            </div>

            <p className={`text-xs mt-3 text-center ${isDark ? 'text-gray-500' : 'text-gray-500'}`}>
              Preview is approximate. Test on a real page for final fidelity.
            </p>
          </div>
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

const inputCls =
  'w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-colors';

function SectionCard({
  icon,
  title,
  description,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <div className="flex items-start gap-3 mb-4">
        <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center flex-shrink-0">
          {icon}
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="font-medium text-gray-900 leading-tight">{title}</h3>
          {description && <p className="text-xs text-gray-500 mt-0.5">{description}</p>}
        </div>
      </div>
      <div className="space-y-3">{children}</div>
    </div>
  );
}

function Field({
  label,
  hint,
  counter,
  counterOver,
  children,
}: {
  label: string;
  hint?: string;
  counter?: string;
  counterOver?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <label className="block text-sm font-medium text-gray-700">{label}</label>
        {counter && (
          <span className={`text-xs ${counterOver ? 'text-amber-600' : 'text-gray-400'}`}>
            {counter}
          </span>
        )}
      </div>
      {children}
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
    </div>
  );
}

function ColorInput({
  value,
  onChange,
  presets,
}: {
  value: string;
  onChange: (v: string) => void;
  presets: string[];
}) {
  return (
    <div>
      <div className="flex gap-2">
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-10 h-10 rounded-lg border border-gray-300 cursor-pointer flex-shrink-0"
        />
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={inputCls}
          spellCheck={false}
        />
      </div>
      <div className="flex flex-wrap gap-1.5 mt-2">
        {presets.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => onChange(preset)}
            className={`w-6 h-6 rounded-md border transition-transform hover:scale-110 ${
              value.toLowerCase() === preset.toLowerCase()
                ? 'border-gray-900 ring-2 ring-offset-1 ring-gray-300'
                : 'border-gray-200'
            }`}
            style={{ backgroundColor: preset }}
            title={preset}
            aria-label={`Use ${preset}`}
          />
        ))}
      </div>
    </div>
  );
}

function EmbedCodeBlock({
  publishableKeyPrefix,
  onCopy,
  copied,
}: {
  publishableKeyPrefix: string;
  onCopy: (snippet: string) => void;
  copied: boolean;
}) {
  const widgetSrc =
    (import.meta.env.VITE_EMBED_WIDGET_SRC as string | undefined) ?? 'https://cdn.chatforge.io/widget.js';
  const apiBase =
    (import.meta.env.VITE_EMBED_API_URL as string | undefined) ?? 'https://api.chatforge.io';
  const cleanApi = apiBase.replace(/\/api\/?$/, '').replace(/\/$/, '');
  const placeholder = `${publishableKeyPrefix}_REPLACE_WITH_FULL_KEY`;
  const snippet = `<script
  src="${widgetSrc}"
  data-tenant="${placeholder}"
  data-api-url="${cleanApi}"
  async
></script>`;

  return (
    <div>
      <div className="relative">
        <pre className="bg-gray-900 text-gray-100 text-xs rounded-lg p-3 overflow-x-auto font-mono leading-relaxed">
          {snippet}
        </pre>
        <button
          onClick={() => onCopy(snippet)}
          className="absolute top-2 right-2 p-1.5 rounded-md bg-gray-800 text-gray-300 hover:text-white hover:bg-gray-700 transition-colors"
          aria-label="Copy embed code"
        >
          {copied ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
        </button>
      </div>
      <p className="text-xs text-gray-500 mt-2">
        Replace <code className="bg-gray-100 px-1 rounded">{placeholder}</code> with your full
        publishable key from the{' '}
        <Link to="/api-keys" className="text-indigo-600 hover:text-indigo-700">
          API Keys
        </Link>{' '}
        page (only shown at creation time).
      </p>
    </div>
  );
}

function AvatarThumb({ url, primaryColor }: { url?: string; primaryColor: string }) {
  const [errored, setErrored] = useState(false);
  useEffect(() => {
    setErrored(false);
  }, [url]);

  if (!url) {
    return (
      <div
        className="w-10 h-10 rounded-full flex items-center justify-center text-white flex-shrink-0"
        style={{ backgroundColor: primaryColor }}
        title="No avatar set"
      >
        <MessageSquare size={16} />
      </div>
    );
  }
  if (errored) {
    return (
      <div
        className="w-10 h-10 rounded-full flex items-center justify-center bg-red-50 border border-red-200 text-red-500 flex-shrink-0"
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
      className="w-10 h-10 rounded-full object-cover border border-gray-200 flex-shrink-0 bg-gray-50"
      onError={() => setErrored(true)}
    />
  );
}

function PreviewAvatar({ url }: { url?: string }) {
  const [errored, setErrored] = useState(false);
  useEffect(() => {
    setErrored(false);
  }, [url]);

  if (!url || errored) {
    return (
      <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center flex-shrink-0">
        <MessageSquare size={16} />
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
