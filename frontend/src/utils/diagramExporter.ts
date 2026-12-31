import { getNodesBounds, Node } from '@xyflow/react';
import { toCanvas, toSvg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { AnalyzeResponse } from '../types/analysis';

export type ExportFormat = 'png' | 'jpeg' | 'webp' | 'svg' | 'pdf';
export type ExportCaptureScope = 'full' | 'viewport';
export type ExportBackground = 'dark' | 'slate' | 'light' | 'transparent';
export type PdfPageSize = 'auto_fit' | 'a4' | 'a3' | 'letter';

export interface ExportOptions {
  format: ExportFormat;
  /** Resolution multiplier: e.g. 1 (Standard) up to 4 (Ultra 4K/Print) */
  resolutionScale: number;
  /** Compression quality from 10 to 100 (used for JPEG, WEBP, and PDF image stream) */
  qualityPercent: number;
  scope: ExportCaptureScope;
  background: ExportBackground;
  pdfPageSize: PdfPageSize;
  includePdfHeader: boolean;
  locale?: 'en' | 'es';
}

export interface DiagramExportContext {
  getFlowElement: () => HTMLElement | null;
  getNodes: () => Node[];
}

const MAX_CANVAS_SIDE_PX = 14000;

export function resolveBackgroundColor(
  bg: ExportBackground,
  format: ExportFormat
): string | undefined {
  if (bg === 'transparent') {
    if (format === 'jpeg' || format === 'pdf') return '#F4F7FA';
    return undefined;
  }
  if (bg === 'light') return '#F4F7FA';
  if (bg === 'slate') return '#121C24';
  return '#0B1218';
}

export function estimateExportDimensions(
  ctx: DiagramExportContext | null,
  scope: ExportCaptureScope,
  resolutionScale: number
): {
  baseWidth: number;
  baseHeight: number;
  outWidth: number;
  outHeight: number;
  effectiveScale: number;
} {
  let baseWidth = 1280;
  let baseHeight = 720;

  if (ctx) {
    if (scope === 'full') {
      const nodes = ctx.getNodes();
      if (nodes.length > 0) {
        const bounds = getNodesBounds(nodes);
        const pad = 64;
        baseWidth = Math.max(640, Math.ceil(bounds.width + pad * 2));
        baseHeight = Math.max(420, Math.ceil(bounds.height + pad * 2));
      }
    } else {
      const el = ctx.getFlowElement();
      if (el) {
        const rect = el.getBoundingClientRect();
        baseWidth = Math.max(320, Math.ceil(rect.width));
        baseHeight = Math.max(240, Math.ceil(rect.height));
      }
    }
  }

  const maxAllowedScale = MAX_CANVAS_SIDE_PX / Math.max(baseWidth, baseHeight, 1);
  const effectiveScale = Math.max(0.5, Math.min(resolutionScale, maxAllowedScale));

  return {
    baseWidth,
    baseHeight,
    outWidth: Math.round(baseWidth * effectiveScale),
    outHeight: Math.round(baseHeight * effectiveScale),
    effectiveScale,
  };
}

export async function exportDiagram(
  ctx: DiagramExportContext,
  options: ExportOptions,
  analysis: AnalyzeResponse | null,
  filenameBase?: string | null
): Promise<void> {
  const flowEl = ctx.getFlowElement();
  if (!flowEl) {
    throw new Error('No se encontró el lienzo del diagrama para exportar.');
  }
  const viewportEl = flowEl.querySelector('.react-flow__viewport') as HTMLElement | null;
  if (!viewportEl) {
    throw new Error('No se encontró la capa vectorial del diagrama.');
  }

  const nodes = ctx.getNodes();
  if (nodes.length === 0) {
    throw new Error('El diagrama no tiene nodos para exportar.');
  }

  const { baseWidth, baseHeight, effectiveScale } = estimateExportDimensions(
    ctx,
    options.scope,
    options.resolutionScale
  );
  const bgColor = resolveBackgroundColor(options.background, options.format);
  const qualityFloat = Math.max(0.1, Math.min(1.0, options.qualityPercent / 100));

  const cleanBaseName = (filenameBase || `sherlock-db-${analysis?.dialect.id || 'sql'}`)
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_');

  // Clone React Flow SVG <defs> (arrow markers) inside viewport so exported edges keep arrowheads
  const markerDefs = flowEl.querySelectorAll('svg defs');
  let injectedSvg: SVGSVGElement | null = null;
  if (markerDefs.length > 0) {
    injectedSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    injectedSvg.setAttribute('width', '0');
    injectedSvg.setAttribute('height', '0');
    injectedSvg.style.position = 'absolute';
    injectedSvg.style.pointerEvents = 'none';
    markerDefs.forEach((d) => {
      injectedSvg!.appendChild(d.cloneNode(true));
    });
    viewportEl.prepend(injectedSvg);
  }

  try {
    const isFull = options.scope === 'full';
    const bounds = getNodesBounds(nodes);
    const pad = 64;

    const targetEl = isFull ? viewportEl : flowEl;
    const renderOptions = {
      backgroundColor: bgColor,
      width: baseWidth,
      height: baseHeight,
      pixelRatio: options.format === 'svg' ? 1 : effectiveScale,
      skipFonts: true,
      cacheBust: false,
      style: isFull
        ? {
            width: `${baseWidth}px`,
            height: `${baseHeight}px`,
            transform: `translate(${-bounds.x + pad}px, ${-bounds.y + pad}px) scale(1)`,
            transformOrigin: '0 0',
          }
        : undefined,
      filter: (domNode: HTMLElement) => {
        if (!domNode?.classList) return true;
        if (
          domNode.classList.contains('react-flow__minimap') ||
          domNode.classList.contains('react-flow__controls') ||
          domNode.classList.contains('react-flow__panel') ||
          domNode.classList.contains('react-flow__attribution')
        ) {
          return false;
        }
        return true;
      },
    };

    if (options.format === 'svg') {
      const svgDataUrl = await toSvg(targetEl, renderOptions);
      triggerDownload(svgDataUrl, `${cleanBaseName}.svg`);
      return;
    }

    const canvas = await toCanvas(targetEl, renderOptions);

    if (options.format === 'png') {
      const blob = await canvasToBlob(canvas, 'image/png');
      downloadBlob(blob, `${cleanBaseName}.png`);
      return;
    }

    if (options.format === 'jpeg') {
      const blob = await canvasToBlob(canvas, 'image/jpeg', qualityFloat);
      downloadBlob(blob, `${cleanBaseName}.jpg`);
      return;
    }

    if (options.format === 'webp') {
      const blob = await canvasToBlob(canvas, 'image/webp', qualityFloat);
      downloadBlob(blob, `${cleanBaseName}.webp`);
      return;
    }

    if (options.format === 'pdf') {
      exportCanvasToPdf(
        canvas,
        options,
        analysis,
        cleanBaseName,
        qualityFloat,
        bgColor || '#F4F7FA'
      );
    }
  } finally {
    if (injectedSvg && injectedSvg.parentNode) {
      injectedSvg.parentNode.removeChild(injectedSvg);
    }
  }
}

function exportCanvasToPdf(
  canvas: HTMLCanvasElement,
  options: ExportOptions,
  analysis: AnalyzeResponse | null,
  cleanBaseName: string,
  qualityFloat: number,
  bgHex: string
): void {
  const imgMime = qualityFloat >= 0.98 ? 'image/png' : 'image/jpeg';
  const imgAlias = qualityFloat >= 0.98 ? 'PNG' : 'JPEG';
  const imgData = canvas.toDataURL(imgMime, qualityFloat);

  const imgW = canvas.width;
  const imgH = canvas.height;
  const isLandscape = imgW >= imgH;
  const headerH = options.includePdfHeader ? 54 : 0;

  if (options.pdfPageSize === 'auto_fit') {
    const ptW = Math.max(540, Math.round((imgW / Math.max(1, options.resolutionScale)) * 0.75) + 48);
    const ptH = Math.max(
      380,
      Math.round((imgH / Math.max(1, options.resolutionScale)) * 0.75) + 48 + headerH
    );

    const pdf = new jsPDF({
      orientation: ptW >= ptH ? 'landscape' : 'portrait',
      unit: 'pt',
      format: [ptW, ptH],
      compress: true,
    });

    fillPdfBackground(pdf, ptW, ptH, bgHex);
    if (options.includePdfHeader) {
      drawPdfHeader(pdf, ptW, analysis, cleanBaseName, bgHex, options.locale);
    }
    pdf.addImage(
      imgData,
      imgAlias,
      24,
      24 + headerH,
      ptW - 48,
      ptH - 48 - headerH,
      undefined,
      'FAST'
    );
    pdf.save(`${cleanBaseName}.pdf`);
    return;
  }

  const pdf = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'pt',
    format: options.pdfPageSize,
    compress: true,
  });

  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  fillPdfBackground(pdf, pageW, pageH, bgHex);

  if (options.includePdfHeader) {
    drawPdfHeader(pdf, pageW, analysis, cleanBaseName, bgHex, options.locale);
  }

  const margin = 24;
  const availW = pageW - margin * 2;
  const availH = pageH - margin * 2 - headerH;
  const ratio = Math.min(availW / imgW, availH / imgH);
  const drawW = imgW * ratio;
  const drawH = imgH * ratio;
  const offsetX = margin + (availW - drawW) / 2;
  const offsetY = margin + headerH + (availH - drawH) / 2;

  pdf.addImage(imgData, imgAlias, offsetX, offsetY, drawW, drawH, undefined, 'FAST');
  pdf.save(`${cleanBaseName}.pdf`);
}

function fillPdfBackground(pdf: jsPDF, w: number, h: number, hex: string): void {
  const { r, g, b } = hexToRgb(hex);
  pdf.setFillColor(r, g, b);
  pdf.rect(0, 0, w, h, 'F');
}

function drawPdfHeader(
  pdf: jsPDF,
  pageW: number,
  analysis: AnalyzeResponse | null,
  cleanBaseName: string,
  bgHex: string,
  locale: 'en' | 'es' = 'en'
): void {
  const isEs = locale === 'es';
  const lower = bgHex.toLowerCase();
  const isLight = lower === '#f4f7fa' || lower === '#f8fafc' || lower === '#ffffff';
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  // Corporate Sherlock DB title colors (#1C2A33 in light mode, #F1F5F9 in dark mode)
  pdf.setTextColor(isLight ? 28 : 241, isLight ? 42 : 245, isLight ? 51 : 249);
  pdf.text(
    isEs
      ? `Sherlock DB — Arquitectura y Linaje SQL (${cleanBaseName})`
      : `Sherlock DB — SQL Architecture & Lineage (${cleanBaseName})`,
    24,
    28
  );

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  // Secondary corporate steel-petrol (#2E4659 in light mode, #94A8B8 in dark mode)
  pdf.setTextColor(isLight ? 46 : 148, isLight ? 70 : 168, isLight ? 89 : 184);
  const metaLine = analysis
    ? isEs
      ? `Motor: ${analysis.dialect.name}  |  Tablas: ${
          analysis.summary.counts.tables ?? 0
        }  |  Vistas: ${analysis.summary.counts.views ?? 0}  |  CTEs: ${
          analysis.summary.counts.ctes ?? 0
        }  |  JOINs: ${analysis.summary.counts.joins ?? 0}  |  Dependencias: ${
          analysis.summary.counts.dependencies ?? 0
        }  |  100% Analisis Estatico`
      : `Engine: ${analysis.dialect.name}  |  Tables: ${
          analysis.summary.counts.tables ?? 0
        }  |  Views: ${analysis.summary.counts.views ?? 0}  |  CTEs: ${
          analysis.summary.counts.ctes ?? 0
        }  |  JOINs: ${analysis.summary.counts.joins ?? 0}  |  Dependencies: ${
          analysis.summary.counts.dependencies ?? 0
        }  |  100% Static Analysis`
    : isEs
    ? '100% Analisis Estatico SQL'
    : '100% Static SQL Analysis';
  pdf.text(metaLine, 24, 44);

  pdf.setDrawColor(isLight ? 212 : 34, isLight ? 224 : 53, isLight ? 236 : 69);
  pdf.setLineWidth(0.75);
  pdf.line(24, 52, pageW - 24, 52);
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const num = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('No fue posible codificar la imagen en el navegador.'));
      },
      mimeType,
      quality
    );
  });
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  triggerDownload(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function triggerDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
