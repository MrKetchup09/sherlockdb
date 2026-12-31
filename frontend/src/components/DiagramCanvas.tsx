import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  Edge,
  EdgeTypes,
  MarkerType,
  MiniMap,
  Node,
  NodeTypes,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  ArrowDownUp,
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Expand,
  FileUp,
  Filter,
  Focus,
  FolderGit2,
  GitBranch,
  Info,
  ListTree,
  Minimize2,
  Moon,
  Network,
  PanelLeftOpen,
  PanelRightOpen,
  Play,
  Search,
  Sparkles,
  Sun,
  Workflow,
  X,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { TranslationKey, useI18n } from '../context/I18nContext';
import {
  AnalyzeResponse,
  ColumnItem,
  EdgeKind,
  HoverInspectorInfo,
  ObjectType,
  SourceLocation,
} from '../types/analysis';
import { computeDagreLayout, LayoutDirection } from '../utils/graphLayout';
import {
  ColumnLineageTrace,
  LineageHop,
  LineageRole,
  pairKey,
  traceColumnLineage,
} from '../utils/columnLineage';
import { DiagramExportContext } from '../utils/diagramExporter';
import { EDGE_COLORS, OBJECT_STYLES } from '../utils/objectStyles';
import { extractSqlBlocks, filterGraphByBlock } from '../utils/sqlBlocks';
import { SqlObjectNode } from './nodes/SqlObjectNode';
import { SqlRelationEdge } from './edges/SqlRelationEdge';

interface DiagramCanvasProps {
  sql?: string;
  analysis: AnalyzeResponse | null;
  selectedNodeId: string | null;
  focusRequestSeq: number;
  onSelectNode: (nodeId: string | null) => void;
  onJumpToCode: (loc: SourceLocation, nodeId?: string) => void;
  onHoverInfo: (info: HoverInspectorInfo | null) => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  isSqlCollapsed: boolean;
  onExpandSql: () => void;
  isSummaryCollapsed: boolean;
  onExpandSummary: () => void;
  onRegisterExportContext?: (ctx: DiagramExportContext) => void;
  onOpenExport?: () => void;
  onEmptyUploadFile?: (file: File) => void;
  onEmptyOpenRepository?: () => void;
  onEmptyLoadSample?: () => void;
}

const nodeTypes: NodeTypes = {
  sqlObject: SqlObjectNode,
};

const edgeTypes: EdgeTypes = {
  sqlRelation: SqlRelationEdge,
};

const ALL_OBJECT_TYPES: ObjectType[] = [
  'linked_server',
  'table',
  'view',
  'temp_table',
  'cte',
  'subquery',
  'stored_procedure',
  'function',
  'result_set',
];

const DiagramCanvasInner: React.FC<DiagramCanvasProps> = ({
  sql = '',
  analysis,
  selectedNodeId,
  focusRequestSeq,
  onSelectNode,
  onJumpToCode,
  onHoverInfo,
  isFullscreen,
  onToggleFullscreen,
  isSqlCollapsed,
  onExpandSql,
  isSummaryCollapsed,
  onExpandSummary,
  onRegisterExportContext,
  onOpenExport,
  onEmptyUploadFile,
  onEmptyOpenRepository,
  onEmptyLoadSample,
}) => {
  const { isDark, toggleTheme } = useTheme();
  const { t } = useI18n();
  const { fitView, getNodes } = useReactFlow();
  const flowWrapperRef = useRef<HTMLDivElement>(null);
  const emptyFileInputRef = useRef<HTMLInputElement>(null);
  const fitTimerRef = useRef<number | null>(null);
  const lastFocusSeqRef = useRef<number>(0);
  const lastLayoutKeyRef = useRef<string>('');
  const [direction, setDirection] = useState<LayoutDirection>('LR');
  const [canvasSearch, setCanvasSearch] = useState('');
  const [showBuiltinFunctions, setShowBuiltinFunctions] = useState(false);
  const [hiddenTypes, setHiddenTypes] = useState<Set<ObjectType>>(new Set());
  const [showFilterBar, setShowFilterBar] = useState(false);
  const [selectedBlockId, setSelectedBlockId] = useState<string>('all');
  const [lineage, setLineage] = useState<ColumnLineageTrace | null>(null);
  const [focusedStage, setFocusedStage] = useState<'start' | 'intermediate' | 'end' | null>(null);

  const sqlBlocks = useMemo(() => extractSqlBlocks(sql, analysis), [sql, analysis]);
  const sectionBlocks = useMemo(
    () => sqlBlocks.filter((b) => b.kind === 'section'),
    [sqlBlocks]
  );
  const statementBlocks = useMemo(
    () => sqlBlocks.filter((b) => b.kind !== 'section'),
    [sqlBlocks]
  );

  const activeBlock = useMemo(
    () =>
      selectedBlockId !== 'all'
        ? sqlBlocks.find((b) => b.id === selectedBlockId) || null
        : null,
    [selectedBlockId, sqlBlocks]
  );

  const activeBlockIdx = useMemo(
    () => (activeBlock ? sqlBlocks.findIndex((b) => b.id === activeBlock.id) : -1),
    [activeBlock, sqlBlocks]
  );

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  // Single managed fitView scheduler so rapid clicks never trigger overlapping animations
  // or zoom onto stale/unmeasured nodes (root cause of disappearing diagram bug).
  const scheduleFitView = useCallback(
    (
      opts: { nodes?: { id: string }[]; padding?: number; maxZoom?: number; duration?: number },
      delayMs = 50
    ) => {
      if (fitTimerRef.current !== null) {
        window.clearTimeout(fitTimerRef.current);
        fitTimerRef.current = null;
      }

      const execute = () => {
        fitTimerRef.current = null;
        const currentNodes = getNodes();
        if (currentNodes.length === 0) return;

        if (opts.nodes && opts.nodes.length > 0) {
          const validSet = new Set(currentNodes.map((cn) => cn.id));
          const safeTargets = opts.nodes.filter((target) => validSet.has(target.id));
          if (safeTargets.length === 0) return;
          fitView({
            nodes: safeTargets,
            padding: opts.padding ?? 0.28,
            maxZoom: opts.maxZoom ?? 1.1,
            minZoom: 0.15,
            duration: opts.duration ?? 300,
          });
        } else {
          fitView({
            padding: opts.padding ?? 0.16,
            minZoom: 0.15,
            duration: opts.duration ?? 260,
          });
        }
      };

      if (delayMs <= 0) {
        window.requestAnimationFrame(execute);
      } else {
        fitTimerRef.current = window.setTimeout(execute, delayMs);
      }
    },
    [fitView, getNodes]
  );

  useEffect(() => {
    return () => {
      if (fitTimerRef.current !== null) {
        window.clearTimeout(fitTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!onRegisterExportContext) return;
    onRegisterExportContext({
      getFlowElement: () =>
        (flowWrapperRef.current?.querySelector('.react-flow') as HTMLElement | null) ?? null,
      getNodes,
    });
  }, [onRegisterExportContext, getNodes]);

  const filteredGraph = useMemo(() => {
    if (!analysis) return { rawNodes: [], rawEdges: [] };

    const scoped = filterGraphByBlock(analysis.nodes, analysis.edges, activeBlock);

    const q = canvasSearch.trim().toLowerCase();
    const rawNodes = scoped.rawNodes.filter((n) => {
      if (hiddenTypes.has(n.object_type)) return false;
      if (
        !showBuiltinFunctions &&
        n.object_type === 'function' &&
        n.subtype !== 'USER_DEFINED_FUNCTION' &&
        n.subtype !== 'TABLE_VALUED_FUNCTION' &&
        !n.operation?.startsWith('CREATE')
      ) {
        return false;
      }
      if (q) {
        const matchNode =
          n.name.toLowerCase().includes(q) ||
          n.full_name.toLowerCase().includes(q) ||
          n.origin.toLowerCase().includes(q) ||
          n.aliases.some((a) => a.toLowerCase().includes(q)) ||
          n.columns.some((c) => c.name.toLowerCase().includes(q));
        if (!matchNode) return false;
      }
      return true;
    });

    const visibleIds = new Set(rawNodes.map((n) => n.id));
    const rawEdges = scoped.rawEdges.filter(
      (e) => visibleIds.has(e.source) && visibleIds.has(e.target)
    );
    return { rawNodes, rawEdges };
  }, [analysis, activeBlock, hiddenTypes, showBuiltinFunctions, canvasSearch]);

  const baseLayout = useMemo(() => {
    return computeDagreLayout(filteredGraph.rawNodes, filteredGraph.rawEdges, direction);
  }, [filteredGraph, direction]);

  const flowBuckets = useMemo(() => {
    const startIds: string[] = [];
    const intermediateIds: string[] = [];
    const endIds: string[] = [];
    let totalSteps = 1;

    baseLayout.flowMeta.forEach((meta, id) => {
      totalSteps = Math.max(totalSteps, meta.totalSteps);
      if (meta.role === 'start') startIds.push(id);
      else if (meta.role === 'end') endIds.push(id);
      else if (meta.role === 'intermediate') intermediateIds.push(id);
    });

    return { startIds, intermediateIds, endIds, totalSteps };
  }, [baseLayout.flowMeta]);

  const neighborIds = useMemo(() => {
    if (!selectedNodeId) return null;
    const set = new Set<string>([selectedNodeId]);
    for (const e of filteredGraph.rawEdges) {
      if (e.source === selectedNodeId) set.add(e.target);
      if (e.target === selectedNodeId) set.add(e.source);
    }
    return set;
  }, [selectedNodeId, filteredGraph.rawEdges]);

  const nodeNameById = useMemo(() => {
    const m = new Map<string, string>();
    if (analysis) {
      for (const n of analysis.nodes) {
        m.set(n.id, n.name);
      }
    }
    return m;
  }, [analysis]);

  const handleNodeJump = useCallback(
    (loc: SourceLocation, nodeId: string) => {
      setFocusedStage(null);
      setLineage(null);
      onSelectNode(nodeId);
      onJumpToCode(loc, nodeId);
    },
    [onSelectNode, onJumpToCode]
  );

  // Reset column lineage, focused stage & block scope when a new analysis arrives
  useEffect(() => {
    setLineage(null);
    setFocusedStage(null);
    setSelectedBlockId('all');
  }, [analysis]);

  const handleSelectBlock = useCallback(
    (blockId: string) => {
      setSelectedBlockId(blockId);
      setFocusedStage(null);
      setLineage(null);
      onSelectNode(null);
      if (blockId !== 'all') {
        const blk = sqlBlocks.find((b) => b.id === blockId);
        if (blk) onJumpToCode(blk.location);
      }
    },
    [sqlBlocks, onSelectNode, onJumpToCode]
  );

  const handleStepBlock = useCallback(
    (delta: -1 | 1) => {
      if (sqlBlocks.length === 0) return;
      const nextIdx =
        activeBlockIdx === -1
          ? delta > 0
            ? 0
            : sqlBlocks.length - 1
          : (activeBlockIdx + delta + sqlBlocks.length) % sqlBlocks.length;
      handleSelectBlock(sqlBlocks[nextIdx].id);
    },
    [sqlBlocks, activeBlockIdx, handleSelectBlock]
  );

  // Clear column lineage when the selection moves elsewhere (pane click, summary panel, etc.)
  useEffect(() => {
    if (lineage && selectedNodeId !== lineage.rootNodeId) {
      setLineage(null);
    }
  }, [selectedNodeId, lineage]);

  const visibleNodeIds = useMemo(
    () => new Set(filteredGraph.rawNodes.map((n) => n.id)),
    [filteredGraph.rawNodes]
  );

  // Click on a column: frame it in the SQL script AND highlight every origin/destination component
  const handleColumnClick = useCallback(
    (col: ColumnItem, nodeId: string) => {
      if (!analysis) return;
      const owner = analysis.nodes.find((n) => n.id === nodeId);
      const trace = traceColumnLineage(analysis, nodeId, col.id);
      setFocusedStage(null);
      setLineage(trace);
      onSelectNode(nodeId);
      onJumpToCode(col.location || owner?.location || analysis.nodes[0].location, nodeId);

      if (trace) {
        const ids = Array.from(trace.nodeRoles.keys()).filter((id) => visibleNodeIds.has(id));
        if (ids.length > 1) {
          scheduleFitView(
            {
              nodes: ids.map((id) => ({ id })),
              padding: 0.28,
              maxZoom: 1.05,
              duration: 360,
            },
            60
          );
        }
      }
    },
    [analysis, onSelectNode, onJumpToCode, visibleNodeIds, scheduleFitView]
  );

  // Click on a lineage chip: jump to that origin column in SQL & center its component
  const handleLineageHopClick = useCallback(
    (hop: LineageHop) => {
      if (!analysis) return;
      const node = analysis.nodes.find((n) => n.id === hop.nodeId);
      if (!node) return;
      const col = hop.columnId ? node.columns.find((c) => c.id === hop.columnId) : null;
      onJumpToCode(col?.location || node.location);
      if (visibleNodeIds.has(node.id)) {
        scheduleFitView({ nodes: [{ id: node.id }], padding: 0.55, maxZoom: 1.15, duration: 320 }, 0);
      }
    },
    [analysis, onJumpToCode, visibleNodeIds, scheduleFitView]
  );

  const handleEdgeJump = useCallback(
    (loc: SourceLocation) => {
      onJumpToCode(loc);
    },
    [onJumpToCode]
  );

  // Sync decorated nodes & edges into React Flow state (including adaptive arrowhead colors)
  useEffect(() => {
    const focusedStageIds =
      focusedStage === 'start'
        ? new Set(flowBuckets.startIds)
        : focusedStage === 'intermediate'
        ? new Set(flowBuckets.intermediateIds)
        : focusedStage === 'end'
        ? new Set(flowBuckets.endIds)
        : null;

    const decoratedNodes = baseLayout.nodes.map((n) => {
      let nodeLineage: { nodeRole: LineageRole; columnRoles: Record<string, LineageRole> } | null =
        null;
      if (lineage) {
        const role = lineage.nodeRoles.get(n.id);
        if (role) {
          const colRoles: Record<string, LineageRole> = {};
          const nd = (n.data as { nodeData: { columns: ColumnItem[] } }).nodeData;
          for (const c of nd.columns) {
            const r = lineage.columnRoles.get(c.id);
            if (r) colRoles[c.id] = r;
          }
          nodeLineage = { nodeRole: role, columnRoles: colRoles };
        }
      }
      return {
        ...n,
        data: {
          ...n.data,
          isSelected: focusedStageIds ? focusedStageIds.has(n.id) : n.id === selectedNodeId,
          isDimmed: focusedStageIds
            ? !focusedStageIds.has(n.id)
            : lineage
            ? !lineage.nodeRoles.has(n.id)
            : neighborIds
            ? !neighborIds.has(n.id)
            : false,
          lineage: nodeLineage,
          onHoverInfo,
          onJumpToCode: handleNodeJump,
          onColumnClick: handleColumnClick,
        },
      };
    });

    const decoratedEdges = baseLayout.edges.map((e) => {
      const isConnected =
        !selectedNodeId || e.source === selectedNodeId || e.target === selectedNodeId;
      const isStageEdge = Boolean(
        focusedStageIds && (focusedStageIds.has(e.source) || focusedStageIds.has(e.target))
      );
      const isLineage = Boolean(lineage && lineage.edgePairs.has(pairKey(e.source, e.target)));
      const edgeKind = (
        (e.data as { edgeData?: { kind?: EdgeKind } } | undefined)?.edgeData?.kind || 'dependency'
      ) as EdgeKind;
      const edgePalette = EDGE_COLORS[edgeKind] || EDGE_COLORS.dependency;
      const arrowColor = isLineage
        ? isDark
          ? '#FBBF24'
          : '#D97706'
        : isDark
        ? edgePalette.strokeDark
        : edgePalette.strokeLight;

      return {
        ...e,
        zIndex: isLineage ? 10 : isStageEdge ? 5 : 0,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 17,
          height: 17,
          color: arrowColor,
        },
        data: {
          ...e.data,
          sourceName: nodeNameById.get(e.source),
          targetName: nodeNameById.get(e.target),
          isLineage,
          isHighlighted: focusedStageIds
            ? isStageEdge
            : lineage
            ? false
            : Boolean(selectedNodeId && isConnected),
          isDimmed: focusedStageIds
            ? !isStageEdge
            : lineage
            ? !isLineage
            : Boolean(selectedNodeId && !isConnected),
          onHoverInfo,
          onJumpToCode: handleEdgeJump,
        },
      };
    });

    // Preserve React Flow measured dimensions (and user-dragged positions within the same layout)
    // so focusing/clicking nodes never wipes bounds or corrupts fitView zoom/pan.
    const layoutKey = `${analysis?.filename ?? ''}:${analysis?.execution_ms ?? 0}:${direction}:${baseLayout.nodes.map((n) => n.id).join(',')}`;
    const isSameLayout = lastLayoutKeyRef.current === layoutKey;
    lastLayoutKeyRef.current = layoutKey;

    setNodes((prevNodes) => {
      const prevById = new Map(prevNodes.map((pn) => [pn.id, pn]));
      return decoratedNodes.map((dn) => {
        const prev = prevById.get(dn.id);
        if (!prev) return dn;
        return {
          ...dn,
          position: isSameLayout ? prev.position : dn.position,
          measured: prev.measured,
          width: prev.width ?? dn.width,
          height: prev.height ?? dn.height,
          selected: prev.selected,
        };
      });
    });
    setEdges(decoratedEdges);
  }, [
    analysis,
    direction,
    baseLayout,
    selectedNodeId,
    neighborIds,
    focusedStage,
    flowBuckets,
    nodeNameById,
    onHoverInfo,
    handleNodeJump,
    handleEdgeJump,
    handleColumnClick,
    lineage,
    setNodes,
    setEdges,
    isDark,
  ]);

  useEffect(() => {
    if (baseLayout.nodes.length > 0) {
      scheduleFitView({ padding: 0.16, duration: 260 }, 80);
    }
  }, [
    analysis,
    selectedBlockId,
    direction,
    isFullscreen,
    isSqlCollapsed,
    isSummaryCollapsed,
    scheduleFitView,
    baseLayout.nodes.length,
  ]);

  useEffect(() => {
    if (!selectedNodeId || focusRequestSeq === 0 || focusRequestSeq === lastFocusSeqRef.current) {
      return;
    }
    const exists = baseLayout.nodes.some((n) => n.id === selectedNodeId);
    if (exists) {
      lastFocusSeqRef.current = focusRequestSeq;
      scheduleFitView(
        {
          nodes: [{ id: selectedNodeId }],
          padding: 0.55,
          maxZoom: 1.15,
          duration: 320,
        },
        40
      );
    }
  }, [focusRequestSeq, selectedNodeId, baseLayout.nodes, scheduleFitView]);

  const focusNodeGroup = (stage: 'start' | 'intermediate' | 'end', ids: string[]) => {
    if (ids.length === 0) return;
    setLineage(null);
    if (focusedStage === stage) {
      setFocusedStage(null);
      onSelectNode(null);
      scheduleFitView({ padding: 0.16, duration: 320 }, 0);
      return;
    }
    setFocusedStage(stage);
    onSelectNode(ids.length === 1 ? ids[0] : null);
    scheduleFitView(
      {
        nodes: ids.map((id) => ({ id })),
        padding: 0.28,
        maxZoom: 1.05,
        duration: 360,
      },
      0
    );
  };

  const toggleObjectType = (t: ObjectType) => {
    setHiddenTypes((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });
  };

  const hasActiveFilter =
    Boolean(canvasSearch.trim()) ||
    hiddenTypes.size > 0 ||
    !showBuiltinFunctions ||
    selectedBlockId !== 'all';

  const resetAllFilters = () => {
    setCanvasSearch('');
    setHiddenTypes(new Set());
    setShowBuiltinFunctions(true);
    setSelectedBlockId('all');
  };

  const minimapNodeColor = useCallback((n: Node) => {
    const nd = (n.data as { nodeData?: { object_type: ObjectType } })?.nodeData;
    return nd ? OBJECT_STYLES[nd.object_type]?.minimapColor || '#4688B5' : '#4688B5';
  }, []);

  const handlePaneClick = useCallback(() => {
    onHoverInfo(null);
    setFocusedStage(null);
    onSelectNode(null);
  }, [onHoverInfo, onSelectNode]);

  return (
    <div className="relative h-full w-full flex flex-col bg-sherlock-50 dark:bg-sherlock-950 transition-colors duration-200">
      {/* Fullscreen Active Notification Banner */}
      {isFullscreen && (
        <div className="shrink-0 px-4 py-2 bg-sherlock-800 dark:bg-sherlock-900 border-b border-sherlock-700 dark:border-[#24384A] flex items-center justify-between gap-3 z-20 text-white">
          <div className="flex items-center gap-3 min-w-0">
            <img src="/logo-dark.png" alt="Sherlock DB" className="h-5 w-auto object-contain shrink-0" />
            <div className="h-4 w-px bg-white/20 shrink-0" />
            <div className="flex items-center gap-2 text-xs text-slate-200 truncate">
              <Info className="w-3.5 h-3.5 text-sherlock-400 shrink-0" />
              <span className="truncate">
                <strong>{t('diag.fsBannerTitle')}</strong> {t('diag.fsBannerPress')}{' '}
                <kbd className="px-1.5 py-0.5 rounded bg-white/10 border border-white/20 font-mono text-[10px] text-amber-300">
                  ESC
                </kbd>{' '}
                {t('diag.fsBannerOr')}{' '}
                <kbd className="px-1.5 py-0.5 rounded bg-white/10 border border-white/20 font-mono text-[10px] text-amber-300">
                  F
                </kbd>{' '}
                {t('diag.fsBannerToReturn')}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/20 text-slate-100 border border-white/15 transition-colors"
              title={isDark ? t('nav.toggleLight') : t('nav.toggleDark')}
            >
              {isDark ? <Sun className="w-3.5 h-3.5 text-amber-300" /> : <Moon className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">
                {isDark ? t('nav.toggleLight') : t('nav.toggleDark')}
              </span>
            </button>
            <button
              type="button"
              onClick={onToggleFullscreen}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold bg-white hover:bg-sherlock-50 text-sherlock-800 shadow-sm transition-colors"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              <span>{t('diag.fsExitBtn')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Diagram Toolbar */}
      <div className="min-h-9 py-1 shrink-0 px-3 border-b border-sherlock-200/90 dark:border-[#1E2E3D] bg-white/90 dark:bg-sherlock-900/85 flex items-center justify-between gap-2 flex-wrap text-xs z-10">
        <div className="flex items-center gap-2 flex-wrap">
          {!isFullscreen && isSqlCollapsed && (
            <button
              type="button"
              onClick={onExpandSql}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sherlock-50 hover:bg-sherlock-100 text-sherlock-700 border border-sherlock-200 dark:bg-[#172633] dark:hover:bg-[#1E3142] dark:text-sherlock-300 dark:border-[#2B4256] text-[11px] font-medium transition-colors"
              title="Expandir ventana de código SQL"
            >
              <PanelLeftOpen className="w-3 h-3" />
              <span>{t('diag.showSql')}</span>
            </button>
          )}

          <Network className="w-3.5 h-3.5 text-sherlock-600 dark:text-sherlock-400" />
          <span className="font-semibold text-sherlock-800 dark:text-slate-200">
            {t('diag.title')}
          </span>
          {analysis && (
            <span className="text-[10px] font-mono font-medium bg-sherlock-100 dark:bg-[#192835] text-sherlock-700 dark:text-slate-300 border border-sherlock-200/80 dark:border-[#263B4D] px-1.5 py-0.5 rounded">
              {filteredGraph.rawNodes.length} {t('diag.nodes')} · {filteredGraph.rawEdges.length}{' '}
              {t('diag.relations')}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {/* Quick Canvas Search */}
          <div className="relative flex items-center">
            <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
            <input
              type="text"
              value={canvasSearch}
              onChange={(e) => setCanvasSearch(e.target.value)}
              placeholder={t('diag.filterPlaceholder')}
              className="pl-6 pr-6 py-0.5 w-28 focus:w-40 transition-all rounded bg-sherlock-50 dark:bg-sherlock-950 border border-sherlock-200 dark:border-[#263A4B] focus:border-sherlock-500 dark:focus:border-sherlock-400 text-[11px] text-sherlock-800 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
            />
            {canvasSearch && (
              <button
                type="button"
                onClick={() => setCanvasSearch('')}
                className="absolute right-1.5 text-slate-400 hover:text-sherlock-800 dark:hover:text-white"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Layout Direction Toggle */}
          <button
            type="button"
            onClick={() => setDirection((d) => (d === 'LR' ? 'TB' : 'LR'))}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white hover:bg-sherlock-50 text-sherlock-800 border border-sherlock-200 dark:bg-[#172531] dark:hover:bg-[#1F3140] dark:text-slate-200 dark:border-[#2A3F52] text-[11px] font-medium transition-colors"
            title="Cambiar orientación del flujo (Izquierda → Derecha / Arriba → Abajo)"
          >
            {direction === 'LR' ? (
              <>
                <ArrowLeftRight className="w-3 h-3 text-sherlock-600 dark:text-sherlock-400" />{' '}
                {t('diag.flowLR')}
              </>
            ) : (
              <>
                <ArrowDownUp className="w-3 h-3 text-sherlock-600 dark:text-sherlock-400" />{' '}
                {t('diag.flowTB')}
              </>
            )}
          </button>

          {/* Toggle Layer Filter Bar */}
          <button
            type="button"
            onClick={() => setShowFilterBar((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-colors ${
              showFilterBar || hiddenTypes.size > 0
                ? 'bg-sherlock-100 text-sherlock-800 border-sherlock-300 dark:bg-sherlock-500/20 dark:text-sherlock-300 dark:border-sherlock-400/40'
                : 'bg-white hover:bg-sherlock-50 text-slate-600 border-sherlock-200 dark:bg-[#172531] dark:hover:bg-[#1F3140] dark:text-slate-300 dark:border-[#2A3F52]'
            }`}
            title="Mostrar/ocultar barra de filtro de capas"
          >
            <Filter className="w-3 h-3" />
            <span>{t('diag.layers')}</span>
            {hiddenTypes.size > 0 && (
              <span className="font-mono text-[10px] opacity-80">({hiddenTypes.size})</span>
            )}
          </button>

          {/* Fit Entire Diagram */}
          <button
            type="button"
            onClick={() => {
              setFocusedStage(null);
              setLineage(null);
              onSelectNode(null);
              scheduleFitView({ padding: 0.16, duration: 280 }, 0);
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white hover:bg-sherlock-50 text-sherlock-700 border border-sherlock-200 dark:bg-[#172531] dark:hover:bg-[#1F3140] dark:text-slate-300 dark:border-[#2A3F52] text-[11px] font-medium transition-colors"
            title="Encuadrar todo el diagrama"
          >
            <Focus className="w-3 h-3" /> {t('diag.fit')}
          </button>

          {/* Export Button (only in fullscreen where TopBar tool strip is hidden) */}
          {isFullscreen && onOpenExport && nodes.length > 0 && (
            <button
              type="button"
              onClick={onOpenExport}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white hover:bg-sherlock-50 text-sherlock-700 border border-sherlock-200 dark:bg-[#172531] dark:hover:bg-[#1F3140] dark:text-sherlock-300 dark:border-[#2A3F52] text-[11px] font-medium transition-colors"
              title="Exportar diagrama a PDF o imagen (PNG, JPEG, WebP, SVG)"
            >
              <Download className="w-3 h-3" /> {t('diag.export')}
            </button>
          )}

          {/* Fullscreen Toggle Button */}
          <button
            type="button"
            onClick={onToggleFullscreen}
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border text-[11px] font-medium transition-colors ${
              isFullscreen
                ? 'bg-amber-100 hover:bg-amber-200/80 text-amber-900 border-amber-300 dark:bg-amber-500/20 dark:hover:bg-amber-500/30 dark:text-amber-200 dark:border-amber-500/40'
                : 'bg-sherlock-800 hover:bg-sherlock-700 text-white border-sherlock-800 dark:bg-[#22394C] dark:hover:bg-[#2B4860] dark:text-sky-100 dark:border-sherlock-400/35'
            }`}
            title={
              isFullscreen
                ? 'Salir de pantalla completa (Tecla ESC o F)'
                : 'Ver diagrama en pantalla completa (Tecla F)'
            }
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3 h-3" />
                <span>{t('diag.exitFs')}</span>
              </>
            ) : (
              <>
                <Expand className="w-3 h-3" />
                <span>{t('diag.fs')}</span>
              </>
            )}
          </button>

          {!isFullscreen && isSummaryCollapsed && (
            <button
              type="button"
              onClick={onExpandSummary}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sherlock-50 hover:bg-sherlock-100 text-sherlock-700 border border-sherlock-200 dark:bg-[#172633] dark:hover:bg-[#1E3142] dark:text-sherlock-300 dark:border-[#2B4256] text-[11px] font-medium transition-colors"
              title="Expandir panel de resumen y dependencias"
            >
              <span>{t('diag.showSummary')}</span>
              <PanelRightOpen className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Layer Filter Bar */}
      {showFilterBar && (
        <div className="shrink-0 px-3 py-1.5 bg-sherlock-50/90 dark:bg-[#0F1922] border-b border-sherlock-200/80 dark:border-[#1E2E3D] flex items-center gap-1.5 flex-wrap z-10">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mr-1">
            {t('diag.visibleLayers')}
          </span>
          {ALL_OBJECT_TYPES.map((objType) => {
            const st = OBJECT_STYLES[objType];
            const active = !hiddenTypes.has(objType);
            const minimapNodeColor = useCallback((n: Node) => {
    const nd = (n.data as { nodeData?: { object_type: ObjectType } })?.nodeData;
    return nd ? OBJECT_STYLES[nd.object_type]?.minimapColor || '#4688B5' : '#4688B5';
  }, []);

  const handlePaneClick = useCallback(() => {
    onHoverInfo(null);
    setFocusedStage(null);
    onSelectNode(null);
  }, [onHoverInfo, onSelectNode]);

  return (
              <button
                key={objType}
                type="button"
                onClick={() => toggleObjectType(objType)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border transition-all ${
                  active
                    ? st.badgeClass
                    : 'bg-white/60 dark:bg-sherlock-900 text-slate-400 dark:text-slate-500 border-sherlock-200/70 dark:border-[#1F3040] line-through'
                }`}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: active ? st.dotColor : '#94a3b8' }}
                />
                {t(`obj.plural.${objType}` as TranslationKey)}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setShowBuiltinFunctions((v) => !v)}
            className={`ml-auto px-2 py-0.5 rounded text-[10px] font-medium border transition-colors ${
              showBuiltinFunctions
                ? 'bg-teal-100/80 text-teal-800 border-teal-300 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/30'
                : 'bg-white text-slate-500 border-sherlock-200 dark:bg-sherlock-900 dark:text-slate-400 dark:border-[#1F3040]'
            }`}
          >
            {showBuiltinFunctions ? t('diag.builtinVisible') : t('diag.builtinUdfsOnly')}
          </button>
        </div>
      )}

      {/* Compact Flow Stage Strip + Statement / Block Scope Selector */}
      {(nodes.length > 0 || sqlBlocks.length > 1) && (
        <div className="shrink-0 px-3 py-1.5 bg-[var(--surface)]/80 border-b border-[var(--border)] flex items-center justify-between gap-2 flex-wrap text-[11px] z-10">
          <div className="flex items-center gap-1.5 flex-wrap">
            {nodes.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => focusNodeGroup('start', flowBuckets.startIds)}
                  disabled={flowBuckets.startIds.length === 0}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 dark:text-emerald-200 dark:border-emerald-500/40 font-medium transition-all disabled:opacity-40 ${
                    focusedStage === 'start' ? 'ring-2 ring-emerald-500 dark:ring-emerald-400' : ''
                  }`}
                >
                  <Play className="w-2.5 h-2.5 fill-current" />
                  <span>{t('diag.stageOrigins')} ({flowBuckets.startIds.length})</span>
                </button>

                <ArrowRight className="w-3 h-3 text-slate-400 dark:text-slate-600" />

                <button
                  type="button"
                  onClick={() => focusNodeGroup('intermediate', flowBuckets.intermediateIds)}
                  disabled={flowBuckets.intermediateIds.length === 0}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--surface-raised)] hover:bg-[var(--surface-hover)] text-[var(--ink-secondary)] border border-[var(--border)] font-medium transition-all disabled:opacity-40 ${
                    focusedStage === 'intermediate' ? 'ring-2 ring-[var(--accent)]' : ''
                  }`}
                >
                  <Workflow className="w-3 h-3 text-[var(--accent)]" />
                  <span>{t('diag.stageTransforms')} ({flowBuckets.intermediateIds.length})</span>
                </button>

                <ArrowRight className="w-3 h-3 text-slate-400 dark:text-slate-600" />

                <button
                  type="button"
                  onClick={() => focusNodeGroup('end', flowBuckets.endIds)}
                  disabled={flowBuckets.endIds.length === 0}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--accent)] text-[var(--on-accent)] border border-transparent font-medium transition-all disabled:opacity-40 ${
                    focusedStage === 'end' ? 'ring-2 ring-[var(--focus)]' : ''
                  }`}
                >
                  <CheckCircle2 className="w-3 h-3" />
                  <span>{t('diag.stageTarget')} ({flowBuckets.endIds.length})</span>
                </button>
              </>
            )}
          </div>

          {/* Statement / Block Scope Selector (appears for multi-statement scripts) */}
          {sqlBlocks.length > 1 && (
            <div className="flex items-center gap-1 min-w-0">
              <div className="inline-flex items-center gap-1.5 h-6 pl-2 pr-1 rounded-md border border-[var(--border-control)] bg-[var(--surface)] text-[var(--ink)] max-w-[300px]">
                <ListTree className="w-3 h-3 text-[var(--accent)] shrink-0" />
                <select
                  aria-label={t('diag.scopeLabel')}
                  value={selectedBlockId}
                  onChange={(e) => handleSelectBlock(e.target.value)}
                  className="bg-transparent text-[11px] font-medium text-[var(--ink)] focus:outline-none cursor-pointer truncate max-w-[230px]"
                >
                  <option
                    value="all"
                    className="bg-white dark:bg-sherlock-900 text-sherlock-800 dark:text-slate-100"
                  >
                    {t('diag.scopeAll')} ({statementBlocks.length})
                  </option>
                  {sectionBlocks.length > 0 && (
                    <optgroup
                      label={t('diag.scopeSections')}
                      className="bg-white dark:bg-sherlock-900 text-sherlock-800 dark:text-slate-100"
                    >
                      {sectionBlocks.map((sec) => (
                        <option
                          key={sec.id}
                          value={sec.id}
                          className="bg-white dark:bg-sherlock-900 text-sherlock-800 dark:text-slate-100"
                        >
                          § {sec.label} ({sec.nodeIds.length})
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup
                    label={t('diag.scopeStatements')}
                    className="bg-white dark:bg-sherlock-900 text-sherlock-800 dark:text-slate-100"
                  >
                    {statementBlocks.map((blk) => (
                      <option
                        key={blk.id}
                        value={blk.id}
                        className="bg-white dark:bg-sherlock-900 text-sherlock-800 dark:text-slate-100"
                      >
                        {blk.index}. {blk.label} (L{blk.startLine} · {blk.nodeIds.length})
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <div className="inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--surface)] overflow-hidden shrink-0">
                <button
                  type="button"
                  onClick={() => handleStepBlock(-1)}
                  title={t('diag.scopePrev')}
                  aria-label={t('diag.scopePrev')}
                  className="h-6 w-6 inline-flex items-center justify-center text-[var(--ink-secondary)] hover:bg-[var(--surface-raised)] hover:text-[var(--ink)] transition-colors"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleStepBlock(1)}
                  title={t('diag.scopeNext')}
                  aria-label={t('diag.scopeNext')}
                  className="h-6 w-6 inline-flex items-center justify-center border-l border-[var(--border)] text-[var(--ink-secondary)] hover:bg-[var(--surface-raised)] hover:text-[var(--ink)] transition-colors"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {activeBlock && (
                <button
                  type="button"
                  onClick={() => handleSelectBlock('all')}
                  title={t('diag.scopeAll')}
                  aria-label={t('diag.scopeAll')}
                  className="h-6 px-1.5 rounded-md text-[10.5px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-raised)] transition-colors shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* React Flow Canvas */}
      <div ref={flowWrapperRef} className="flex-1 min-h-0 relative">
        {nodes.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-500 gap-3 p-6 text-center">
            <img
              src={isDark ? '/logo-mark-dark.png' : '/logo-mark-light.png'}
              alt="Sherlock DB"
              className="w-14 h-14 object-contain opacity-30"
            />
            {analysis && analysis.nodes.length > 0 && hasActiveFilter ? (
              <>
                <p className="text-sm font-semibold text-sherlock-800 dark:text-slate-300">
                  {t('diag.noFilterMatchTitle')}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md leading-relaxed">
                  {t('diag.noFilterMatchSub')}
                </p>
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-sherlock-800 hover:bg-sherlock-700 dark:bg-[#2F75A3] dark:hover:bg-[#3A86B7] text-white shadow-corp transition-colors"
                >
                  <Filter className="w-3.5 h-3.5" />
                  <span>{t('diag.resetFilters')}</span>
                </button>
              </>
            ) : analysis && analysis.nodes.length === 0 ? (
              <>
                <p className="text-sm font-semibold text-sherlock-800 dark:text-slate-300">
                  {t('diag.noObjectsDetectedTitle')}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md leading-relaxed">
                  {t('diag.noObjectsDetectedSub')}
                </p>
              </>
            ) : (
              <div className="max-w-md space-y-4">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[var(--ink)]">
                    {t('diag.emptyTitle')}
                  </p>
                  <p className="text-xs sdb-muted leading-relaxed">
                    {t('diag.emptySub')}
                  </p>
                </div>

                {(onEmptyUploadFile || onEmptyOpenRepository || onEmptyLoadSample) && (
                  <div className="flex flex-col items-center gap-2.5 pt-1">
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {onEmptyUploadFile && (
                        <>
                          <input
                            ref={emptyFileInputRef}
                            type="file"
                            accept=".sql,.ddl,.dml,.prc,.fnc,.pkb,.pks,.vw,.txt"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) {
                                onEmptyUploadFile(f);
                                e.target.value = '';
                              }
                            }}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => emptyFileInputRef.current?.click()}
                            className="sdb-btn sdb-btn-secondary h-8 px-3"
                          >
                            <FileUp className="w-3.5 h-3.5" />
                            <span>{t('nav.uploadSql')}</span>
                          </button>
                        </>
                      )}
                      {onEmptyOpenRepository && (
                        <button
                          type="button"
                          onClick={onEmptyOpenRepository}
                          className="sdb-btn sdb-btn-secondary h-8 px-3"
                        >
                          <FolderGit2 className="w-3.5 h-3.5" />
                          <span>{t('repo.viewAllRepo')}</span>
                        </button>
                      )}
                    </div>
                    {onEmptyLoadSample && (
                      <button
                        type="button"
                        onClick={onEmptyLoadSample}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:underline"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>{t('home.examples.try')}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onPaneClick={handlePaneClick}
            onlyRenderVisibleElements
            minZoom={0.12}
            maxZoom={2.2}
            proOptions={{ hideAttribution: true }}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={22}
              size={1.3}
              color={isDark ? '#203344' : '#C9D7E4'}
            />
            <Controls
              showInteractive={false}
              className="!bg-white dark:!bg-sherlock-900 !border-sherlock-200 dark:!border-[#263B4D] !shadow-corp-md !rounded-lg overflow-hidden [&>button]:!bg-white dark:[&>button]:!bg-sherlock-900 [&>button]:!border-sherlock-200 dark:[&>button]:!border-[#1F3141] [&>button]:!fill-sherlock-800 dark:[&>button]:!fill-slate-300 hover:[&>button]:!bg-sherlock-50 dark:hover:[&>button]:!bg-[#192A38]"
            />
            <MiniMap
              pannable
              zoomable
              nodeColor={minimapNodeColor}
              maskColor={isDark ? 'rgba(11, 18, 24, 0.78)' : 'rgba(233, 239, 245, 0.75)'}
              className="!bg-white/95 dark:!bg-sherlock-900/95 !border !border-sherlock-200 dark:!border-[#25394B] !rounded-xl !shadow-corp-md"
            />
          </ReactFlow>
        )}

        {/* Column Lineage Panel (origins & destinations of the clicked column) */}
        {lineage && (
          <div className="absolute top-3 left-3 z-10 w-[340px] max-w-[calc(100%-1.5rem)] rounded-xl bg-white/95 dark:bg-sherlock-900/95 border border-amber-300 dark:border-amber-500/45 shadow-corp-lg text-[11px] text-sherlock-800 dark:text-slate-200 overflow-hidden">
            <div className="px-3 py-2 bg-amber-50 dark:bg-amber-500/15 border-b border-amber-200 dark:border-amber-500/30 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-200">
                  <GitBranch className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('diag.lineageTitle')}</span>
                </div>
                <div className="mt-0.5 font-mono font-bold text-sherlock-800 dark:text-white truncate">
                  {nodeNameById.get(lineage.rootNodeId)}.{lineage.rootColumnName}
                </div>
                <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                  {lineage.upstream.length} {t('diag.lineageSources')} · {lineage.downstream.length}{' '}
                  {t('diag.lineageTargets')} · {lineage.nodeRoles.size} {t('diag.lineageComponents')}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLineage(null)}
                className="text-slate-400 hover:text-sherlock-800 dark:hover:text-white shrink-0"
                title="Limpiar linaje"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="max-h-56 overflow-y-auto p-2.5 space-y-2">
              {lineage.upstream.length === 0 && lineage.downstream.length === 0 && (
                <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                  {t('diag.lineageEmpty')}
                </p>
              )}

              {lineage.upstream.length > 0 && (
                <div>
                  <div className="text-[9.5px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 mb-1">
                    {t('diag.sourcesHeading')}
                  </div>
                  <div className="flex flex-col gap-1">
                    {lineage.upstream.map((hop, i) => (
                      <button
                        key={`up-${hop.nodeId}-${hop.columnId ?? hop.columnName}-${i}`}
                        type="button"
                        onClick={() => handleLineageHopClick(hop)}
                        className="text-left px-2 py-1 rounded-md bg-amber-50/70 hover:bg-amber-100 border border-amber-200 dark:bg-amber-500/10 dark:hover:bg-amber-500/20 dark:border-amber-500/30 font-mono transition-colors flex items-center gap-1.5"
                        style={{ marginLeft: Math.min(hop.depth - 1, 4) * 10 }}
                        title="Ir a esta columna de origen en el SQL y en el diagrama"
                      >
                        <span className="text-[9px] font-sans font-semibold text-amber-700 dark:text-amber-300 shrink-0">
                          N{hop.depth}
                        </span>
                        <span className="truncate">
                          <span className="text-slate-500 dark:text-slate-400">{hop.nodeName}.</span>
                          <span className="font-semibold">{hop.columnName}</span>
                        </span>
                        {!visibleNodeIds.has(hop.nodeId) && (
                          <span className="ml-auto text-[9px] font-sans text-slate-400 shrink-0">
                            {t('diag.hidden')}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {lineage.downstream.length > 0 && (
                <div>
                  <div className="text-[9.5px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300 mb-1">
                    {t('diag.targetsHeading')}
                  </div>
                  <div className="flex flex-col gap-1">
                    {lineage.downstream.map((hop, i) => (
                      <button
                        key={`down-${hop.nodeId}-${hop.columnId ?? hop.columnName}-${i}`}
                        type="button"
                        onClick={() => handleLineageHopClick(hop)}
                        className="text-left px-2 py-1 rounded-md bg-sky-50/70 hover:bg-sky-100 border border-sky-200 dark:bg-sky-500/10 dark:hover:bg-sky-500/20 dark:border-sky-500/30 font-mono transition-colors flex items-center gap-1.5"
                        style={{ marginLeft: Math.min(hop.depth - 1, 4) * 10 }}
                        title="Ir a esta columna destino en el SQL y en el diagrama"
                      >
                        <span className="text-[9px] font-sans font-semibold text-sky-700 dark:text-sky-300 shrink-0">
                          N{hop.depth}
                        </span>
                        <span className="truncate">
                          <span className="text-slate-500 dark:text-slate-400">{hop.nodeName}.</span>
                          <span className="font-semibold">{hop.columnName}</span>
                        </span>
                        {!visibleNodeIds.has(hop.nodeId) && (
                          <span className="ml-auto text-[9px] font-sans text-slate-400 shrink-0">
                            {t('diag.hidden')}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Active Focus Banner */}
        {selectedNodeId && !lineage && (
          <div className="absolute top-3 left-3 z-10 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/95 dark:bg-sherlock-900/95 border border-sherlock-300 dark:border-sherlock-400/45 text-[11px] text-sherlock-800 dark:text-sky-200 shadow-corp-md">
            <span>
              {t('diag.focusing')}{' '}
              <strong className="font-mono text-sherlock-800 dark:text-white">
                {nodeNameById.get(selectedNodeId) || selectedNodeId}
              </strong>
            </span>
            {isFullscreen && (
              <button
                type="button"
                onClick={() => {
                  onExpandSql();
                  onToggleFullscreen();
                }}
                className="px-2 py-0.5 rounded bg-sherlock-100 hover:bg-sherlock-200 text-sherlock-800 dark:bg-sherlock-500/20 dark:hover:bg-sherlock-500/30 dark:text-sky-200 border border-sherlock-200 dark:border-sherlock-400/40 text-[10px] font-medium"
              >
                {t('diag.viewInEditor')}
              </button>
            )}
            <button
              type="button"
              onClick={() => onSelectNode(null)}
              className="text-slate-400 hover:text-sherlock-800 dark:hover:text-white"
              title={t('diag.clearSelection')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export const DiagramCanvas: React.FC<DiagramCanvasProps> = (props) => (
  <ReactFlowProvider>
    <DiagramCanvasInner {...props} />
  </ReactFlowProvider>
);
