import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, Loader2, MessageCircle, Share2, X } from 'lucide-react';
import {
  buildSlipItems,
  formatSlipTextSummary,
  renderPredictionSlipPng,
  type SlipScope,
} from '../lib/slipCard';
import type { Fixture, LeaderboardEntry, Prediction, UserProfile } from '../types';

interface PredictionSlipModalProps {
  profile: UserProfile | null;
  entry?: LeaderboardEntry;
  fixtures: Fixture[];
  predictions: Prediction[];
  hitRate: number;
  hasSettled: boolean;
  onClose: () => void;
}

export function PredictionSlipModal({
  profile,
  entry,
  fixtures,
  predictions,
  hitRate,
  hasSettled,
  onClose,
}: PredictionSlipModalProps) {
  const activeItems = useMemo(
    () => buildSlipItems(predictions, fixtures, 'active'),
    [predictions, fixtures],
  );
  const allItems = useMemo(
    () => buildSlipItems(predictions, fixtures, 'all'),
    [predictions, fixtures],
  );

  const [scope, setScope] = useState<SlipScope>(() =>
    activeItems.length > 0 ? 'active' : 'all',
  );
  const [blob, setBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [rendering, setRendering] = useState(true);
  const [renderError, setRenderError] = useState('');
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState(false);

  const items = scope === 'active' ? activeItems : allItems;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setRendering(true);
    setRenderError('');
    setNotice('');

    renderPredictionSlipPng({
      profile,
      entry,
      items,
      scope,
      hitRate,
      hasSettled,
    })
      .then((nextBlob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(nextBlob);
        setBlob(nextBlob);
        setPreviewUrl(objectUrl);
      })
      .catch(() => {
        if (!active) return;
        setRenderError('Could not generate the slip image right now.');
      })
      .finally(() => {
        if (active) setRendering(false);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [entry, hasSettled, hitRate, items, profile, scope]);

  const fileName = `alpha-odds-${scope}-slip-${new Date().toISOString().slice(0, 10)}.png`;

  const handleDownload = () => {
    if (!blob || !previewUrl) return;
    const link = document.createElement('a');
    link.href = previewUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setNotice('Slip card saved as PNG.');
  };

  const handleCopyText = async () => {
    const text = formatSlipTextSummary({
      profile,
      entry,
      items,
      scope,
      hitRate,
      hasSettled,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setNotice('Formatted slip summary copied to clipboard.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setNotice('Unable to copy automatically. Download the PNG card instead.');
    }
  };

  const handleShare = async () => {
    const text = formatSlipTextSummary({
      profile,
      entry,
      items,
      scope,
      hitRate,
      hasSettled,
    });
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        if (blob && typeof File !== 'undefined') {
          const file = new File([blob], fileName, { type: 'image/png' });
          if (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] })) {
            await navigator.share({
              title: 'Alpha Odds Prediction Slip',
              text: scope === 'active' ? 'My active matchday picks on Alpha Odds.' : 'My Alpha Odds prediction record.',
              files: [file],
            });
            setNotice('Slip card shared.');
            return;
          }
        }
        await navigator.share({
          title: 'Alpha Odds Prediction Slip',
          text,
        });
        setNotice('Slip summary shared.');
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    await handleCopyText();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share or download prediction slip"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[92vh] bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Matchday Prediction Slip
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Download as a high-resolution PNG card or share directly.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close prediction slip modal"
            className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scope switcher */}
        <div className="px-5 pt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setScope('active')}
              disabled={activeItems.length === 0}
              className={`px-3 py-1.5 min-h-[34px] text-xs font-semibold rounded-md transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                scope === 'active'
                  ? 'bg-white dark:bg-slate-950 text-[#0A7B48] dark:text-emerald-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Active Slip ({activeItems.length})
            </button>
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`px-3 py-1.5 min-h-[34px] text-xs font-semibold rounded-md transition-all cursor-pointer ${
                scope === 'all'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              All Picks ({allItems.length})
            </button>
          </div>
          {notice && (
            <p className="text-xs font-medium text-[#0A7B48] dark:text-emerald-400">{notice}</p>
          )}
        </div>

        {/* Live slip preview */}
        <div className="p-5 overflow-y-auto flex-1 flex items-center justify-center bg-slate-100/70 dark:bg-slate-950/60 mt-4 border-y border-slate-200/80 dark:border-slate-800">
          {rendering ? (
            <div className="py-16 text-center">
              <Loader2 className="w-6 h-6 mx-auto text-[#0A7B48] dark:text-emerald-400 animate-spin" />
              <p className="mt-2.5 text-xs text-slate-600 dark:text-slate-400">Formatting slip card...</p>
            </div>
          ) : renderError ? (
            <p className="py-12 text-sm text-slate-600 dark:text-slate-400">{renderError}</p>
          ) : (
            <img
              src={previewUrl}
              alt="Formatted Alpha Odds prediction slip card preview"
              className="w-full max-w-[560px] h-auto rounded-lg shadow-xl border border-emerald-950/20"
            />
          )}
        </div>

        {/* Action footer */}
        <div className="px-5 py-4 flex flex-wrap items-center justify-end gap-2.5 bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={() => void handleCopyText()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#0A7B48] dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy Text'}
          </button>
          <button
            type="button"
            onClick={() => void handleShare()}
            disabled={rendering || items.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            Share Slip
          </button>
          {items.length > 0 && (
            <a
              href={`https://wa.me/?text=${encodeURIComponent(
                formatSlipTextSummary({
                  profile,
                  entry,
                  items,
                  scope,
                  hitRate,
                  hasSettled,
                }),
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-white bg-[#178742] hover:bg-[#126D35] rounded-md transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              WhatsApp
            </a>
          )}
          <button
            type="button"
            onClick={handleDownload}
            disabled={rendering || !blob || items.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-[#0A7B48] hover:bg-[#08653B] dark:bg-emerald-600 dark:hover:bg-emerald-500 rounded-md disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download PNG
          </button>
        </div>
      </div>
    </div>
  );
}
