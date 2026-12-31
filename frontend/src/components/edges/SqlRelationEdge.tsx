import React from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  EdgeProps,
  getSmoothStepPath,
} from '@xyflow/react';
import { useTheme } from '../../context/ThemeContext';
import { TranslationKey, useI18n } from '../../context/I18nContext';
import { DiagramEdgeData, HoverInspectorInfo, SourceLocation } from '../../types/analysis';
import { EDGE_COLORS } from '../../utils/objectStyles';

export interface SqlRelationFlowEdgeData extends Record<string, unknown> {
  edgeData: DiagramEdgeData;
  sourceName?: string;
  targetName?: string;
  isDimmed?: boolean;
  isHighlighted?: boolean;
  isLineage?: boolean;
  onHoverInfo?: (info: HoverInspectorInfo | null) => void;
  onJumpToCode?: (loc: SourceLocation) => void;
}

const SqlRelationEdgeInner: React.FC<EdgeProps> = ({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  markerEnd,
}) => {
  const { isDark } = useTheme();
  const { t } = useI18n();
  const typed = (data || {}) as SqlRelationFlowEdgeData;
  const { edgeData, sourceName, targetName, isDimmed, isHighlighted, isLineage, onHoverInfo, onJumpToCode } =
    typed;

  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 14,
  });

  if (!edgeData) {
    return <BaseEdge id={id} path={edgePath} markerEnd={markerEnd} />;
  }

  const palette = EDGE_COLORS[edgeData.kind] || EDGE_COLORS.dependency;
  const strokeColor = isLineage
    ? isDark
      ? '#FBBF24'
      : '#D97706'
    : isDark
    ? palette.strokeDark
    : palette.strokeLight;
  const strokeDasharray =
    edgeData.kind === 'remote_source'
      ? '6 4'
      : edgeData.kind === 'call' || edgeData.kind === 'dependency'
      ? '4 3'
      : undefined;

  const emitHover = (e: React.MouseEvent) => {
    const edgeKindKey = `edge.${edgeData.kind}` as TranslationKey;
    const edgeLabel = t(edgeKindKey) || t('edge.default');
    onHoverInfo?.({
      kind: 'edge',
      objectTypeLabel: edgeLabel,
      subtypeLabel: edgeData.join_type || edgeData.label,
      name: `${sourceName || edgeData.source} → ${targetName || edgeData.target}`,
      alias:
        edgeData.source_columns.length || edgeData.target_columns.length
          ? `${edgeData.source_columns.join(', ') || '*'} ↔ ${
              edgeData.target_columns.join(', ') || '*'
            }`
          : null,
      origin: `${sourceName || t('preview.origin')} → ${targetName || t('preview.dest')}`,
      extraDetail: edgeData.condition ? `${t('hover.condition')} ${edgeData.condition}` : null,
      location: edgeData.location,
      x: e.clientX,
      y: e.clientY,
    });
  };

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: strokeColor,
          strokeWidth: isLineage ? 3.2 : isHighlighted ? 2.8 : edgeData.kind === 'join' ? 2.1 : 1.75,
          strokeDasharray: isLineage ? '8 5' : strokeDasharray,
          opacity: isDimmed ? 0.15 : 0.95,
          animation: isLineage ? 'sherlock-lineage-dash 0.9s linear infinite' : undefined,
          transition: 'opacity 150ms, stroke-width 150ms',
        }}
      />
      {/* Invisible wider hit-area path for effortless hover & click on edges */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={16}
        className="cursor-pointer"
        onMouseEnter={emitHover}
        onMouseMove={emitHover}
        onMouseLeave={() => onHoverInfo?.(null)}
        onClick={(e) => {
          e.stopPropagation();
          onJumpToCode?.(edgeData.location);
        }}
      />
      <EdgeLabelRenderer>
        <div
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: 'all',
          }}
          onMouseEnter={emitHover}
          onMouseMove={emitHover}
          onMouseLeave={() => onHoverInfo?.(null)}
          onClick={(e) => {
            e.stopPropagation();
            onJumpToCode?.(edgeData.location);
          }}
          className={`nodrag nopan cursor-pointer px-2 py-0.5 rounded-full border text-[9.5px] font-mono font-semibold shadow-sm transition-all hover:scale-105 ${
            palette.badgeBg
          } ${palette.badgeText} ${isDimmed ? 'opacity-20' : 'opacity-100'}`}
        >
          {edgeData.join_type || edgeData.label}
        </div>
      </EdgeLabelRenderer>
    </>
  );
};

export const SqlRelationEdge = React.memo(SqlRelationEdgeInner, (prev, next) => {
  const a = (prev.data || {}) as SqlRelationFlowEdgeData;
  const b = (next.data || {}) as SqlRelationFlowEdgeData;
  return (
    prev.id === next.id &&
    prev.sourceX === next.sourceX &&
    prev.sourceY === next.sourceY &&
    prev.targetX === next.targetX &&
    prev.targetY === next.targetY &&
    prev.sourcePosition === next.sourcePosition &&
    prev.targetPosition === next.targetPosition &&
    a.edgeData === b.edgeData &&
    a.isDimmed === b.isDimmed &&
    a.isHighlighted === b.isHighlighted &&
    a.isLineage === b.isLineage
  );
});
