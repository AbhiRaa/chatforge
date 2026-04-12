import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useEffect } from 'react';
import { Save, MessageSquare } from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';

interface WidgetConfig {
  tenantName?: string;
  botName?: string;
  companyName?: string;
  darkMode?: boolean | 'auto' | 'light' | 'dark';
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

export function WidgetConfigPage() {
  const queryClient = useQueryClient();

  const { data: config, isLoading, isError, error, refetch } = useQuery<WidgetConfig>({
    queryKey: ['widget-config'],
    queryFn: () => api.get('/admin/widget-config').then((r) => r.data),
  });

  const [form, setForm] = useState<WidgetConfig>({});
  const [quickActionInput, setQuickActionInput] = useState('');

  useEffect(() => {
    if (config) setForm(config);
  }, [config]);

  const saveMutation = useMutation({
    mutationFn: (data: WidgetConfig) => api.put('/admin/widget-config', data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['widget-config'] }),
  });

  if (isLoading) {
    return <div className="animate-pulse h-96 bg-gray-200 rounded-xl" />;
  }

  if (isError) {
    return (
      <div>
        <h2 className="text-2xl font-bold text-gray-900 mb-6">Widget Configuration</h2>
        <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
      </div>
    );
  }

  const primaryColor = form.theme?.primaryColor ?? '#4F46E5';

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold text-gray-900">Widget Configuration</h2>
        <button
          onClick={() => saveMutation.mutate(form)}
          disabled={saveMutation.isPending}
          className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700 disabled:opacity-50"
        >
          <Save size={14} />
          {saveMutation.isPending ? 'Saving...' : 'Save Changes'}
        </button>
      </div>

      {saveMutation.isSuccess && (
        <div className="mb-4 p-3 rounded-lg bg-green-50 border border-green-200 text-green-700 text-sm">
          Widget configuration saved successfully.
        </div>
      )}
      {saveMutation.isError && (
        <div className="mb-4">
          <ErrorBanner
            message={(saveMutation.error as Error)?.message ?? 'Failed to save widget configuration'}
            onRetry={() => saveMutation.mutate(form)}
          />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Settings Form */}
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h3 className="font-medium text-gray-900 mb-4">Branding</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Bot Name</label>
                <input
                  type="text"
                  value={form.botName ?? ''}
                  onChange={(e) => setForm({ ...form, botName: e.target.value })}
                  placeholder="Assistant"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
                <p className="mt-1 text-xs text-gray-500">
                  Name shown in the chat header
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Company Name
                </label>
                <input
                  type="text"
                  value={form.companyName ?? ''}
                  onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                  placeholder="Your Company"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
                <p className="mt-1 text-xs text-gray-500">
                  Company name used in greetings and context
                </p>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h3 className="font-medium text-gray-900 mb-4">Appearance</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Dark Mode
                </label>
                <select
                  value={
                    form.darkMode === true
                      ? 'dark'
                      : form.darkMode === false
                        ? 'light'
                        : form.darkMode ?? 'auto'
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    setForm({
                      ...form,
                      darkMode: val === 'auto' ? 'auto' : val === 'dark' ? 'dark' : 'light',
                    });
                  }}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                >
                  <option value="auto">Auto (follows user preference)</option>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Primary Color
                </label>
                <div className="flex gap-2">
                  <input
                    type="color"
                    value={primaryColor}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        theme: { ...form.theme, primaryColor: e.target.value },
                      })
                    }
                    className="w-10 h-10 rounded border border-gray-300 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={primaryColor}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        theme: { ...form.theme, primaryColor: e.target.value },
                      })
                    }
                    className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Border Radius
                </label>
                <select
                  value={form.theme?.borderRadius ?? '12px'}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      theme: { ...form.theme, borderRadius: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                >
                  <option value="4px">Sharp (4px)</option>
                  <option value="8px">Subtle (8px)</option>
                  <option value="12px">Rounded (12px)</option>
                  <option value="16px">More Rounded (16px)</option>
                  <option value="24px">Pill (24px)</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Avatar URL</label>
                <input
                  type="text"
                  value={form.avatar ?? ''}
                  onChange={(e) => setForm({ ...form, avatar: e.target.value })}
                  placeholder="https://..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h3 className="font-medium text-gray-900 mb-4">Messages</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Welcome Message
                </label>
                <textarea
                  value={form.welcomeMessage ?? ''}
                  onChange={(e) => setForm({ ...form, welcomeMessage: e.target.value })}
                  rows={3}
                  placeholder="Hi! How can I help you today?"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none resize-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Proactive Trigger Message
                </label>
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
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Trigger Delay (seconds)
                </label>
                <input
                  type="number"
                  value={Math.round((form.proactiveTrigger?.delayMs ?? 5000) / 1000)}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      proactiveTrigger: {
                        message: form.proactiveTrigger?.message ?? '',
                        delayMs: Number(e.target.value) * 1000,
                      },
                    })
                  }
                  min={1}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h3 className="font-medium text-gray-900 mb-4">Quick Actions</h3>
            <div className="flex flex-wrap gap-2 mb-3">
              {(form.quickActions ?? []).map((action, i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-1 px-3 py-1 bg-gray-100 rounded-full text-sm"
                >
                  {action}
                  <button
                    onClick={() =>
                      setForm({
                        ...form,
                        quickActions: form.quickActions?.filter((_, j) => j !== i),
                      })
                    }
                    className="text-gray-400 hover:text-gray-600"
                  >
                    &times;
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={quickActionInput}
                onChange={(e) => setQuickActionInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && quickActionInput.trim()) {
                    setForm({
                      ...form,
                      quickActions: [...(form.quickActions ?? []), quickActionInput.trim()],
                    });
                    setQuickActionInput('');
                  }
                }}
                placeholder="Type and press Enter"
                className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
          </div>
        </div>

        {/* Live Preview */}
        <div className="lg:sticky lg:top-6">
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h3 className="font-medium text-gray-900 mb-4">Live Preview</h3>
            <div className="bg-gray-100 rounded-xl p-4 flex justify-end items-end min-h-[500px] relative">
              {/* Chat Window Preview */}
              <div
                className="w-full max-w-sm bg-white rounded-2xl shadow-xl overflow-hidden"
                style={{ borderRadius: form.theme?.borderRadius ?? '12px' }}
              >
                <div
                  className="px-4 py-3 text-white flex items-center gap-3"
                  style={{ backgroundColor: primaryColor }}
                >
                  {form.avatar && (
                    <img
                      src={form.avatar}
                      alt="Avatar"
                      className="w-8 h-8 rounded-full object-cover"
                    />
                  )}
                  <div>
                    <p className="font-medium text-sm">{form.botName || form.tenantName || 'Assistant'}</p>
                    <p className="text-xs opacity-80">Online</p>
                  </div>
                </div>

                <div className="p-4 space-y-3 min-h-[200px]">
                  {form.welcomeMessage && (
                    <div className="bg-gray-100 rounded-lg px-3 py-2 text-sm text-gray-700 max-w-[80%]">
                      {form.welcomeMessage}
                    </div>
                  )}
                  <div
                    className="rounded-lg px-3 py-2 text-sm text-white max-w-[80%] ml-auto"
                    style={{ backgroundColor: primaryColor }}
                  >
                    Hi, I have a question
                  </div>
                </div>

                {(form.quickActions?.length ?? 0) > 0 && (
                  <div className="px-4 pb-2 flex flex-wrap gap-1">
                    {form.quickActions?.slice(0, 3).map((action, i) => (
                      <span
                        key={i}
                        className="text-xs px-2 py-1 rounded-full border"
                        style={{ borderColor: primaryColor, color: primaryColor }}
                      >
                        {action}
                      </span>
                    ))}
                  </div>
                )}

                <div className="px-4 pb-4">
                  <div className="flex items-center gap-2 border border-gray-200 rounded-lg px-3 py-2">
                    <span className="text-sm text-gray-400 flex-1">Type a message...</span>
                    <div
                      className="w-7 h-7 rounded-full flex items-center justify-center text-white"
                      style={{ backgroundColor: primaryColor }}
                    >
                      <MessageSquare size={14} />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
