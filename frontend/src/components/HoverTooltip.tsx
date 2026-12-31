import React from 'react';
import { Code2, Layers, MapPin, Tag } from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import { HoverInspectorInfo } from '../types/analysis';

interface HoverTooltipProps {
  info: HoverInspectorInfo | null;
}

export const HoverTooltip: React.FC<HoverTooltipProps> = ({ info }) => {
  const { t } = useI18n();
  if (!info) return null;

  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 900;
  const cardWidth = 420;
  const estimatedHeight = 290;

  let left = info.x + 16;
  let top = info.y + 16;
  if (left + cardWidth > viewportW - 16) {
    left = Math.max(16, info.x - cardWidth - 16);
  }
  if (top + estimatedHeight > viewportH - 16) {
    top = Math.max(16, viewportH - estimatedHeight - 16);
  }

  const { location } = info;

  return (
    <div
      style={{ left, top, width: cardWidth }}
      className="fixed z-50 pointer-events-none rounded-xl border border-sherlock-200 dark:border-[#2B4256] bg-white/95 dark:bg-sherlock-900/95 backdrop-blur-md shadow-corp-lg dark:shadow-2xl dark:shadow-black/70 p-3.5 text-xs text-sherlock-800 dark:text-slate-200 transition-opacity duration-100"
    >
      {/* Header: Object Type + Line Span */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-sherlock-200/80 dark:border-[#213344]">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="px-2 py-0.5 rounded-md font-semibold uppercase tracking-wider text-[10px] bg-sherlock-800 text-white dark:bg-sherlock-500/25 dark:text-sky-200 border border-sherlock-800 dark:border-sherlock-400/40">
            {info.objectTypeLabel}
          </span>
          {info.subtypeLabel && (
            <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-sherlock-50 text-sherlock-700 border border-sherlock-200 dark:bg-[#182836] dark:text-slate-300 dark:border-[#2A3F52]">
              {info.subtypeLabel}
            </span>
          )}
        </div>
        <span className="flex items-center gap-1 font-mono font-semibold text-[10px] text-amber-800 bg-amber-50 border border-amber-300 dark:text-amber-300 dark:bg-amber-500/10 dark:border-amber-500/30 px-1.5 py-0.5 rounded">
          <MapPin className="w-3 h-3" />
          L{location.start_line}:{location.start_col}
          {location.end_line !== location.start_line ? `–L${location.end_line}` : ''}
        </span>
      </div>

      {/* Metadata Grid: Name, Alias, Origin */}
      <div className="mt-2.5 space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <span className="text-slate-500 dark:text-slate-400 shrink-0">{t('hover.name')}</span>
          <span className="font-mono font-semibold text-sherlock-800 dark:text-white text-right break-all">
            {info.fullName || info.name}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1 shrink-0">
            <Tag className="w-3 h-3 text-sherlock-600 dark:text-sherlock-400" /> {t('hover.alias')}
          </span>
          <span className="font-mono font-medium text-sherlock-700 dark:text-sky-300">
            {info.alias ? `AS ${info.alias}` : t('hover.noAlias')}
          </span>
        </div>

        <div className="flex items-start justify-between gap-2">
          <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1 shrink-0">
            <Layers className="w-3 h-3 text-emerald-600 dark:text-emerald-400" /> {t('hover.origin')}
          </span>
          <span className="text-sherlock-800 dark:text-slate-200 text-right">{info.origin}</span>
        </div>

        {info.extraDetail && (
          <div className="pt-1 text-[11px] text-amber-900 dark:text-amber-200/90 font-mono bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-500/20 rounded px-2 py-1 break-words">
            {info.extraDetail}
          </div>
        )}
      </div>

      {/* Exact SQL Snippet */}
      <div className="mt-2.5">
        <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 mb-1">
          <span className="flex items-center gap-1 font-semibold uppercase tracking-wider text-sherlock-700 dark:text-slate-300">
            <Code2 className="w-3 h-3 text-sherlock-600 dark:text-sherlock-400" /> {t('hover.exactSnippet')}
          </span>
          <span className="text-sherlock-600 dark:text-sherlock-400 font-medium">
            {t('hover.clickToJump')}
          </span>
        </div>
        <pre className="max-h-40 overflow-hidden rounded-lg bg-sherlock-50 dark:bg-sherlock-950 border border-sherlock-200 dark:border-[#1E2E3D] p-2.5 font-mono text-[11px] leading-relaxed text-sherlock-800 dark:text-sky-100 whitespace-pre-wrap break-words">
          {location.sql_snippet}
        </pre>
      </div>
    </div>
  );
};
