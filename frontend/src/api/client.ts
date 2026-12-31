import { AnalyzeResponse, DialectInfo, SampleQuery } from '../types/analysis';

const API_BASE = '/api/v1';

export interface ServerClock {
  server_date: string;
  server_utc_iso: string;
  next_reset_utc_iso: string;
  seconds_until_reset: number;
}

export async function fetchServerClock(): Promise<ServerClock> {
  const res = await fetch(`${API_BASE}/time`, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Error al obtener hora del servidor (${res.status})`);
  }
  return res.json();
}

export async function fetchDialects(): Promise<DialectInfo[]> {
  const res = await fetch(`${API_BASE}/dialects`);
  if (!res.ok) {
    throw new Error(`Error al cargar dialectos SQL (${res.status})`);
  }
  return res.json();
}

export async function fetchExamples(dialect?: string): Promise<SampleQuery[]> {
  const url = dialect
    ? `${API_BASE}/examples?dialect=${encodeURIComponent(dialect)}`
    : `${API_BASE}/examples`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Error al cargar ejemplos SQL (${res.status})`);
  }
  return res.json();
}

export async function analyzeSqlCode(
  sql: string,
  dialect: string,
  filename?: string | null
): Promise<AnalyzeResponse> {
  const res = await fetch(`${API_BASE}/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql, dialect, filename: filename ?? null }),
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.detail || `Error en análisis estático (${res.status})`);
  }
  return res.json();
}

export async function decodeSqlFileText(file: File): Promise<string> {
  // Decode SQL client-side supporting UTF-8, UTF-8 BOM, and UTF-16 LE/BE (common in SSMS exports)
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(buffer);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(buffer);
  }
  return new TextDecoder('utf-8').decode(buffer).replace(/^\uFEFF/, '');
}

export async function analyzeSqlFile(
  file: File,
  dialect: string
): Promise<{ analysis: AnalyzeResponse; decodedSql: string }> {
  const decodedSql = await decodeSqlFileText(file);

  const formData = new FormData();
  formData.append('file', file);
  formData.append('dialect', dialect);

  const res = await fetch(`${API_BASE}/analyze/upload`, {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.detail || `Error al procesar archivo SQL (${res.status})`);
  }
  const analysis: AnalyzeResponse = await res.json();
  return { analysis, decodedSql };
}
