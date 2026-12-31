import React, { useEffect, useRef, useState } from 'react';
import { Compartment, EditorState, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  DecorationSet,
  EditorView,
  lineNumbers,
} from '@codemirror/view';
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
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
import { Check, Copy, WrapText } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useI18n } from '../context/I18nContext';

interface SqlSyntaxPreviewProps {
  code: string;
  dialect: string;
  highlightRange?: { from: number; to: number; seq: number } | null;
  maxHeightClass?: string;
  headerRight?: React.ReactNode;
}

const setPreviewHighlight = StateEffect.define<{ from: number; to: number } | null>();

const previewHighlightMark = Decoration.mark({
  class: 'cm-sherlock-preview-mark',
});

const previewHighlightField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decorations, tr) {
    decorations = decorations.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setPreviewHighlight)) {
        if (!e.value || e.value.to <= e.value.from) {
          decorations = Decoration.none;
        } else {
          decorations = Decoration.set([previewHighlightMark.range(e.value.from, e.value.to)]);
        }
      }
    }
    return decorations;
  },
  provide: (f) => EditorView.decorations.from(f),
});

function resolveDialect(dialectId: string) {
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

function buildPreviewTheme(isDark: boolean) {
  if (isDark) {
    return [
      oneDark,
      EditorView.theme(
        {
          '&': {
            height: '100%',
            fontSize: '12px',
            backgroundColor: '#0B1218',
            color: '#E2E8F0',
          },
          '.cm-scroller': {
            overflow: 'auto',
            fontFamily: '"JetBrains Mono", "Fira Code", Consolas, monospace',
            lineHeight: '1.6',
          },
          '.cm-gutters': {
            backgroundColor: '#0E1720',
            color: '#5B7388',
            borderRight: '1px solid #1C2C3A',
            userSelect: 'none',
          },
          '.cm-content': {
            padding: '8px 0',
          },
          '.cm-sherlock-preview-mark': {
            backgroundColor: 'rgba(107, 168, 209, 0.28)',
            outline: '1px solid rgba(107, 168, 209, 0.85)',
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
          fontSize: '12px',
          backgroundColor: '#FFFFFF',
          color: '#1C2A33',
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
          userSelect: 'none',
        },
        '.cm-content': {
          padding: '8px 0',
        },
        '.cm-sherlock-preview-mark': {
          backgroundColor: 'rgba(70, 136, 181, 0.22)',
          outline: '1.5px solid #33688E',
          borderRadius: '3px',
        },
      },
      { dark: false }
    ),
  ];
}

export const SqlSyntaxPreview: React.FC<SqlSyntaxPreviewProps> = ({
  code,
  dialect,
  highlightRange,
  maxHeightClass = 'h-[360px]',
  headerRight,
}) => {
  const { isDark } = useTheme();
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompRef = useRef<Compartment>(new Compartment());
  const wrapCompRef = useRef<Compartment>(new Compartment());
  const [lineWrap, setLineWrap] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!containerRef.current) return;
    if (viewRef.current) {
      viewRef.current.destroy();
      viewRef.current = null;
    }

    const state = EditorState.create({
      doc: code,
      extensions: [
        lineNumbers(),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        sql({ dialect: resolveDialect(dialect), upperCaseKeywords: true }),
        themeCompRef.current.of(buildPreviewTheme(isDark)),
        wrapCompRef.current.of(lineWrap ? EditorView.lineWrapping : []),
        previewHighlightField,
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

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompRef.current.reconfigure(buildPreviewTheme(isDark)),
    });
  }, [isDark]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: wrapCompRef.current.reconfigure(lineWrap ? EditorView.lineWrapping : []),
    });
  }, [lineWrap]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== code) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: code },
        effects: setPreviewHighlight.of(null),
      });
    }
  }, [code]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !highlightRange) return;
    const len = view.state.doc.length;
    const from = Math.max(0, Math.min(highlightRange.from, len));
    const to = Math.max(from, Math.min(highlightRange.to, len));
    if (to <= from) return;
    view.dispatch({
      effects: [
        setPreviewHighlight.of({ from, to }),
        EditorView.scrollIntoView(from, { y: 'center' }),
      ],
    });
  }, [highlightRange]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const lineCount = code ? code.split(/\r?\n/).length : 0;

  return (
    <div className="rounded-xl border border-sherlock-200 dark:border-[#223546] overflow-hidden bg-white dark:bg-[#0B1218] flex flex-col">
      <div className="px-3 py-1.5 border-b border-sherlock-200/80 dark:border-[#1E2E3D] bg-sherlock-50/90 dark:bg-[#101B24] flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 font-mono">
          <span>
            {lineCount} {t('home.examples.lines')}
          </span>
          <span>·</span>
          <span className="uppercase">{dialect}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {headerRight}
          <button
            type="button"
            onClick={() => setLineWrap((v) => !v)}
            title="Wrap lines"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-medium border transition-colors ${
              lineWrap
                ? 'bg-sherlock-800 text-white border-sherlock-800 dark:bg-[#2F75A3] dark:border-[#2F75A3]'
                : 'bg-white dark:bg-[#162430] text-slate-600 dark:text-slate-300 border-sherlock-200 dark:border-[#263B4D] hover:bg-sherlock-100 dark:hover:bg-[#1E3142]'
            }`}
          >
            <WrapText className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-semibold bg-white dark:bg-[#162430] text-sherlock-700 dark:text-slate-200 border border-sherlock-200 dark:border-[#263B4D] hover:bg-sherlock-100 dark:hover:bg-[#1E3142] transition-colors"
          >
            {copied ? (
              <>
                <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                <span>{t('ex.copied')}</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>{t('ex.copy')}</span>
              </>
            )}
          </button>
        </div>
      </div>
      <div ref={containerRef} className={`${maxHeightClass} w-full overflow-hidden`} />
    </div>
  );
};
