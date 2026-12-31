import { normalizeFolderPath, RepoProject, SavedQuery } from '../context/RepositoryContext';

export interface ZipEntryInput {
  path: string;
  content: string;
  modifiedAt?: Date;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

function sanitizeSegment(raw: string, fallback: string): string {
  const clean = raw
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\.+$/g, '')
    .trim();
  if (!clean || clean === '.' || clean === '..') return fallback;
  return clean;
}

function ensureSqlExtension(filename: string): string {
  return /\.[a-z0-9]{1,8}$/i.test(filename) ? filename : `${filename}.sql`;
}

/**
 * Builds a standard PKZIP archive (STORE method, UTF-8 filenames flag 0x0800, valid CRC-32).
 * Opens natively in Windows Explorer, macOS Finder, Linux unzip, and 7-Zip.
 */
export function buildZipBlob(entries: ZipEntryInput[]): Blob {
  const encoder = new TextEncoder();
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.path);
    const dataBytes = encoder.encode(entry.content);
    const checksum = crc32(dataBytes);
    const { dosTime, dosDate } = toDosTimeDate(entry.modifiedAt || new Date());

    // Local file header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lhView = new DataView(localHeader.buffer);
    lhView.setUint32(0, 0x04034b50, true); // Local file header signature
    lhView.setUint16(4, 20, true); // Version needed to extract (2.0)
    lhView.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lhView.setUint16(8, 0, true); // Compression method: 0 (STORE)
    lhView.setUint16(10, dosTime, true);
    lhView.setUint16(12, dosDate, true);
    lhView.setUint32(14, checksum, true);
    lhView.setUint32(18, dataBytes.length, true); // Compressed size
    lhView.setUint32(22, dataBytes.length, true); // Uncompressed size
    lhView.setUint16(26, nameBytes.length, true);
    lhView.setUint16(28, 0, true); // Extra field length
    localHeader.set(nameBytes, 30);

    // Central directory header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const chView = new DataView(centralHeader.buffer);
    chView.setUint32(0, 0x02014b50, true); // Central directory signature
    chView.setUint16(4, 20, true); // Version made by
    chView.setUint16(6, 20, true); // Version needed
    chView.setUint16(8, 0x0800, true); // UTF-8 flag
    chView.setUint16(10, 0, true); // Compression method: 0 (STORE)
    chView.setUint16(12, dosTime, true);
    chView.setUint16(14, dosDate, true);
    chView.setUint32(16, checksum, true);
    chView.setUint32(20, dataBytes.length, true);
    chView.setUint32(24, dataBytes.length, true);
    chView.setUint16(28, nameBytes.length, true);
    chView.setUint16(30, 0, true); // Extra field length
    chView.setUint16(32, 0, true); // File comment length
    chView.setUint16(34, 0, true); // Disk number start
    chView.setUint16(36, 0, true); // Internal file attributes
    chView.setUint32(38, 0, true); // External file attributes
    chView.setUint32(42, offset, true); // Relative offset of local header
    centralHeader.set(nameBytes, 46);

    localChunks.push(localHeader, dataBytes);
    centralChunks.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  let centralSize = 0;
  for (const chunk of centralChunks) centralSize += chunk.length;

  // End of central directory record (22 bytes)
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true); // EOCD signature
  eocdView.setUint16(4, 0, true); // Disk number
  eocdView.setUint16(6, 0, true); // Start disk
  eocdView.setUint16(8, entries.length, true); // Entries on disk
  eocdView.setUint16(10, entries.length, true); // Total entries
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, offset, true);
  eocdView.setUint16(20, 0, true); // Comment length

  return new Blob([...localChunks, ...centralChunks, eocd] as BlobPart[], {
    type: 'application/zip',
  });
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Exports either a single project or the entire SQL repository as a `.zip`
 * preserving Project / Subfolder / Script.sql hierarchy.
 */
export function exportRepositoryAsZip(params: {
  projects: RepoProject[];
  queries: SavedQuery[];
  projectId?: string | null;
  unassignedFolderName?: string;
}): { count: number; filename: string } {
  const { projects, queries, projectId, unassignedFolderName = 'unassigned' } = params;
  const projectMap = new Map(projects.map((p) => [p.id, p]));
  const targetQueries = projectId
    ? queries.filter((q) => q.projectId === projectId)
    : queries;

  const usedPaths = new Set<string>();
  const entries: ZipEntryInput[] = [];

  for (const q of targetQueries) {
    const segments: string[] = [];

    if (!projectId) {
      // Full repository export: group top-level by project name (or unassigned)
      const proj = q.projectId ? projectMap.get(q.projectId) : null;
      segments.push(sanitizeSegment(proj ? proj.name : unassignedFolderName, unassignedFolderName));
    }

    const normFolder = normalizeFolderPath(q.folderPath);
    if (normFolder) {
      for (const seg of normFolder.split('/')) {
        segments.push(sanitizeSegment(seg, 'folder'));
      }
    }

    const baseFile = ensureSqlExtension(sanitizeSegment(q.title, 'script.sql'));
    let candidatePath = [...segments, baseFile].join('/');

    // Deduplicate identical file paths cleanly
    if (usedPaths.has(candidatePath.toLowerCase())) {
      const dotIdx = baseFile.lastIndexOf('.');
      const stem = dotIdx > 0 ? baseFile.slice(0, dotIdx) : baseFile;
      const ext = dotIdx > 0 ? baseFile.slice(dotIdx) : '.sql';
      let suffix = 2;
      while (usedPaths.has([...segments, `${stem}_${suffix}${ext}`].join('/').toLowerCase())) {
        suffix += 1;
      }
      candidatePath = [...segments, `${stem}_${suffix}${ext}`].join('/');
    }

    usedPaths.add(candidatePath.toLowerCase());
    entries.push({
      path: candidatePath,
      content: q.sql,
      modifiedAt: q.updatedAt ? new Date(q.updatedAt) : new Date(),
    });
  }

  const targetProject = projectId ? projectMap.get(projectId) : null;
  const dateStamp = new Date().toISOString().slice(0, 10);
  const zipBase = targetProject
    ? sanitizeSegment(targetProject.name, 'project').toLowerCase().replace(/\s+/g, '-')
    : `sherlock-db-repository-${dateStamp}`;
  const filename = `${zipBase}.zip`;

  if (entries.length > 0) {
    const blob = buildZipBlob(entries);
    triggerDownload(blob, filename);
  }

  return { count: entries.length, filename };
}
