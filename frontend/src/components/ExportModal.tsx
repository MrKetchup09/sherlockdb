import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  FileImage,
  FileText,
  Gauge,
  Image as ImageIcon,
  Lock,
  Maximize,
  Sparkles,
  X,
} from 'lucide-react';
import { isExportFormatAllowed } from '../config/plans';
import { useAuth } from '../context/AuthContext';
import { TranslationKey, useI18n } from '../context/I18nContext';
import { useTheme } from '../context/ThemeContext';
import { AnalyzeResponse } from '../types/analysis';
import {
  DiagramExportContext,
  estimateExportDimensions,
  ExportBackground,
  ExportCaptureScope,
  exportDiagram,
  ExportFormat,
  PdfPageSize,
} from '../utils/diagramExporter';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  exportContext: DiagramExportContext | null;
  analysis: AnalyzeResponse | null;
  currentFilename: string | null;
  onUpgradeRequested?: () => void;
}

const FORMAT_CARDS: {
  id: ExportFormat;
  labelKey: TranslationKey;
  ext: string;
  descKey: TranslationKey;
  supportsQuality: boolean;
  supportsTransparency: boolean;
}[] = [
  {
    id: 'pdf',
    labelKey: 'exp.fmt.pdf.label',
    ext: '.pdf',
    descKey: 'exp.fmt.pdf.desc',
    supportsQuality: true,
    supportsTransparency: false,
  },
  {
    id: 'png',
    labelKey: 'exp.fmt.png.label',
    ext: '.png',
    descKey: 'exp.fmt.png.desc',
    supportsQuality: false,
    supportsTransparency: true,
  },
  {
    id: 'jpeg',
    labelKey: 'exp.fmt.jpeg.label',
    ext: '.jpg',
    descKey: 'exp.fmt.jpeg.desc',
    supportsQuality: true,
    supportsTransparency: false,
  },
  {
    id: 'webp',
    labelKey: 'exp.fmt.webp.label',
    ext: '.webp',
    descKey: 'exp.fmt.webp.desc',
    supportsQuality: true,
    supportsTransparency: true,
  },
  {
    id: 'svg',
    labelKey: 'exp.fmt.svg.label',
    ext: '.svg',
    descKey: 'exp.fmt.svg.desc',
    supportsQuality: false,
    supportsTransparency: true,
  },
];

const RESOLUTION_PRESETS: { value: number; labelKey: TranslationKey }[] = [
  { value: 1, labelKey: 'exp.res.1' },
  { value: 2, labelKey: 'exp.res.2' },
  { value: 3, labelKey: 'exp.res.3' },
  { value: 4, labelKey: 'exp.res.4' },
];

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  exportContext,
  analysis,
  currentFilename,
  onUpgradeRequested,
}) => {
  const { isDark } = useTheme();
  const { currentPlan } = useAuth();
  const { locale, t } = useI18n();
  const [format, setFormat] = useState<ExportFormat>(
    isExportFormatAllowed(currentPlan, 'pdf') ? 'pdf' : 'png'
  );
  const [resolutionScale, setResolutionScale] = useState<number>(2);
  const [qualityPercent, setQualityPercent] = useState<number>(92);
  const [scope, setScope] = useState<ExportCaptureScope>('full');
  const [background, setBackground] = useState<ExportBackground>(isDark ? 'dark' : 'light');
  const [pdfPageSize, setPdfPageSize] = useState<PdfPageSize>('auto_fit');
  const [includePdfHeader, setIncludePdfHeader] = useState<boolean>(true);

  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // Sync default export background & allowed format when modal opens
  useEffect(() => {
    if (isOpen) {
      setBackground(isDark ? 'dark' : 'light');
      if (!isExportFormatAllowed(currentPlan, format)) {
        setFormat('png');
      }
    }
  }, [isOpen, isDark, currentPlan, format]);

  const activeFormatMeta = useMemo(
    () => FORMAT_CARDS.find((f) => f.id === format) || FORMAT_CARDS[0],
    [format]
  );

  const dims = useMemo(
    () => estimateExportDimensions(exportContext, scope, resolutionScale),
    [exportContext, scope, resolutionScale, isOpen]
  );

  if (!isOpen) return null;

  const qualityLabel =
    qualityPercent >= 95
      ? t('exp.qualMax')
      : qualityPercent >= 80
      ? t('exp.qualHigh')
      : qualityPercent >= 55
      ? t('exp.qualMed')
      : t('exp.qualLight');

  const handleRunExport = async () => {
    if (!exportContext) return;
    setIsExporting(true);
    setExportError(null);
    try {
      const fallbackOpaque: ExportBackground = isDark ? 'dark' : 'light';
      await exportDiagram(
        exportContext,
        {
          format,
          resolutionScale,
          qualityPercent,
          scope,
          background:
            !activeFormatMeta.supportsTransparency && background === 'transparent'
              ? fallbackOpaque
              : background,
          pdfPageSize,
          includePdfHeader,
          locale,
        },
        analysis,
        currentFilename
      );
      onClose();
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : locale === 'es'
          ? 'Ocurrió un error al exportar el diagrama.'
          : 'An error occurred while exporting the diagram.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      className="sdb-modal-backdrop select-none animate-fade-up"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="sdb-modal-panel max-w-xl"
      >
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-sherlock-200 dark:border-[#1F3140] bg-sherlock-50/80 dark:bg-sherlock-950/70 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-sherlock-800 dark:bg-sherlock-500/20 border border-sherlock-800 dark:border-sherlock-400/35 flex items-center justify-center text-white dark:text-sky-300">
              <Download className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-sherlock-800 dark:text-white">
                {t('exp.title')}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('exp.subtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-sherlock-800 hover:bg-sherlock-100 dark:hover:text-white dark:hover:bg-[#1A2B39] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 space-y-4 max-h-[78vh] overflow-y-auto text-xs">
          {/* 1. Format Selection */}
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-sherlock-700 dark:text-slate-300 mb-2">
              {t('exp.step1')}
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {FORMAT_CARDS.map((f) => {
                const selected = format === f.id;
                const allowed = isExportFormatAllowed(currentPlan, f.id);
                const Icon = f.id === 'pdf' ? FileText : f.id === 'svg' ? FileImage : ImageIcon;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      if (!allowed) {
                        onClose();
                        onUpgradeRequested?.();
                        return;
                      }
                      setFormat(f.id);
                      if (!f.supportsTransparency && background === 'transparent') {
                        setBackground(isDark ? 'dark' : 'light');
                      }
                    }}
                    className={`relative p-2.5 rounded-xl border text-left transition-all flex flex-col justify-between gap-1.5 ${
                      !allowed
                        ? 'opacity-65 bg-sherlock-50/50 border-dashed border-sherlock-300 text-slate-500 dark:bg-sherlock-950/50 dark:border-[#243748] dark:text-slate-400 hover:opacity-100'
                        : selected
                        ? 'bg-sherlock-800 border-sherlock-800 text-white shadow-corp-md dark:bg-sherlock-500/20 dark:border-sherlock-400 dark:text-white'
                        : 'bg-sherlock-50/70 hover:bg-sherlock-100/70 border-sherlock-200 text-sherlock-800 dark:bg-sherlock-950/70 dark:hover:bg-[#182734] dark:border-[#223545] dark:text-slate-300'
                    }`}
                  >
                    {!allowed && (
                      <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[8.5px] font-bold uppercase bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                        <Lock className="w-2.5 h-2.5" /> PRO
                      </span>
                    )}
                    <div className="flex items-center justify-between">
                      <Icon
                        className={`w-4 h-4 ${
                          selected
                            ? 'text-sky-200 dark:text-sky-300'
                            : 'text-sherlock-600 dark:text-slate-400'
                        }`}
                      />
                      <span
                        className={`font-mono text-[10px] ${
                          selected ? 'text-slate-200 dark:text-slate-300' : 'text-slate-400'
                        }`}
                      >
                        {f.ext}
                      </span>
                    </div>
                    <div className="font-semibold text-[11.5px] leading-tight">{t(f.labelKey)}</div>
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              {t(activeFormatMeta.descKey)}
            </p>
          </div>

          {/* 2. Capture Scope & Background */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-sherlock-700 dark:text-slate-300 mb-1.5">
                {t('exp.step2Scope')}
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setScope('full')}
                  className={`px-2.5 py-2 rounded-lg border text-[11px] font-semibold transition-colors ${
                    scope === 'full'
                      ? 'bg-sherlock-100 border-sherlock-600 text-sherlock-800 dark:bg-sherlock-500/20 dark:border-sherlock-400/60 dark:text-sky-200'
                      : 'bg-sherlock-50/70 border-sherlock-200 text-slate-500 hover:text-sherlock-800 dark:bg-sherlock-950/70 dark:border-[#223545] dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {t('exp.scopeFull')}
                </button>
                <button
                  type="button"
                  onClick={() => setScope('viewport')}
                  className={`px-2.5 py-2 rounded-lg border text-[11px] font-semibold transition-colors ${
                    scope === 'viewport'
                      ? 'bg-sherlock-100 border-sherlock-600 text-sherlock-800 dark:bg-sherlock-500/20 dark:border-sherlock-400/60 dark:text-sky-200'
                      : 'bg-sherlock-50/70 border-sherlock-200 text-slate-500 hover:text-sherlock-800 dark:bg-sherlock-950/70 dark:border-[#223545] dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {t('exp.scopeViewport')}
                </button>
              </div>
            </div>

            {/* Background Color */}
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-sherlock-700 dark:text-slate-300 mb-1.5">
                {t('exp.bgLabel')}
              </label>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    { id: 'light', label: t('exp.bgLight') },
                    { id: 'dark', label: t('exp.bgDark') },
                    { id: 'slate', label: t('exp.bgSlate') },
                    {
                      id: 'transparent',
                      label: t('exp.bgTransp'),
                      disabled: !activeFormatMeta.supportsTransparency,
                    },
                  ] as { id: ExportBackground; label: string; disabled?: boolean }[]
                ).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    disabled={b.disabled}
                    onClick={() => setBackground(b.id)}
                    className={`px-1.5 py-2 rounded-lg border text-[10.5px] font-semibold transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
                      background === b.id
                        ? 'bg-sherlock-100 border-sherlock-600 text-sherlock-800 dark:bg-sherlock-500/20 dark:border-sherlock-400/60 dark:text-sky-200'
                        : 'bg-sherlock-50/70 border-sherlock-200 text-slate-500 hover:text-sherlock-800 dark:bg-sherlock-950/70 dark:border-[#223545] dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 3. Resolution Range Slider + Presets */}
          {format !== 'svg' ? (
            <div className="p-3.5 rounded-xl bg-sherlock-50/80 dark:bg-sherlock-950/75 border border-sherlock-200 dark:border-[#223545] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold text-sherlock-800 dark:text-slate-200">
                  <Maximize className="w-3.5 h-3.5 text-sherlock-600 dark:text-sherlock-400" />
                  {t('exp.step3Res')}
                </span>
                <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-white dark:bg-sherlock-500/20 text-sherlock-800 dark:text-sky-200 border border-sherlock-200 dark:border-sherlock-400/35">
                  {resolutionScale.toFixed(2).replace(/\.00$/, '')}x · {dims.outWidth} ×{' '}
                  {dims.outHeight} px
                </span>
              </div>

              <input
                type="range"
                min={0.75}
                max={4}
                step={0.25}
                value={resolutionScale}
                onChange={(e) => setResolutionScale(parseFloat(e.target.value))}
                className="w-full accent-sherlock-700 dark:accent-sherlock-400 cursor-pointer"
              />

              <div className="flex items-center gap-1.5 flex-wrap">
                {RESOLUTION_PRESETS.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => setResolutionScale(p.value)}
                    className={`px-2 py-1 rounded text-[10.5px] font-medium border transition-colors ${
                      resolutionScale === p.value
                        ? 'bg-sherlock-800 text-white border-sherlock-800 dark:bg-sherlock-500/25 dark:text-sky-200 dark:border-sherlock-400/45'
                        : 'bg-white text-slate-600 hover:text-sherlock-800 border-sherlock-200 dark:bg-sherlock-900 dark:text-slate-400 dark:hover:text-slate-200 dark:border-[#223545]'
                    }`}
                  >
                    {t(p.labelKey)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-sherlock-950/75 border border-emerald-200 dark:border-[#223545] flex items-center justify-between text-[11px] text-emerald-800 dark:text-emerald-300">
              <span>{t('exp.svgNote')}</span>
              <span className="font-mono">
                {t('exp.baseCanvas')} {dims.baseWidth} × {dims.baseHeight}
              </span>
            </div>
          )}

          {/* 4. Quality Range Slider */}
          {activeFormatMeta.supportsQuality ? (
            <div className="p-3.5 rounded-xl bg-sherlock-50/80 dark:bg-sherlock-950/75 border border-sherlock-200 dark:border-[#223545] space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold text-sherlock-800 dark:text-slate-200">
                  <Gauge className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  {t('exp.step4Qual')}
                </span>
                <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30">
                  {qualityPercent}% · {qualityLabel}
                </span>
              </div>

              <input
                type="range"
                min={15}
                max={100}
                step={1}
                value={qualityPercent}
                onChange={(e) => setQualityPercent(parseInt(e.target.value, 10))}
                className="w-full accent-emerald-600 dark:accent-emerald-400 cursor-pointer"
              />

              <div className="flex justify-between text-[10px] text-slate-500 font-mono">
                <span>15%</span>
                <span>50%</span>
                <span>85%</span>
                <span>100%</span>
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-sherlock-50/80 dark:bg-sherlock-950/75 border border-sherlock-200 dark:border-[#223545] flex items-center gap-2 text-[11px] text-sherlock-800 dark:text-slate-300">
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                {t('exp.losslessPre')} <strong>{t(activeFormatMeta.labelKey)}</strong>{' '}
                {t('exp.losslessPost')}
              </span>
            </div>
          )}

          {/* 5. PDF-Specific Options */}
          {format === 'pdf' && (
            <div className="p-3.5 rounded-xl bg-sherlock-50/80 dark:bg-sherlock-950/75 border border-sherlock-200 dark:border-[#223545] space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-semibold text-sherlock-800 dark:text-slate-200">
                  {t('exp.pdfPageFormat')}
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: 'auto_fit', label: t('exp.pdfAutoFit') },
                      { id: 'a4', label: 'A4' },
                      { id: 'a3', label: 'A3' },
                      { id: 'letter', label: t('exp.pdfLetter') },
                    ] as { id: PdfPageSize; label: string }[]
                  ).map((pg) => (
                    <button
                      key={pg.id}
                      type="button"
                      onClick={() => setPdfPageSize(pg.id)}
                      className={`px-2 py-1 rounded text-[10.5px] font-medium border transition-colors ${
                        pdfPageSize === pg.id
                          ? 'bg-sherlock-800 text-white border-sherlock-800 dark:bg-sherlock-500/25 dark:text-sky-200 dark:border-sherlock-400/45'
                          : 'bg-white text-slate-600 hover:text-sherlock-800 border-sherlock-200 dark:bg-sherlock-900 dark:text-slate-400 dark:hover:text-slate-200 dark:border-[#223545]'
                      }`}
                    >
                      {pg.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer text-[11px] text-sherlock-800 dark:text-slate-300 pt-1">
                <input
                  type="checkbox"
                  checked={includePdfHeader}
                  onChange={(e) => setIncludePdfHeader(e.target.checked)}
                  className="rounded accent-sherlock-700 dark:accent-sherlock-400"
                />
                <span>{t('exp.pdfIncludeHeader')}</span>
              </label>
            </div>
          )}

          {exportError && (
            <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/80 border border-rose-300 dark:border-rose-500/50 text-rose-800 dark:text-rose-200 text-[11px]">
              {exportError}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 border-t border-sherlock-200 dark:border-[#1F3140] bg-sherlock-50/80 dark:bg-sherlock-950/70 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-sherlock-100 text-sherlock-800 border border-sherlock-200 dark:bg-[#172531] dark:hover:bg-[#1F3242] dark:text-slate-300 dark:border-[#2A3F52] transition-colors"
          >
            {t('exp.cancel')}
          </button>

          <button
            type="button"
            onClick={handleRunExport}
            disabled={isExporting || !analysis || analysis.nodes.length === 0}
            className="inline-flex items-center gap-2 px-5 py-1.5 rounded-lg text-xs font-semibold bg-sherlock-800 hover:bg-sherlock-700 dark:bg-[#2F75A3] dark:hover:bg-[#3A86B7] text-white shadow-corp-md disabled:opacity-40 transition-all"
          >
            {isExporting ? (
              <>
                <Sparkles className="w-3.5 h-3.5 animate-spin" />
                <span>
                  {t('exp.generating')} {activeFormatMeta.ext.toUpperCase()}...
                </span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                <span>
                  {t('exp.download')} {t(activeFormatMeta.labelKey)} ({activeFormatMeta.ext})
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
