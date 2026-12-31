import React, { useEffect, useRef, useState } from 'react';
import { Compartment, EditorState, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  DecorationSet,
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { searchKeymap } from '@codemirror/search';
import {
  sql,
  MSSQL,
  MySQL,
  PLSQL,
  PostgreSQL,
  SQLite,
  StandardSQL,
} from '@codemirror/lang-sql';
import { oneDark } from '@codemirror/theme-one-dark';
import { AlertTriangle, Code2, Eraser, FileUp, PanelLeftClose, Sparkles, WrapText } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useI18n } from '../context/I18nContext';
import { DiagnosticMessage, SourceLocation } from '../types/analysis';

interface SqlCodeEditorProps {
  value: string;
  onChange: (newSql: string) => void;
  onClear?: () => void;
  dialect: string;
  highlightedLocation: SourceLocation | null;
  highlightSeq: number;
  onAnalyzeShortcut: () => void;
  onDropFile: (file: File) => void;
  diagnostics: DiagnosticMessage[];
  executionMs?: number;
  onCollapse?: () => void;
}

const setHighlightEffect = StateEffect.define<{ from: number; to: number } | null>();

const highlightMark = Decoration.mark({
  class: 'cm-sherlock-target-span',
});

const highlightField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decorations, tr) {
    decorations = decorations.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setHighlightEffect)) {
        if (!e.value || e.value.to <= e.value.from) {
          decorations = Decoration.none;
        } else {
          decorations = Decoration.set([highlightMark.range(e.value.from, e.value.to)]);
        }
      }
    }
    return decorations;
  },
  provide: (f) => EditorView.decorations.from(f),
});

function resolveCodeMirrorDialect(dialectId: string) {
  switch (dialectId) {
    case 'tsql':
      return MSSQL;
    case 'oracle':
      return PLSQL;
    case 'postgres':
    case 'redshift':
    case 'duckdb':
      return PostgreSQL;
    case 'mysql':
    case 'mariadb':
      return MySQL;
    case 'sqlite':
      return SQLite;
    default:
      return StandardSQL;
  }
}

function buildEditorThemeExtension(isDark: boolean) {
  if (isDark) {
    return [
      oneDark,
      EditorView.theme(
        {
          '&': {
            height: '100%',
            fontSize: '12.5px',
            backgroundColor: '#0B1218',
            color: '#E2E8F0',
          },
          '.cm-scroller': {
            overflow: 'auto',
            fontFamily: '"JetBrains Mono", "Fira Code", Consolas, monospace',
            lineHeight: '1.6',
          },
          '.cm-gutters': {
            backgroundColor: '#0F1821',
            color: '#5B7388',
            borderRight: '1px solid #1C2C3A',
          },
          '.cm-activeLine': {
            backgroundColor: 'rgba(46, 70, 89, 0.22)',
          },
          '.cm-activeLineGutter': {
            backgroundColor: '#152330',
            color: '#6BA8D1',
          },
          '.cm-sherlock-target-span': {
            backgroundColor: 'rgba(107, 168, 209, 0.24)',
            outline: '1px solid rgba(107, 168, 209, 0.78)',
            borderRadius: '3px',
          },
        },
        { dark: true }
      ),
    ];
  }

  return [
    syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
    EditorView.theme(
      {
        '&': {
          height: '100%',
          fontSize: '12.5px',
          backgroundColor: '#FFFFFF',
          color: '#1C2A33',
        },
        '.cm-content': {
          caretColor: '#1C2A33',
        },
        '.cm-cursor, .cm-dropCursor': {
          borderLeftColor: '#1C2A33',
        },
        '.cm-scroller': {
          overflow: 'auto',
          fontFamily: '"JetBrains Mono", "Fira Code", Consolas, monospace',
          lineHeight: '1.6',
        },
        '.cm-gutters': {
          backgroundColor: '#F5F8FB',
          color: '#7A90A4',
          borderRight: '1px solid #DCE5EE',
        },
        '.cm-activeLine': {
          backgroundColor: 'rgba(212, 224, 236, 0.35)',
        },
        '.cm-activeLineGutter': {
          backgroundColor: '#E9F0F6',
          color: '#1C2A33',
          fontWeight: '600',
        },
        '&.cm-focused .cm-selectionBackground, ::selection': {
          backgroundColor: 'rgba(70, 136, 181, 0.18)',
        },
        '.cm-selectionBackground': {
          backgroundColor: 'rgba(70, 136, 181, 0.14)',
        },
        '.cm-sherlock-target-span': {
          backgroundColor: 'rgba(70, 136, 181, 0.18)',
          outline: '1.5px solid #33688E',
          borderRadius: '3px',
        },
      },
      { dark: false }
    ),
  ];
}

export const SqlCodeEditor: React.FC<SqlCodeEditorProps> = ({
  value,
  onChange,
  onClear,
  dialect,
  highlightedLocation,
  highlightSeq,
  onAnalyzeShortcut,
  onDropFile,
  diagnostics,
  executionMs,
  onCollapse,
}) => {
  const { isDark } = useTheme();
  const { t } = useI18n();
  const rootRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompartmentRef = useRef<Compartment>(new Compartment());
  const wrapCompartmentRef = useRef<Compartment>(new Compartment());
  const onChangeRef = useRef(onChange);
  const onAnalyzeRef = useRef(onAnalyzeShortcut);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [lineWrap, setLineWrap] = useState(false);
  const [panelWidth, setPanelWidth] = useState(480);

  // Track actual editor pane width (not viewport width) so the header never overlaps when resized
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (typeof w === 'number' && w > 0) setPanelWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  onChangeRef.current = onChange;
  onAnalyzeRef.current = onAnalyzeShortcut;

  // Initialize / Reconfigure editor when dialect changes
  useEffect(() => {
    if (!containerRef.current) return;

    const currentDoc = viewRef.current ? viewRef.current.state.doc.toString() : value;
    if (viewRef.current) {
      viewRef.current.destroy();
      viewRef.current = null;
    }

    const state = EditorState.create({
      doc: currentDoc,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        sql({ dialect: resolveCodeMirrorDialect(dialect), upperCaseKeywords: true }),
        themeCompartmentRef.current.of(buildEditorThemeExtension(isDark)),
        wrapCompartmentRef.current.of(lineWrap ? EditorView.lineWrapping : []),
        highlightField,
        keymap.of([
          {
            key: 'Mod-Enter',
            run: () => {
              onAnalyzeRef.current();
              return true;
            },
          },
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });

    viewRef.current = new EditorView({
      state,
      parent: containerRef.current,
    });

    return () => {
      viewRef.current?.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialect]);

  // Smoothly hot-swap CodeMirror corporate light/night theme without losing state
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(buildEditorThemeExtension(isDark)),
    });
  }, [isDark]);

  // Toggle soft word-wrap cleanly without re-creating the editor
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: wrapCompartmentRef.current.reconfigure(lineWrap ? EditorView.lineWrapping : []),
    });
  }, [lineWrap]);

  // Sync external SQL text updates (when loading sample or uploading .sql file)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
        effects: setHighlightEffect.of(null),
      });
    }
  }, [value]);

  // Scroll & highlight exact SQL fragment when user clicks any diagram node, column, edge, or summary item
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !highlightedLocation) return;

    const docLen = view.state.doc.length;
    const from = Math.max(0, Math.min(highlightedLocation.start_offset, docLen));
    const to = Math.max(from, Math.min(highlightedLocation.end_offset, docLen));

    view.dispatch({
      selection: { anchor: from, head: to },
      effects: [
        setHighlightEffect.of({ from, to }),
        EditorView.scrollIntoView(from, { y: 'center' }),
      ],
    });
  }, [highlightedLocation, highlightSeq]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(true);
  };

  const handleDragLeave = () => {
    setIsDraggingFile(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onDropFile(file);
    }
  };

  const jumpToDiagnosticLine = (lineNum?: number | null) => {
    const view = viewRef.current;
    if (!view || !lineNum) return;
    const clampedLine = Math.max(1, Math.min(lineNum, view.state.doc.lines));
    const lineObj = view.state.doc.line(clampedLine);
    view.dispatch({
      selection: { anchor: lineObj.from, head: lineObj.to },
      effects: [
        setHighlightEffect.of({ from: lineObj.from, to: lineObj.to }),
        EditorView.scrollIntoView(lineObj.from, { y: 'center' }),
      ],
    });
    view.focus();
  };

  const lineCount = value ? value.split('\n').length : 0;
  const showLinesBadge = panelWidth >= 340;
  const showExecBadge = panelWidth >= 430;
  const showShortcutHint = panelWidth >= 520;
  const showBtnLabels = panelWidth >= 310;

  return (
    <div
      ref={rootRef}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative h-full flex flex-col bg-white dark:bg-sherlock-950 border-r border-sherlock-200 dark:border-[#1E2E3D] transition-colors duration-200"
    >
      {/* Editor Subheader — responsive to actual panel width (zero overlap when dragged narrow) */}
      <div className="h-9 shrink-0 px-2.5 border-b border-[var(--border)] bg-[var(--surface-raised)]/80 flex items-center justify-between gap-2 text-xs overflow-hidden">
        <div className="flex items-center gap-1.5 font-medium text-[var(--ink)] min-w-0">
          <Code2 className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
          <span className="truncate">{t('ed.title')}</span>
          {showLinesBadge && (
            <span className="text-[11px] font-mono text-[var(--ink-muted)] shrink-0 whitespace-nowrap tabular-nums">
              {lineCount} {t('home.examples.lines')}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 text-[11px] text-[var(--ink-muted)] shrink-0">
          {showExecBadge && executionMs !== undefined && (
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-mono whitespace-nowrap mr-1 tabular-nums">
              <Sparkles className="w-3 h-3 shrink-0" />
              {executionMs} ms
            </span>
          )}
          {showShortcutHint && (
            <span className="font-mono text-[10.5px] opacity-75 whitespace-nowrap mr-1">
              Ctrl+Enter
            </span>
          )}
          <button
            type="button"
            onClick={() => setLineWrap((v) => !v)}
            className={`inline-flex items-center justify-center h-6 w-6 rounded-md border transition-colors ${
              lineWrap
                ? 'bg-[var(--accent)] text-[var(--on-accent)] border-transparent'
                : 'bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--ink-secondary)] border-[var(--border)]'
            }`}
            title={lineWrap ? 'Disable word wrap' : 'Enable word wrap'}
            aria-label="Toggle word wrap"
          >
            <WrapText className="w-3 h-3" />
          </button>
          {onClear && value.trim().length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="inline-flex items-center gap-1 h-6 px-1.5 rounded-md bg-[var(--surface)] hover:bg-rose-50 text-[var(--ink-secondary)] hover:text-rose-700 border border-[var(--border)] hover:border-rose-300 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 dark:hover:border-rose-500/40 transition-colors"
              title={t('ed.clearTitle')}
            >
              <Eraser className="w-3 h-3 shrink-0" />
              {showBtnLabels && <span className="text-[11px]">{t('ed.clear')}</span>}
            </button>
          )}
          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              className="inline-flex items-center gap-1 h-6 px-1.5 rounded-md bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--ink-secondary)] hover:text-[var(--ink)] border border-[var(--border)] transition-colors"
              title={t('ed.collapse')}
            >
              <PanelLeftClose className="w-3.5 h-3.5 shrink-0" />
              {showBtnLabels && <span className="text-[11px]">{t('ed.collapse')}</span>}
            </button>
          )}
        </div>
      </div>

      {/* CodeMirror Container */}
      <div ref={containerRef} className="flex-1 min-h-0 overflow-hidden" />

      {/* Active Navigation Location Footer */}
      {highlightedLocation && (
        <div className="shrink-0 px-3 py-1.5 bg-sherlock-100/90 dark:bg-[#132534] border-t border-sherlock-300 dark:border-sherlock-500/35 flex items-center justify-between text-[11px] text-sherlock-800 dark:text-sherlock-300">
          <span className="truncate font-mono font-medium">
            {t('ed.line')} {highlightedLocation.start_line}, {t('ed.col')}{' '}
            {highlightedLocation.start_col}
            {highlightedLocation.end_line !== highlightedLocation.start_line
              ? ` – ${t('ed.line')} ${highlightedLocation.end_line}`
              : ''}
          </span>
          <span className="text-[10px] font-semibold text-sherlock-600 dark:text-sherlock-400 shrink-0 ml-2">
            {t('ed.locatedSnippet')}
          </span>
        </div>
      )}

      {/* Diagnostics Bar (if warnings/errors exist) */}
      {diagnostics.length > 0 && (
        <div className="shrink-0 max-h-24 overflow-y-auto border-t border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-950/40 px-3 py-1.5 space-y-1">
          {diagnostics.map((d, i) => (
            <div
              key={i}
              onClick={d.line ? () => jumpToDiagnosticLine(d.line) : undefined}
              title={d.line ? `${t('ed.jumpToLine')} ${d.line}` : undefined}
              className={`flex items-start gap-1.5 text-[11px] text-amber-900 dark:text-amber-200 ${
                d.line ? 'cursor-pointer hover:underline' : ''
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span className="break-words">
                {d.line ? `[L${d.line}] ` : ''}
                {d.message}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Drag & Drop SQL File Overlay */}
      {isDraggingFile && (
        <div className="absolute inset-0 z-30 bg-white/90 dark:bg-sherlock-950/90 backdrop-blur-sm border-2 border-dashed border-sherlock-600 dark:border-sherlock-400 flex flex-col items-center justify-center gap-2 text-sherlock-800 dark:text-sherlock-300">
          <FileUp className="w-10 h-10 animate-bounce text-sherlock-600 dark:text-sherlock-400" />
          <p className="text-sm font-semibold">{t('ed.dropTitle')}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{t('ed.dropSub')}</p>
        </div>
      )}
    </div>
  );
};
