import { useState } from 'react';
import { Check } from 'lucide-react';
import {
  ModalShell,
  ModalHeader,
  ModalBody,
  ModalFooter,
  SegmentedControl,
  FeaturePreviewCallout,
} from '../ui/index.js';

type Cycle = 'monthly' | 'annual';

interface Plan {
  id: string;
  name: string;
  priceMonthly: number;
  priceAnnual: number;
  features: string[];
  cta: 'upgrade' | 'current' | 'contact';
  recommended?: boolean;
}

interface UpgradePlanModalProps {
  open: boolean;
  onClose: () => void;
  currentPlan?: string;
  onSelect?: (planId: string) => void;
}

const BASE_PLANS: Plan[] = [
  {
    id: 'starter',
    name: 'Starter',
    priceMonthly: 29,
    priceAnnual: 23,
    features: [
      '5,000 chats / month',
      '1 widget',
      '3 team seats',
      'Email support',
      'Basic analytics',
    ],
    cta: 'upgrade',
  },
  {
    id: 'growth',
    name: 'Growth',
    priceMonthly: 99,
    priceAnnual: 79,
    features: [
      '25,000 chats / month',
      'Unlimited widgets',
      '10 team seats',
      'Priority support',
      'Advanced analytics',
      'Integrations (WooCommerce, Webhook)',
      'Lead review queue',
    ],
    cta: 'upgrade',
    recommended: true,
  },
  {
    id: 'business',
    name: 'Business',
    priceMonthly: 299,
    priceAnnual: 239,
    features: [
      '100,000 chats / month',
      'Unlimited seats',
      'SSO + SAML',
      'Slack / Salesforce / HubSpot',
      'Custom domains',
      'Dedicated support channel',
      'SLA 99.9%',
    ],
    cta: 'upgrade',
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    priceMonthly: 0,
    priceAnnual: 0,
    features: [
      'Volume pricing',
      'On-prem / VPC deploy',
      'SOC 2 + HIPAA',
      'Custom DPA',
      'Solutions engineer',
      'Dedicated SLA',
    ],
    cta: 'contact',
  },
];

export function UpgradePlanModal({
  open,
  onClose,
  currentPlan = 'starter',
  onSelect,
}: UpgradePlanModalProps) {
  const [cycle, setCycle] = useState<Cycle>('monthly');

  const plans = BASE_PLANS.map((p) => ({
    ...p,
    cta: p.id === currentPlan ? ('current' as const) : p.cta,
  }));

  return (
    <ModalShell open={open} onClose={onClose} size="xl" labelledBy="upgrade-title">
      <ModalHeader
        kind={null}
        title="Upgrade your plan"
        subtitle="Scale ChatForge with your business."
        titleId="upgrade-title"
      />
      <ModalBody>
        <FeaturePreviewCallout version="1.2">
          Billing and plan upgrades ship in v1.2. Your workspace is on the free
          tier today with no usage limits during the beta — the plan cards
          below preview the ladder we're building.
        </FeaturePreviewCallout>
        <div className="flex items-center gap-3 mb-4">
          <SegmentedControl<Cycle>
            options={[
              { id: 'monthly', label: 'Monthly' },
              { id: 'annual', label: 'Annual' },
            ]}
            value={cycle}
            onChange={setCycle}
          />
          {cycle === 'annual' && (
            <span className="chip chip-accent">Save 20%</span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {plans.map((plan) => {
            const price = cycle === 'annual' ? plan.priceAnnual : plan.priceMonthly;
            const isEnterprise = plan.id === 'enterprise';
            const isCurrent = plan.cta === 'current';
            return (
              <div
                key={plan.id}
                className="cf-card p-4 flex flex-col"
                style={{
                  borderColor: plan.recommended ? 'var(--accent)' : 'var(--line)',
                  borderWidth: plan.recommended ? 2 : 1,
                  background: plan.recommended ? 'var(--accent-weak)' : 'var(--bg-elev)',
                }}
              >
                <div className="flex items-center gap-2 mb-2 flex-wrap">
                  <span className="text-[14px] font-semibold text-fg">{plan.name}</span>
                  {isCurrent && <span className="chip">Current plan</span>}
                  {plan.recommended && !isCurrent && (
                    <span className="chip chip-accent">Recommended</span>
                  )}
                </div>
                <div className="mb-3">
                  {isEnterprise ? (
                    <div className="mono text-[22px] font-medium text-fg">Custom</div>
                  ) : (
                    <>
                      <div className="mono tnum text-[26px] font-semibold text-fg leading-none">
                        ${price}
                        <span className="text-[13px] text-fg-subtle font-normal ml-1">
                          /mo
                        </span>
                      </div>
                      {cycle === 'annual' && (
                        <div className="text-[11px] text-fg-subtle mt-1">
                          billed annually
                        </div>
                      )}
                    </>
                  )}
                </div>
                <ul className="flex-1 space-y-1.5 text-[12.5px] text-fg-muted mb-4">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <Check
                        size={12}
                        className="mt-[3px] shrink-0"
                        style={{ color: 'var(--success)' }}
                      />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className={isEnterprise ? 'btn btn-ghost' : 'btn btn-primary'}
                  onClick={() => {
                    if (isCurrent) return;
                    onSelect?.(plan.id);
                  }}
                  disabled
                  title={
                    isCurrent
                      ? undefined
                      : 'Billing and plan upgrades ship in v1.2'
                  }
                  style={{ opacity: isCurrent ? 0.5 : 0.6, cursor: 'not-allowed' }}
                >
                  {isCurrent
                    ? 'Current'
                    : isEnterprise
                      ? 'Contact sales'
                      : 'Upgrade'}
                </button>
              </div>
            );
          })}
        </div>
      </ModalBody>
      <ModalFooter onCancel={onClose} cancelLabel="Close" />
    </ModalShell>
  );
}
