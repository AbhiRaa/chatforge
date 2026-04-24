import { useEffect, useState } from 'react';
import { Upload, Link2 } from 'lucide-react';
import {
  ModalShell,
  ModalHeader,
  ModalBody,
  ModalFooter,
  PreviewBadge,
} from '../ui/index.js';

type Tab = 'paste' | 'upload' | 'url';

export type DocType = 'CUSTOM' | 'FAQ' | 'POLICY' | 'PRODUCT';

export interface AddDocumentPayload {
  title: string;
  type: DocType;
  content: string;
  language?: string;
  tags: string[];
  indexImmediately: boolean;
  sourceUrl?: string;
}

interface AddDocumentModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: AddDocumentPayload) => void;
  loading?: boolean;
  error?: string | null;
  prefillTitle?: string;
}

/**
 * Tab availability. Upload and URL are disabled until the corresponding
 * server pipelines ship — TODO-251.
 * - Upload: file-parsing (PDF/markdown/txt → text extraction) not implemented
 *   server-side. Modal's `canSubmit` also hardcodes false on this tab.
 * - URL: no server-side fetcher; the modal's "Fetch content" button was
 *   setting a fake placeholder string as `content` on submit.
 */
const TABS: ReadonlyArray<{ id: Tab; label: string; disabled: boolean }> = [
  { id: 'paste', label: 'Paste', disabled: false },
  { id: 'upload', label: 'Upload', disabled: true },
  { id: 'url', label: 'URL', disabled: true },
];

const TYPES: ReadonlyArray<{ id: DocType; label: string }> = [
  { id: 'FAQ', label: 'FAQ' },
  { id: 'POLICY', label: 'Policy' },
  { id: 'PRODUCT', label: 'Product' },
  { id: 'CUSTOM', label: 'Custom' },
];

const LANGUAGES: ReadonlyArray<string> = ['English', 'Hindi', 'Hinglish', 'Spanish', 'French'];

export function AddDocumentModal({
  open,
  onClose,
  onSubmit,
  loading = false,
  error = null,
  prefillTitle,
}: AddDocumentModalProps) {
  const [tab, setTab] = useState<Tab>('paste');
  const [title, setTitle] = useState('');
  const [type, setType] = useState<DocType>('CUSTOM');
  const [content, setContent] = useState('');
  const [language, setLanguage] = useState<string>('English');
  const [tagsInput, setTagsInput] = useState('');
  const [indexImmediately, setIndexImmediately] = useState(true);
  const [sourceUrl, setSourceUrl] = useState('');
  const [fetchedPreview, setFetchedPreview] = useState<string | null>(null);
  const [fetching, setFetching] = useState(false);

  useEffect(() => {
    if (!open) {
      setTab('paste');
      setTitle('');
      setType('CUSTOM');
      setContent('');
      setLanguage('English');
      setTagsInput('');
      setIndexImmediately(true);
      setSourceUrl('');
      setFetchedPreview(null);
      setFetching(false);
    } else if (prefillTitle) {
      setTitle(prefillTitle);
      setType('FAQ');
    }
  }, [open, prefillTitle]);

  const handleFetchUrl = async () => {
    if (!sourceUrl.trim()) return;
    setFetching(true);
    // Optimistic preview; the actual fetch happens server-side on submit.
    setTimeout(() => {
      setFetchedPreview(
        `Content will be fetched and chunked server-side from ${sourceUrl.trim()} when you submit.`,
      );
      setFetching(false);
    }, 400);
  };

  const tags = tagsInput
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const canSubmit = (() => {
    if (!title.trim() || loading) return false;
    if (tab === 'paste') return content.trim().length > 0;
    if (tab === 'url') return sourceUrl.trim().length > 0;
    return false; // upload tab submits via its own handler
  })();

  const submit = () => {
    if (!canSubmit) return;
    onSubmit({
      title: title.trim(),
      type,
      content: tab === 'paste' ? content : fetchedPreview ?? '',
      language,
      tags,
      indexImmediately,
      sourceUrl: tab === 'url' ? sourceUrl.trim() : undefined,
    });
  };

  return (
    <ModalShell open={open} onClose={onClose} size="default" labelledBy="add-doc-title">
      <ModalHeader
        kind={null}
        title="Add knowledge document"
        subtitle="Paste, upload, or pull from a URL."
        titleId="add-doc-title"
      />
      <ModalBody>
        <div className="field">
          {/* Inline tab row (not the shared SegmentedControl) so disabled
              tabs can carry a Preview badge. */}
          <div className="seg flex h-9 p-0.5 text-[12px]" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                disabled={t.disabled}
                onClick={() => {
                  if (!t.disabled) setTab(t.id);
                }}
                className={`${tab === t.id ? 'is-active' : ''} px-3 rounded-[5px] whitespace-nowrap inline-flex items-center gap-1.5 ${
                  t.disabled ? 'opacity-60 cursor-not-allowed' : ''
                }`.trim()}
                title={t.disabled ? 'Coming soon — backend pipeline in progress' : undefined}
              >
                {t.label}
                {t.disabled && <PreviewBadge />}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label htmlFor="doc-title">Title</label>
          <input
            id="doc-title"
            className="input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Shipping policy"
            autoFocus
          />
        </div>

        <div className="field">
          <label htmlFor="doc-type">Type</label>
          <select
            id="doc-type"
            className="input"
            value={type}
            onChange={(e) => setType(e.target.value as DocType)}
          >
            {TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        {tab === 'paste' && (
          <>
            <div className="field">
              <label htmlFor="doc-content">Content</label>
              <textarea
                id="doc-content"
                className="input mono"
                rows={10}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Paste the full text. It will be chunked and embedded automatically."
                style={{ fontSize: 12.5 }}
              />
            </div>
            <div className="field-row">
              <div>
                <label htmlFor="doc-language">Language</label>
                <select
                  id="doc-language"
                  className="input"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                >
                  {LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="doc-tags">Tags</label>
                <input
                  id="doc-tags"
                  className="input"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="shipping, returns, bulk"
                />
              </div>
            </div>
          </>
        )}

        {tab === 'upload' && (
          <div className="field">
            <label>File</label>
            <label
              htmlFor="doc-upload"
              className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed cursor-pointer"
              style={{
                padding: '32px 16px',
                borderColor: 'var(--line-strong)',
                background: 'var(--bg-sunken)',
              }}
            >
              <Upload size={20} className="text-fg-subtle" />
              <div className="text-[13px] text-fg">Drag a file here</div>
              <div className="text-[11.5px] text-fg-subtle">
                or click to browse — .md, .txt, .pdf
              </div>
              <input
                id="doc-upload"
                type="file"
                accept=".md,.txt,.pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    if (!title) setTitle(file.name.replace(/\.[^.]+$/, ''));
                    file.text().then(setContent).catch(() => {
                      /* pdf parsing happens server-side */
                    });
                  }
                }}
              />
            </label>
            {content && (
              <div className="hint">
                Loaded {content.length.toLocaleString()} characters — switch to Paste tab to
                review.
              </div>
            )}
          </div>
        )}

        {tab === 'url' && (
          <div className="field">
            <label htmlFor="doc-url">URL</label>
            <div className="flex gap-2">
              <input
                id="doc-url"
                className="input"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://example.com/policy"
              />
              <button
                type="button"
                className="btn btn-ghost shrink-0"
                onClick={handleFetchUrl}
                disabled={!sourceUrl.trim() || fetching}
              >
                <Link2 size={14} />
                {fetching ? 'Fetching…' : 'Fetch content'}
              </button>
            </div>
            {fetchedPreview && (
              <div
                className="mt-2 rounded-md p-3 text-[12.5px]"
                style={{
                  background: 'var(--bg-sunken)',
                  color: 'var(--fg-muted)',
                  border: '1px solid var(--line)',
                }}
              >
                {fetchedPreview}
              </div>
            )}
          </div>
        )}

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
        primaryLabel="Add document"
        onPrimary={submit}
        onCancel={onClose}
        primaryDisabled={!canSubmit}
        primaryLoading={loading}
        extra={
          <label
            className="flex items-center gap-2 text-[12.5px]"
            style={{ color: 'var(--fg-muted)' }}
          >
            <input
              type="checkbox"
              checked={indexImmediately}
              onChange={(e) => setIndexImmediately(e.target.checked)}
            />
            <span>Index immediately</span>
          </label>
        }
      />
    </ModalShell>
  );
}
