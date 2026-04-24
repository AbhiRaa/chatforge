import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  ModalShell,
  ModalHeader,
  ModalBody,
  ModalFooter,
  RadioCard,
  Callout,
} from '../ui/index.js';

type Scope = 'all' | 'failed' | 'products';

interface ReindexKnowledgeModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: { scope: Scope; model: string }) => void;
  docCount: number;
  failedCount: number;
  loading?: boolean;
}

const EMBEDDING_MODELS = [
  'text-embedding-3-small',
  'text-embedding-3-large',
];

export function ReindexKnowledgeModal({
  open,
  onClose,
  onSubmit,
  docCount,
  failedCount,
  loading = false,
}: ReindexKnowledgeModalProps) {
  const [scope, setScope] = useState<Scope>('all');
  const [model, setModel] = useState(EMBEDDING_MODELS[0]!);

  useEffect(() => {
    if (!open) {
      setScope('all');
      setModel(EMBEDDING_MODELS[0]!);
    }
  }, [open]);

  return (
    <ModalShell open={open} onClose={onClose} size="sm" labelledBy="reindex-title">
      <ModalHeader
        icon={<RefreshCw size={16} />}
        kind="accent"
        title="Resync knowledge base"
        subtitle="Re-embed documents into the vector store."
        titleId="reindex-title"
      />
      <ModalBody>
        <div className="field">
          <label>Scope</label>
          <div className="flex flex-col gap-2">
            <RadioCard
              selected={scope === 'all'}
              onClick={() => setScope('all')}
              title="All documents"
              subtitle={`Rebuild all ${docCount} document${docCount === 1 ? '' : 's'}`}
            />
            <RadioCard
              selected={scope === 'failed'}
              onClick={() => setScope('failed')}
              title="Failed only"
              subtitle={`Retry ${failedCount} failed indexing attempt${failedCount === 1 ? '' : 's'}`}
            />
            <RadioCard
              selected={scope === 'products'}
              onClick={() => setScope('products')}
              title="Products only"
              subtitle="Sync product catalog from WooCommerce"
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="reindex-model">Embedding model</label>
          <select
            id="reindex-model"
            className="input"
            value={model}
            onChange={(e) => setModel(e.target.value)}
          >
            {EMBEDDING_MODELS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <Callout kind="warn">
          Large resyncs may take up to 30 minutes. Your bot stays online during reindexing.
        </Callout>
      </ModalBody>
      <ModalFooter
        primaryLabel="Start resync"
        onPrimary={() => onSubmit({ scope, model })}
        onCancel={onClose}
        primaryLoading={loading}
      />
    </ModalShell>
  );
}
