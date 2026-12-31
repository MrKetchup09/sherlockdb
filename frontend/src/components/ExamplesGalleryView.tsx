import React, { useMemo, useRef, useState } from 'react';
import { Check, Copy, FileUp, Play, Search, X } from 'lucide-react';
import { DialectInfo, SampleQuery } from '../types/analysis';
import { useI18n } from '../context/I18nContext';
import { tokenizeSqlLine } from '../utils/sqlQuickInspector';

interface ExamplesGalleryViewProps {
  examples: SampleQuery[];
  dialects: DialectInfo[];
  onLoadExample: (sample: SampleQuery) => void;
  onUploadFile: (file: File) => void;
}

const TOKEN_CLASSES: Record<string, string> = {
  keyword: 'text-sky-300 font-medium',
  string: 'text-emerald-300',
  comment: 'text-slate-500 italic',
  number: 'text-amber-300',
  identifier: 'text-slate-100',
  plain: 'text-slate-300',
};

export const ExamplesGalleryView: React.FC<ExamplesGalleryViewProps> = ({
  examples,
  dialects,
  onLoadExample,
  onUploadFile,
}) => {
  const { t } = useI18n();
  const [selectedDialect, setSelectedDialect] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const dialectNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of dialects) map.set(d.id, d.name);
    return map;
  }, [dialects]);

  const availableDialects = useMemo(
    () => Array.from(new Set(examples.map((e) => e.dialect))),
    [examples]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return examples.filter((ex) => {
      if (selectedDialect !== 'all' && ex.dialect !== selectedDialect) return false;
      if (!q) return true;
      return (
        ex.title.toLowerCase().includes(q) ||
        ex.description.toLowerCase().includes(q) ||
        ex.dialect.toLowerCase().includes(q) ||
        ex.highlights.some((h) => h.toLowerCase().includes(q)) ||
        ex.sql.toLowerCase().includes(q)
      );
    });
  }, [examples, selectedDialect, search]);

  const handleCopy = async (sample: SampleQuery) => {
    try {
      await navigator.clipboard.writeText(sample.sql);
      setCopiedId(sample.id);
      setTimeout(() => setCopiedId((prev) => (prev === sample.id ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadFile(file);
      e.target.value = '';
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto sdb-page">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 lg:py-10 space-y-6">
        {/* Clean flat header (no heavy card wrapper or pill badge) */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[var(--border)]">
          <div className="space-y-1">
            <h1 className="sdb-page-title">{t('ex.title')}</h1>
            <p className="text-sm sdb-muted">{t('ex.subtitle')}</p>
          </div>

          <div className="shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".sql,.ddl,.dml,.prc,.fnc,.pkb,.pks,.vw,.txt"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="sdb-btn sdb-btn-secondary h-9 px-3.5"
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>{t('ex.uploadMine')}</span>
            </button>
          </div>
        </div>

        {/* Filter Toolbar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setSelectedDialect('all')}
              className={`h-8 px-3 rounded-md text-xs font-medium border transition-colors ${
                selectedDialect === 'all'
                  ? 'bg-[var(--accent)] text-[var(--on-accent)] border-transparent'
                  : 'bg-[var(--surface)] text-[var(--ink-secondary)] border-[var(--border)] hover:bg-[var(--surface-raised)] hover:text-[var(--ink)]'
              }`}
            >
              {t('ex.all')} <span className="ml-1 opacity-75 tabular-nums">{examples.length}</span>
            </button>
            {availableDialects.map((d) => {
              const count = examples.filter((e) => e.dialect === d).length;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => setSelectedDialect(d)}
                  className={`h-8 px-3 rounded-md text-xs font-medium border transition-colors ${
                    selectedDialect === d
                      ? 'bg-[var(--accent)] text-[var(--on-accent)] border-transparent'
                      : 'bg-[var(--surface)] text-[var(--ink-secondary)] border-[var(--border)] hover:bg-[var(--surface-raised)] hover:text-[var(--ink)]'
                  }`}
                >
                  {dialectNameMap.get(d) || d.toUpperCase()}{' '}
                  <span className="ml-1 opacity-75 tabular-nums">{count}</span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-3.5 h-3.5 text-[var(--ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('ex.searchPlaceholder')}
              className="sdb-input pl-8 pr-7"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--ink-muted)] hover:text-[var(--ink)]"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Grid */}
        {filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--border-strong)] py-16 text-center">
            <p className="text-sm font-medium text-[var(--ink)]">{t('ex.emptyTitle')}</p>
            <p className="text-xs sdb-muted mt-1">{t('ex.emptySub')}</p>
          </div>
        ) : (
          <div className="grid lg:grid-cols-2 gap-4">
            {filtered.map((sample) => {
              const lines = sample.sql.trim().split(/\r?\n/);
              const previewLines = lines.slice(0, 8);

              return (
                <article
                  key={sample.id}
                  onClick={() => onLoadExample(sample)}
                  className="group cursor-pointer sdb-panel hover:border-[var(--border-strong)] overflow-hidden flex flex-col justify-between transition-colors"
                >
                  <div className="p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[var(--ink-secondary)]">
                        {dialectNameMap.get(sample.dialect) || sample.dialect}
                      </span>
                      <span className="sdb-muted tabular-nums">
                        {lines.length} {t('home.examples.lines')}
                      </span>
                    </div>

                    <div>
                      <h2 className="text-[15px] font-semibold text-[var(--ink)] leading-snug tracking-tight">
                        {sample.title}
                      </h2>
                      <p className="text-[13px] sdb-muted mt-1 leading-relaxed">
                        {sample.description}
                      </p>
                    </div>

                    {/* Clean syntax-highlighted preview */}
                    <div className="rounded-lg bg-[#0D151C] border border-[#1E2E3D] overflow-hidden">
                      <div className="px-3 py-1.5 bg-[#111B24] border-b border-[#1E2E3D] flex items-center justify-between">
                        <span className="text-[11px] font-mono text-slate-400">
                          {sample.id}.sql
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCopy(sample);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-300 hover:text-white transition-colors"
                        >
                          {copiedId === sample.id ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              <span className="text-emerald-400">{t('ex.copied')}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>{t('ex.copy')}</span>
                            </>
                          )}
                        </button>
                      </div>
                      <pre className="p-3 text-[11.5px] font-mono overflow-x-auto leading-relaxed max-h-[168px]">
                        <code>
                          {previewLines.map((line, lineIdx) => (
                            <div key={lineIdx} className="whitespace-pre">
                              {tokenizeSqlLine(line).map((tok, tokIdx) => (
                                <span
                                  key={tokIdx}
                                  className={TOKEN_CLASSES[tok.type] || 'text-slate-200'}
                                >
                                  {tok.text}
                                </span>
                              ))}
                            </div>
                          ))}
                        </code>
                        {lines.length > 8 && (
                          <span className="block text-slate-500 mt-1 text-[11px]">
                            … +{lines.length - 8} {t('ex.moreLines')}
                          </span>
                        )}
                      </pre>
                    </div>
                  </div>

                  <div className="px-5 py-3 border-t border-[var(--border)] bg-[var(--surface-raised)]/60 flex items-center justify-between gap-3">
                    <span className="text-xs sdb-muted">{t('ex.footerNote')}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onLoadExample(sample);
                      }}
                      className="sdb-btn sdb-btn-primary h-8 px-3"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>{t('repo.openInTab')}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
