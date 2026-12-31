import React, { useState } from 'react';
import { Handle, NodeProps, Position } from '@xyflow/react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code,
  Cpu,
  Globe,
  KeyRound,
  Play,
  Workflow,
} from 'lucide-react';
import {
  ColumnItem,
  DiagramNodeData,
  HoverInspectorInfo,
  SourceLocation,
} from '../../types/analysis';
import { NodeFlowMeta } from '../../utils/graphLayout';
import { LineageRole } from '../../utils/columnLineage';
import { OBJECT_STYLES, ROLE_BADGE_COLORS } from '../../utils/objectStyles';
import { TranslationKey, useI18n } from '../../context/I18nContext';

export interface NodeLineageState {
  nodeRole: LineageRole;
  /** Column id -> role, only for columns of this node that belong to the trace. */
  columnRoles: Record<string, LineageRole>;
}

export interface SqlObjectFlowNodeData extends Record<string, unknown> {
  nodeData: DiagramNodeData;
  direction: 'LR' | 'TB';
  flowMeta?: NodeFlowMeta;
  isSelected?: boolean;
  isDimmed?: boolean;
  lineage?: NodeLineageState | null;
  onHoverInfo?: (info: HoverInspectorInfo | null) => void;
  onJumpToCode?: (loc: SourceLocation, nodeId: string) => void;
  onColumnClick?: (col: ColumnItem, nodeId: string) => void;
}

const MAX_DEFAULT_COLS = 7;

const LINEAGE_ROW_CLASS: Record<LineageRole, string> = {
  root: 'bg-amber-100 dark:bg-amber-500/25 shadow-[inset_3px_0_0_0_#d97706] dark:shadow-[inset_3px_0_0_0_#fbbf24]',
  upstream:
    'bg-amber-50 dark:bg-amber-500/15 shadow-[inset_3px_0_0_0_#f59e0b] dark:shadow-[inset_3px_0_0_0_#f59e0b]',
  downstream:
    'bg-sky-50 dark:bg-sky-500/15 shadow-[inset_3px_0_0_0_#0284c7] dark:shadow-[inset_3px_0_0_0_#38bdf8]',
};

const LINEAGE_TAG: Record<LineageRole, { textKey: TranslationKey; cls: string }> = {
  root: {
    textKey: 'node.lineage.root',
    cls: 'bg-amber-600 text-white border-amber-600 dark:bg-amber-400 dark:text-amber-950 dark:border-amber-400',
  },
  upstream: {
    textKey: 'node.lineage.upstream',
    cls: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/45',
  },
  downstream: {
    textKey: 'node.lineage.downstream',
    cls: 'bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-500/20 dark:text-sky-200 dark:border-sky-500/45',
  },
};

const LINEAGE_NODE_RING: Record<LineageRole, string> = {
  root: '!ring-2 !ring-amber-500 dark:!ring-amber-400 shadow-corp-lg',
  upstream: '!ring-2 !ring-amber-400/80 dark:!ring-amber-400/70',
  downstream: '!ring-2 !ring-sky-400/80 dark:!ring-sky-400/70',
};

const SqlObjectNodeInner: React.FC<NodeProps> = ({ data }) => {
  const typed = data as SqlObjectFlowNodeData;
  const {
    nodeData,
    direction,
    flowMeta,
    isSelected,
    isDimmed,
    lineage,
    onHoverInfo,
    onJumpToCode,
    onColumnClick,
  } = typed;
  const [expanded, setExpanded] = useState(false);
  const { t } = useI18n();

  const style = OBJECT_STYLES[nodeData.object_type] || OBJECT_STYLES.table;
  const objLabel = t(`obj.${nodeData.object_type}` as TranslationKey) || style.label;
  const Icon = style.icon;
  const isHorizontal = direction === 'LR';

  const lineageCols = lineage?.columnRoles ?? {};
  // Always reveal lineage columns even if they sit beyond the collapsed column limit
  const visibleColumns = expanded
    ? nodeData.columns
    : nodeData.columns.filter((c, idx) => idx < MAX_DEFAULT_COLS || Boolean(lineageCols[c.id]));
  const hiddenCount = Math.max(0, nodeData.columns.length - visibleColumns.length);
  const canCollapse = expanded && nodeData.columns.length > MAX_DEFAULT_COLS;

  const role = flowMeta?.role ?? 'intermediate';

  const flowRibbonConfig = {
    start: {
      bg: 'bg-emerald-50 border-b border-emerald-200/90 text-emerald-800 dark:bg-emerald-500/20 dark:border-emerald-500/35 dark:text-emerald-200',
      dot: 'bg-emerald-500 dark:bg-emerald-400 animate-pulse',
      ring: '',
      IconComp: Play,
    },
    end: {
      bg: 'bg-sherlock-800 border-b border-sherlock-800 text-white dark:bg-[#1B354B] dark:border-sherlock-400/45 dark:text-sky-100',
      dot: 'bg-sky-300',
      ring: 'ring-1 ring-sherlock-700/25 dark:ring-sherlock-400/40',
      IconComp: CheckCircle2,
    },
    orchestrator: {
      bg: 'bg-purple-50 border-b border-purple-200 text-purple-800 dark:bg-purple-500/20 dark:border-purple-500/35 dark:text-purple-200',
      dot: 'bg-purple-500 dark:bg-purple-400',
      ring: '',
      IconComp: Cpu,
    },
    intermediate: {
      bg: 'bg-sherlock-50 border-b border-sherlock-200/80 text-sherlock-700 dark:bg-[#162430] dark:border-[#24384A] dark:text-slate-300',
      dot: 'bg-sherlock-600 dark:bg-sherlock-400',
      ring: '',
      IconComp: Workflow,
    },
  }[role];

  const FlowIcon = flowRibbonConfig.IconComp;

  const ribbonText = flowMeta
    ? flowMeta.role === 'start'
      ? t('node.ribbon.start')
      : flowMeta.role === 'end'
      ? nodeData.object_type === 'result_set'
        ? t('node.ribbon.endResult')
        : t('node.ribbon.end')
      : flowMeta.role === 'orchestrator'
      ? t('node.ribbon.orchestrator')
      : `${t('node.ribbon.step')} ${flowMeta.stepNumber} · ${t('node.ribbon.transform')}`
    : '';

  const emitNodeHover = (e: React.MouseEvent) => {
    const stageDesc = ribbonText ? `${t('hover.flowStage')} ${ribbonText}` : null;
    const parentDesc = nodeData.parent_object
      ? `${t('hover.parentScope')} ${nodeData.parent_object}`
      : null;
    const combinedExtra = [stageDesc, parentDesc].filter(Boolean).join(' · ') || null;

    onHoverInfo?.({
      kind: 'node',
      objectTypeLabel: objLabel,
      subtypeLabel: nodeData.subtype || nodeData.operation,
      name: nodeData.name,
      fullName: nodeData.object_type === 'subquery' ? nodeData.name : nodeData.full_name,
      alias: nodeData.aliases.length > 0 ? nodeData.aliases.join(', ') : nodeData.alias,
      origin: nodeData.origin,
      extraDetail: combinedExtra,
      location: nodeData.location,
      x: e.clientX,
      y: e.clientY,
    });
  };

  const emitColumnHover = (e: React.MouseEvent, col: ColumnItem) => {
    e.stopPropagation();
    const lineageText = col.source_table
      ? `${t('hover.colSource')} ${col.source_table}.${col.source_column || col.name}`
      : col.expression
      ? `${t('hover.expression')} ${col.expression}`
      : null;

    onHoverInfo?.({
      kind: 'column',
      objectTypeLabel: t('hover.sqlColumn'),
      subtypeLabel: col.roles.join(' · ') || (col.data_type ?? undefined),
      name: col.name,
      fullName: `${nodeData.name}.${col.name}`,
      alias: col.alias,
      origin: `${objLabel}: ${
        nodeData.object_type === 'subquery' ? nodeData.name : nodeData.full_name
      }`,
      extraDetail: lineageText,
      location: col.location || nodeData.location,
      x: e.clientX,
      y: e.clientY,
    });
  };

  return (
    <div
      onMouseEnter={emitNodeHover}
      onMouseMove={emitNodeHover}
      onMouseLeave={() => onHoverInfo?.(null)}
      onClick={(e) => {
        e.stopPropagation();
        onJumpToCode?.(nodeData.location, nodeData.id);
      }}
      className={`group rounded-xl border bg-white/95 dark:bg-[#121D27]/95 backdrop-blur-sm shadow-corp-md dark:shadow-xl transition-all duration-150 cursor-pointer select-none overflow-hidden ${
        nodeData.object_type === 'function' ? 'w-[250px]' : 'w-[298px]'
      } ${style.borderClass} ${flowRibbonConfig.ring} ${
        lineage
          ? LINEAGE_NODE_RING[lineage.nodeRole]
          : isSelected
          ? '!ring-2 !ring-sherlock-700 dark:!ring-sherlock-400 shadow-corp-lg scale-[1.01]'
          : ''
      } ${isDimmed ? 'opacity-30 hover:opacity-95' : 'opacity-100'}`}
    >
      <Handle
        type="target"
        position={isHorizontal ? Position.Left : Position.Top}
        className={`!w-3 !h-3 !border-2 !border-white dark:!border-[#121D27] ${
          role === 'start'
            ? '!bg-emerald-500'
            : role === 'end'
            ? '!bg-sherlock-700 dark:!bg-sherlock-400'
            : '!bg-slate-400'
        }`}
      />

      {/* Top Intuitive Flow Stage Ribbon (Start / Step N / End) */}
      {flowMeta && (
        <div
          className={`px-3 py-1 flex items-center justify-between text-[9.5px] font-bold tracking-wider uppercase ${flowRibbonConfig.bg}`}
        >
          <span className="inline-flex items-center gap-1.5">
            <span className={`w-1.5 h-1.5 rounded-full ${flowRibbonConfig.dot}`} />
            <FlowIcon className="w-2.5 h-2.5 shrink-0" />
            <span>{ribbonText}</span>
          </span>
          {flowMeta.role !== 'orchestrator' && flowMeta.totalSteps > 1 && (
            <span className="font-mono text-[9px] opacity-80">
              {flowMeta.stepNumber}/{flowMeta.totalSteps}
            </span>
          )}
        </div>
      )}

      {/* Node Header */}
      <div
        className={`px-3 py-2 border-b border-sherlock-200/75 dark:border-[#1E3040] ${style.headerBgClass}`}
      >
        <div className="flex items-center justify-between gap-1.5 mb-1">
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold uppercase tracking-wider border ${style.badgeClass}`}
          >
            <Icon className="w-3 h-3 shrink-0" />
            {objLabel}
          </span>
          <span className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-500 dark:text-slate-400 group-hover:text-sherlock-700 dark:group-hover:text-sherlock-300 transition-colors">
            <Code className="w-3 h-3" />
            L{nodeData.location.start_line}
          </span>
        </div>

        {/* Name & Alias */}
        <div className="flex items-baseline justify-between gap-1.5">
          <div
            className="font-mono font-bold text-xs text-sherlock-800 dark:text-white truncate"
            title={nodeData.full_name}
          >
            {nodeData.name}
          </div>
          {nodeData.aliases.length > 0 && (
            <span className="shrink-0 font-mono text-[10px] font-semibold px-1.5 py-0.2 rounded bg-white/90 text-sherlock-700 border border-sherlock-200 dark:bg-sherlock-500/20 dark:text-sherlock-300 dark:border-sherlock-400/35">
              AS {nodeData.aliases.join(', ')}
            </span>
          )}
        </div>

        {/* Origin / Server / Database / Schema Context */}
        <div className="mt-1 flex items-center gap-1 text-[10px] text-slate-600 dark:text-slate-300/85 truncate">
          {nodeData.server && <Globe className="w-2.5 h-2.5 text-rose-500 dark:text-rose-400 shrink-0" />}
          <span className="truncate" title={nodeData.origin}>
            {nodeData.origin}
          </span>
        </div>
      </div>

      {/* Columns Section */}
      {visibleColumns.length > 0 ? (
        <div className="py-1 divide-y divide-sherlock-100 dark:divide-[#1B2B39]">
          {visibleColumns.map((col) => {
            const isJoinKey = col.roles.includes('JOIN');
            const lineageRole = lineageCols[col.id];
            return (
              <div
                key={col.id}
                onMouseEnter={(e) => emitColumnHover(e, col)}
                onMouseMove={(e) => emitColumnHover(e, col)}
                onMouseLeave={emitNodeHover}
                onClick={(e) => {
                  e.stopPropagation();
                  if (onColumnClick) {
                    onColumnClick(col, nodeData.id);
                  } else {
                    onJumpToCode?.(col.location || nodeData.location, nodeData.id);
                  }
                }}
                title={t('node.cols.title')}
                className={`px-2.5 py-1 flex items-center justify-between gap-1.5 transition-colors text-[11px] ${
                  lineageRole
                    ? LINEAGE_ROW_CLASS[lineageRole]
                    : 'hover:bg-sherlock-50 dark:hover:bg-[#192836]'
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  {isJoinKey ? (
                    <KeyRound className="w-3 h-3 text-amber-500 dark:text-amber-400 shrink-0" />
                  ) : (
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: style.dotColor }}
                    />
                  )}
                  <span
                    className={`font-mono truncate ${
                      lineageRole
                        ? 'font-semibold text-sherlock-900 dark:text-white'
                        : 'text-sherlock-800 dark:text-slate-200'
                    }`}
                  >
                    {col.name}
                  </span>
                  {col.data_type && (
                    <span className="text-[9.5px] font-mono text-slate-400 dark:text-slate-500 shrink-0">
                      {col.data_type}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {lineageRole && (
                    <span
                      className={`px-1 py-0.2 rounded text-[8px] font-bold tracking-wide border ${LINEAGE_TAG[lineageRole].cls}`}
                    >
                      {t(LINEAGE_TAG[lineageRole].textKey)}
                    </span>
                  )}
                  {col.roles.slice(0, lineageRole ? 1 : 2).map((r) => (
                    <span
                      key={r}
                      className={`px-1 py-0.2 rounded text-[8.5px] font-mono font-semibold border ${
                        ROLE_BADGE_COLORS[r] ||
                        'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {r === 'SELECT'
                        ? 'SEL'
                        : r === 'WHERE'
                        ? 'WHR'
                        : r === 'GROUP_BY'
                        ? 'GRP'
                        : r === 'ORDER_BY'
                        ? 'ORD'
                        : r}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}

          {(hiddenCount > 0 || canCollapse) && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setExpanded((prev) => !prev);
              }}
              className="w-full px-2.5 py-1 text-[10px] font-semibold text-sherlock-600 hover:text-sherlock-800 hover:bg-sherlock-50 dark:text-sherlock-400 dark:hover:text-sherlock-300 dark:hover:bg-[#192836] flex items-center justify-center gap-1 transition-colors"
            >
              {expanded ? (
                <>
                  <ChevronUp className="w-3 h-3" /> {t('node.cols.hide')}
                </>
              ) : (
                <>
                  <ChevronDown className="w-3 h-3" /> +{hiddenCount} {t('node.cols.more')}
                </>
              )}
            </button>
          )}
        </div>
      ) : (
        <div className="px-3 py-1.5 text-[10px] text-slate-500 dark:text-slate-400 italic flex items-center justify-between">
          <span>{nodeData.operation || nodeData.subtype || t('node.cols.static')}</span>
          {nodeData.parent_object && (
            <span className="truncate max-w-[130px] text-slate-500 dark:text-slate-400 font-mono">
              {t('node.inParent')} {nodeData.parent_object.split('.').pop()}
            </span>
          )}
        </div>
      )}

      <Handle
        type="source"
        position={isHorizontal ? Position.Right : Position.Bottom}
        className={`!w-3 !h-3 !border-2 !border-white dark:!border-[#121D27] ${
          role === 'start'
            ? '!bg-emerald-500'
            : role === 'end'
            ? '!bg-sherlock-700 dark:!bg-sherlock-400'
            : '!bg-slate-400'
        }`}
      />
    </div>
  );
};

export const SqlObjectNode = React.memo(SqlObjectNodeInner, (prev, next) => {
  const a = prev.data as SqlObjectFlowNodeData;
  const b = next.data as SqlObjectFlowNodeData;
  return (
    prev.id === next.id &&
    prev.selected === next.selected &&
    a.nodeData === b.nodeData &&
    a.direction === b.direction &&
    a.flowMeta === b.flowMeta &&
    a.isSelected === b.isSelected &&
    a.isDimmed === b.isDimmed &&
    a.lineage === b.lineage
  );
});
