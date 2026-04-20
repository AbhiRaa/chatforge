import { useEffect, useState } from 'react';
import { Link } from 'lucide-react';
import {
  ModalShell,
  ModalHeader,
  ModalBody,
  ModalFooter,
  FeaturePreviewCallout,
} from '../ui/index.js';

export interface ConnectIntegrationPayload {
  integration: string;
  fields: Record<string, string>;
  events: string[];
}

interface ConnectIntegrationModalProps {
  open: boolean;
  onClose: () => void;
  integration: string | null;
  onSubmit: (payload: ConnectIntegrationPayload) => void;
  onTest?: (payload: ConnectIntegrationPayload) => void;
  loading?: boolean;
  testing?: boolean;
  error?: string | null;
}

const INTEGRATION_FIELDS: Record<string, Array<[string, string, boolean?]>> = {
  Shopify: [
    ['Store URL', 'acme.myshopify.com'],
    ['Admin API token', 'shpat_…', true],
  ],
  HubSpot: [
    ['Private app token', 'pat-…', true],
    ['Portal ID', '12345678'],
  ],
  Salesforce: [
    ['Instance URL', 'https://acme.my.salesforce.com'],
    ['Connected App client ID', ''],
    ['Client secret', '', true],
  ],
  Slack: [
    ['Workspace', 'acme.slack.com'],
    ['Default channel', '#leads'],
  ],
  Zendesk: [
    ['Subdomain', 'acme'],
    ['API token', '', true],
  ],
  Webhook: [
    ['POST URL', 'https://hooks.internal/chatforge'],
    ['Signing secret', 'optional', true],
  ],
};

const SYNCABLE_EVENTS = [
  'lead.created',
  'lead.approved',
  'conversation.handoff',
  'conversation.ended',
];

export function ConnectIntegrationModal({
  open,
  onClose,
  integration,
  onSubmit,
  onTest,
  loading = false,
  testing = false,
  error = null,
}: ConnectIntegrationModalProps) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [events, setEvents] = useState<Set<string>>(
    new Set(['lead.created', 'lead.approved']),
  );

  useEffect(() => {
    if (!open || !integration) {
      setValues({});
      setEvents(new Set(['lead.created', 'lead.approved']));
    }
  }, [open, integration]);

  const fields = integration ? INTEGRATION_FIELDS[integration] ?? [] : [];

  const toggleEvent = (ev: string) => {
    const next = new Set(events);
    if (next.has(ev)) next.delete(ev);
    else next.add(ev);
    setEvents(next);
  };

  const build = (): ConnectIntegrationPayload => ({
    integration: integration ?? '',
    fields: values,
    events: Array.from(events),
  });

  return (
    <ModalShell
      open={open && !!integration}
      onClose={onClose}
      size="lg"
      labelledBy="connect-integration-title"
    >
      <ModalHeader
        icon={<Link size={16} />}
        kind={null}
        title={integration ? `Connect ${integration}` : 'Connect'}
        subtitle="Authorize ChatForge to sync data."
        titleId="connect-integration-title"
      />
      <ModalBody>
        <FeaturePreviewCallout>
          {integration ?? 'This'} adapter ships in v1.1. Enter your credentials
          below to preview the flow — nothing is persisted until the adapter
          lands. WooCommerce is available today from the Integrations page.
        </FeaturePreviewCallout>
        <div className="space-y-0">
          {fields.map(([label, placeholder, secret], idx) => (
            <div key={label} className="field">
              <label htmlFor={`connect-${idx}`}>{label}</label>
              <input
                id={`connect-${idx}`}
                type={secret ? 'password' : 'text'}
                className="input mono"
                value={values[label] ?? ''}
                onChange={(e) => setValues({ ...values, [label]: e.target.value })}
                placeholder={placeholder}
                autoFocus={idx === 0}
              />
            </div>
          ))}
        </div>

        <div className="field">
          <label>Events to sync</label>
          <div
            className="rounded-lg divide-y"
            style={{
              border: '1px solid var(--line)',
              background: 'var(--bg-elev)',
            }}
          >
            {SYNCABLE_EVENTS.map((ev) => (
              <label
                key={ev}
                className="flex items-center gap-3 px-3 py-2.5 cursor-pointer text-[13px] text-fg"
                style={{ borderColor: 'var(--line)' }}
              >
                <input
                  type="checkbox"
                  checked={events.has(ev)}
                  onChange={() => toggleEvent(ev)}
                />
                <code className="mono text-[12px] text-fg-muted">{ev}</code>
              </label>
            ))}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-md px-3 py-2 text-[12.5px]"
            style={{ background: 'var(--danger-weak)', color: 'var(--danger)' }}
          >
            {error}
          </div>
        )}
      </ModalBody>
      <ModalFooter
        primaryLabel="Connect"
        onPrimary={() => onSubmit(build())}
        onCancel={onClose}
        primaryDisabled
        primaryLoading={loading}
        extra={
          onTest && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => onTest(build())}
              disabled
              title={`${integration ?? 'This'} adapter ships in v1.1`}
            >
              {testing ? 'Testing…' : 'Test connection'}
            </button>
          )
        }
      />
    </ModalShell>
  );
}
