import { ExternalLink } from 'lucide-react';
import { getActiveAffiliateButtons } from '../config/affiliates';

export function AffiliateButtons() {
  const buttons = getActiveAffiliateButtons();

  return (
    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
      {buttons.length > 0 && (
        <div className="flex flex-wrap items-center gap-2.5">
          {buttons.map((btn) => (
            <a
              key={btn.id}
              href={btn.href}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[38px] text-xs font-semibold rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 hover:border-[#0F7A4A] hover:text-[#0F7A4A] dark:hover:border-emerald-400 dark:hover:text-emerald-400 transition-colors"
            >
              <span>{btn.label}</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>
          ))}
        </div>
      )}
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        18+ | Bet responsibly
      </p>
    </div>
  );
}
