import { useEffect, useState } from 'react';
import { CheckCircle, Copy, Check, Download } from 'lucide-react';
import {
  ModalShell,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Callout,
  useToast,
} from '../ui/index.js';

interface RevealKeyModalProps {
  open: boolean;
  onClose: () => void;
  plaintextKey: string;
  keyLabel?: string | null;
}

export function RevealKeyModal({
  open,
  onClose,
  plaintextKey,
  keyLabel,
}: RevealKeyModalProps) {
  const { toast } = useToast();
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setSaved(false);
      setCopied(false);
    }
  }, [open]);

  const handleCopy = async () => {
    if (!plaintextKey) return;
    try {
      await navigator.clipboard.writeText(plaintextKey);
      setCopied(true);
      toast.success('Key copied to clipboard');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Copy failed — select the key and copy manually.');
    }
  };

  const handleDownload = () => {
    const envName = keyLabel
      ? keyLabel.toUpperCase().replace(/[^A-Z0-9]/g, '_').replace(/^_+|_+$/g, '') ||
        'CHATFORGE_API_KEY'
      : 'CHATFORGE_API_KEY';
    const content = `# ChatForge API key\n${envName}=${plaintextKey}\n`;
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = '.env';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <ModalShell open={open} onClose={onClose} size="default" labelledBy="reveal-key-title">
      <ModalHeader
        icon={<CheckCircle size={16} />}
        kind="success"
        title="Your API key is ready"
        subtitle="Copy this key now — it won't be shown again."
        titleId="reveal-key-title"
      />
      <ModalBody>
        <div className="mb-4">
          <Callout kind="accent">
            Store this in a password manager or environment variable.
          </Callout>
        </div>

        <div
          className="reveal-key"
          style={{
            background: '#0b0b0a',
            color: '#f7a868',
            fontSize: 13,
            padding: '14px 16px',
            borderColor: 'transparent',
            whiteSpace: 'nowrap',
            overflowX: 'auto',
          }}
        >
          {plaintextKey}
        </div>

        <div className="mt-3 flex items-center gap-2">
          <button type="button" className="btn btn-ghost" onClick={handleCopy}>
            {copied ? (
              <>
                <Check size={14} /> Copied
              </>
            ) : (
              <>
                <Copy size={14} /> Copy
              </>
            )}
          </button>
          <button type="button" className="btn btn-ghost" onClick={handleDownload}>
            <Download size={14} /> Download .env
          </button>
        </div>
      </ModalBody>
      <ModalFooter
        primaryLabel="Done"
        onPrimary={onClose}
        primaryDisabled={!saved}
        extra={
          <label
            className="flex items-center gap-2 text-[12.5px]"
            style={{ color: 'var(--fg-muted)' }}
          >
            <input
              type="checkbox"
              checked={saved}
              onChange={(e) => setSaved(e.target.checked)}
            />
            <span>I've saved this key somewhere safe</span>
          </label>
        }
      />
    </ModalShell>
  );
}
