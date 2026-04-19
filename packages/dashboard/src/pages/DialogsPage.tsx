import { useState, type ReactNode } from 'react';
import { SectionHeader, useToast } from '../components/ui/index.js';
import { ChangePasswordModal } from '../components/modals/ChangePasswordModal.js';
import { RejectLeadModal } from '../components/modals/RejectLeadModal.js';
import { CreateApiKeyModal } from '../components/modals/CreateApiKeyModal.js';
import { RevealKeyModal } from '../components/modals/RevealKeyModal.js';
import { RevokeKeyModal } from '../components/modals/RevokeKeyModal.js';
import { AddDocumentModal } from '../components/modals/AddDocumentModal.js';
import { ReindexKnowledgeModal } from '../components/modals/ReindexKnowledgeModal.js';
import { ManualLeadModal } from '../components/modals/ManualLeadModal.js';
import { ConnectIntegrationModal } from '../components/modals/ConnectIntegrationModal.js';
import { DisconnectIntegrationModal } from '../components/modals/DisconnectIntegrationModal.js';
import { EditSchedulerModal } from '../components/modals/EditSchedulerModal.js';
import { InviteTeammateModal } from '../components/modals/InviteTeammateModal.js';
import { DeleteWorkspaceModal } from '../components/modals/DeleteWorkspaceModal.js';
import { ExportConversationsModal } from '../components/modals/ExportConversationsModal.js';
import { UpgradePlanModal } from '../components/modals/UpgradePlanModal.js';

type ModalId =
  | 'createApiKey'
  | 'revealKey'
  | 'revokeKey'
  | 'changePassword'
  | 'addDoc'
  | 'reindex'
  | 'manualLead'
  | 'rejectLead'
  | 'editScheduler'
  | 'exportConvs'
  | 'connectIntegration'
  | 'disconnectIntegration'
  | 'inviteTeammate'
  | 'deleteWorkspace'
  | 'upgradePlan';

interface ModalTile {
  id: ModalId;
  name: string;
  description: string;
}

interface ModalGroup {
  title: string;
  tiles: ModalTile[];
}

const GROUPS: ModalGroup[] = [
  {
    title: 'Security',
    tiles: [
      {
        id: 'createApiKey',
        name: 'CreateApiKeyModal',
        description: 'Generate a publishable or secret key with label + expiry.',
      },
      {
        id: 'revealKey',
        name: 'RevealKeyModal',
        description: 'One-time secret reveal with save-confirmation gate.',
      },
      {
        id: 'revokeKey',
        name: 'RevokeKeyModal',
        description: 'Destroy a key with typed-slug confirmation.',
      },
      {
        id: 'changePassword',
        name: 'ChangePasswordModal',
        description: 'Update the signed-in user\'s password.',
      },
    ],
  },
  {
    title: 'Content',
    tiles: [
      {
        id: 'addDoc',
        name: 'AddDocumentModal',
        description: 'Paste, upload, or URL-fetch a new knowledge document.',
      },
      {
        id: 'reindex',
        name: 'ReindexKnowledgeModal',
        description: 'Re-embed documents into the vector store.',
      },
    ],
  },
  {
    title: 'Pipeline',
    tiles: [
      {
        id: 'manualLead',
        name: 'ManualLeadModal',
        description: 'Create a lead manually outside of chat capture.',
      },
      {
        id: 'rejectLead',
        name: 'RejectLeadModal',
        description: 'Reject a pending lead with a reason code.',
      },
      {
        id: 'editScheduler',
        name: 'EditSchedulerModal',
        description: 'Cadence, queue, retries, timeout for a job.',
      },
      {
        id: 'exportConvs',
        name: 'ExportConversationsModal',
        description: 'Download conversations as CSV / JSON / JSONL.',
      },
    ],
  },
  {
    title: 'Platform',
    tiles: [
      {
        id: 'connectIntegration',
        name: 'ConnectIntegrationModal',
        description: 'Connect a third-party platform — per-integration fields.',
      },
      {
        id: 'disconnectIntegration',
        name: 'DisconnectIntegrationModal',
        description: 'Sever credentials with typed-slug confirmation.',
      },
      {
        id: 'inviteTeammate',
        name: 'InviteTeammateModal',
        description: 'Invite teammates with role radio cards.',
      },
      {
        id: 'deleteWorkspace',
        name: 'DeleteWorkspaceModal',
        description: 'Tenant deletion — typed workspace-slug confirmation.',
      },
      {
        id: 'upgradePlan',
        name: 'UpgradePlanModal',
        description: 'Plan comparison grid with recommended chip.',
      },
    ],
  },
];

export function DialogsPage() {
  const { toast } = useToast();
  const [open, setOpen] = useState<ModalId | null>(null);
  const close = () => setOpen(null);
  const logSubmit = (name: string) => {
    toast.success(`[preview] ${name} submitted`);
    close();
  };

  return (
    <div className="cf-page">
      <SectionHeader
        kicker="Admin · Dev"
        title="Dialogs"
        subtitle="Modal gallery for QA and onboarding. Each tile opens the modal with fake data."
      />

      <div className="px-8 py-6 space-y-8">
        {GROUPS.map((group) => (
          <section key={group.title}>
            <div className="lbl mb-3">{group.title}</div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {group.tiles.map((tile) => (
                <Tile
                  key={tile.id}
                  name={tile.name}
                  description={tile.description}
                  onPreview={() => setOpen(tile.id)}
                />
              ))}
            </div>
          </section>
        ))}
      </div>

      <ChangePasswordModal open={open === 'changePassword'} onClose={close} />

      <RejectLeadModal
        open={open === 'rejectLead'}
        onClose={close}
        onConfirm={() => logSubmit('RejectLeadModal')}
        leadName="Alice Example"
        leadEmail="alice@example.com"
      />

      <CreateApiKeyModal
        open={open === 'createApiKey'}
        onClose={close}
        onSubmit={() => logSubmit('CreateApiKeyModal')}
      />

      <RevealKeyModal
        open={open === 'revealKey'}
        onClose={close}
        plaintextKey="sk_test_7d8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f"
        keyLabel="Production widget"
      />

      <RevokeKeyModal
        open={open === 'revokeKey'}
        onClose={close}
        onConfirm={() => logSubmit('RevokeKeyModal')}
        keyLabel="Production widget"
        keyPrefix="pk_live_"
      />

      <AddDocumentModal
        open={open === 'addDoc'}
        onClose={close}
        onSubmit={() => logSubmit('AddDocumentModal')}
      />

      <ReindexKnowledgeModal
        open={open === 'reindex'}
        onClose={close}
        onSubmit={() => logSubmit('ReindexKnowledgeModal')}
        docCount={42}
        failedCount={3}
      />

      <ManualLeadModal
        open={open === 'manualLead'}
        onClose={close}
        onSubmit={() => logSubmit('ManualLeadModal')}
      />

      <ConnectIntegrationModal
        open={open === 'connectIntegration'}
        onClose={close}
        integration="Shopify"
        onSubmit={() => logSubmit('ConnectIntegrationModal')}
        onTest={() => toast.info('[preview] Test connection fired')}
      />

      <DisconnectIntegrationModal
        open={open === 'disconnectIntegration'}
        onClose={close}
        onConfirm={() => logSubmit('DisconnectIntegrationModal')}
        integration="Shopify"
      />

      <EditSchedulerModal
        open={open === 'editScheduler'}
        onClose={close}
        onSubmit={() => logSubmit('EditSchedulerModal')}
        jobName="products-sync"
      />

      <InviteTeammateModal
        open={open === 'inviteTeammate'}
        onClose={close}
        onSubmit={() => logSubmit('InviteTeammateModal')}
      />

      <DeleteWorkspaceModal
        open={open === 'deleteWorkspace'}
        onClose={close}
        onConfirm={() => logSubmit('DeleteWorkspaceModal')}
        workspaceSlug="acme"
        conversationCount={1284}
        leadCount={316}
        documentCount={42}
      />

      <ExportConversationsModal
        open={open === 'exportConvs'}
        onClose={close}
        onSubmit={() => logSubmit('ExportConversationsModal')}
        estimatedCount={5200}
      />

      <UpgradePlanModal
        open={open === 'upgradePlan'}
        onClose={close}
        currentPlan="starter"
        onSelect={(planId) => {
          toast.success(`[preview] UpgradePlanModal · selected ${planId}`);
          close();
        }}
      />
    </div>
  );
}

function Tile({
  name,
  description,
  onPreview,
}: {
  name: string;
  description: string;
  onPreview: () => void;
}): ReactNode {
  return (
    <div className="cf-card p-4 flex flex-col gap-3">
      <div>
        <div className="text-[13.5px] font-medium text-fg mono">{name}</div>
        <div className="text-[12.5px] text-fg-muted mt-1 leading-snug">{description}</div>
      </div>
      <button
        type="button"
        className="btn btn-ghost mt-auto self-start"
        onClick={onPreview}
      >
        Preview
      </button>
    </div>
  );
}
