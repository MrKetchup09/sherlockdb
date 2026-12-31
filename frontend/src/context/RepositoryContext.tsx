import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';

export type QueryRole = 'ddl' | 'view' | 'procedure' | 'etl' | 'query';

export interface QuerySnapshot {
  version: number;
  sql: string;
  dialect: string;
  savedAt: string;
}

export interface RepoProject {
  id: string;
  name: string;
  description: string;
  defaultDialect: string;
  folders?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SavedQuery {
  id: string;
  projectId: string | null;
  folderPath?: string;
  title: string;
  dialect: string;
  role: QueryRole;
  sql: string;
  tags: string[];
  nodeCount: number;
  edgeCount: number;
  version: number;
  snapshots: QuerySnapshot[];
  createdAt: string;
  updatedAt: string;
}

export interface SaveQueryInput {
  existingId?: string | null;
  projectId: string | null;
  folderPath?: string;
  title: string;
  dialect: string;
  role?: QueryRole;
  sql: string;
  tags?: string[];
  nodeCount?: number;
  edgeCount?: number;
}

export interface RepositoryBundle {
  schemaVersion: 1;
  exportedAt: string;
  projects: RepoProject[];
  queries: SavedQuery[];
}

interface RepositoryContextValue {
  projects: RepoProject[];
  queries: SavedQuery[];
  createProject: (input: {
    name: string;
    description?: string;
    defaultDialect?: string;
  }) => { ok: boolean; project?: RepoProject; reason?: 'auth' | 'limit' | 'duplicate' };
  updateProject: (
    projectId: string,
    patch: { name?: string; description?: string; defaultDialect?: string }
  ) => void;
  deleteProject: (projectId: string, deleteQueries?: boolean) => void;
  createFolder: (
    projectId: string,
    folderPath: string
  ) => { ok: boolean; normalizedPath?: string; reason?: 'auth' | 'invalid' | 'duplicate' };
  renameFolder: (
    projectId: string,
    oldPath: string,
    newPath: string
  ) => { ok: boolean; normalizedPath?: string; reason?: 'auth' | 'invalid' | 'duplicate' };
  deleteFolder: (projectId: string, folderPath: string) => void;
  moveQueryToFolder: (
    queryId: string,
    projectId: string | null,
    folderPath: string
  ) => void;
  getProjectFolders: (projectId: string) => string[];
  saveQuery: (input: SaveQueryInput) => {
    ok: boolean;
    query?: SavedQuery;
    reason?: 'auth' | 'limit';
  };
  duplicateQuery: (queryId: string) => {
    ok: boolean;
    query?: SavedQuery;
    reason?: 'auth' | 'limit';
  };
  restoreSnapshot: (queryId: string, version: number) => SavedQuery | null;
  deleteQuery: (queryId: string) => void;
  loadSampleProject: () => {
    ok: boolean;
    project?: RepoProject;
    reason?: 'auth' | 'limit';
  };
  buildProjectUnifiedSql: (projectId: string) => {
    combinedSql: string;
    dialect: string;
    title: string;
    scriptCount: number;
  } | null;
  exportBundleJson: (projectId?: string | null) => string;
  importBundleJson: (rawJson: string) => {
    ok: boolean;
    importedCount: number;
    error?: string;
  };
}

const PROJECTS_KEY_PREFIX = 'sherlock-db-repo-projects-v1';
const QUERIES_KEY_PREFIX = 'sherlock-db-repo-queries-v1';
const SEEDED_KEY_PREFIX = 'sherlock-db-repo-seeded-v1';

const ROLE_ORDER: Record<QueryRole, number> = {
  ddl: 0,
  view: 1,
  etl: 2,
  procedure: 3,
  query: 4,
};

export function normalizeFolderPath(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .replace(/\\/g, '/')
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
    .join('/');
}

export function expandFolderAncestors(folderPath: string): string[] {
  const norm = normalizeFolderPath(folderPath);
  if (!norm) return [];
  const parts = norm.split('/');
  const result: string[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    result.push(parts.slice(0, i + 1).join('/'));
  }
  return result;
}

export function mergeFolderPaths(existing: string[] | undefined, additions: string[]): string[] {
  const set = new Set<string>();
  for (const f of existing || []) {
    for (const anc of expandFolderAncestors(f)) set.add(anc);
  }
  for (const f of additions) {
    for (const anc of expandFolderAncestors(f)) set.add(anc);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export function inferQueryRole(sql: string): QueryRole {
  const head = sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--.*$/gm, ' ')
    .trim()
    .slice(0, 600)
    .toUpperCase();

  if (/\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:MATERIALIZED\s+)?VIEW\b/.test(head)) {
    return 'view';
  }
  if (/\bCREATE\s+(?:OR\s+ALTER\s+|OR\s+REPLACE\s+)?(?:PROCEDURE|PROC|FUNCTION)\b/.test(head)) {
    return 'procedure';
  }
  if (/\bCREATE\s+(?:GLOBAL\s+TEMPORARY\s+|TEMP\s+|TEMPORARY\s+)?TABLE\b/.test(head) && !/\bAS\s*\(?\s*(?:WITH|SELECT)\b/.test(head)) {
    return 'ddl';
  }
  if (/\b(?:INSERT\s+INTO|MERGE\s+INTO|CREATE\s+.*\bAS\s*\(?\s*(?:WITH|SELECT))\b/.test(head)) {
    return 'etl';
  }
  return 'query';
}

function buildSampleProjectEntities(): { project: RepoProject; queries: SavedQuery[] } {
  const now = new Date().toISOString();
  const projectId = `prj_sample_dwh_${Date.now().toString(36)}`;
  const project: RepoProject = {
    id: projectId,
    name: 'Revenue Data Warehouse',
    description: '3-script PostgreSQL pipeline: Base DDL tables + Customer View (SELECT *) + Mart ETL.',
    defaultDialect: 'postgres',
    folders: ['01_ddl', '02_views', '03_routines'],
    createdAt: now,
    updatedAt: now,
  };

  const ddlSql = `CREATE TABLE core.customers (
    customer_id INT PRIMARY KEY,
    customer_email VARCHAR(140),
    country_code CHAR(2),
    segment_tier VARCHAR(32)
);

CREATE TABLE core.orders (
    order_id BIGINT PRIMARY KEY,
    customer_id INT,
    order_status VARCHAR(24),
    net_amount NUMERIC(14, 2),
    tax_rate NUMERIC(5, 4),
    ordered_at TIMESTAMPTZ
);`;

  const viewSql = `CREATE OR REPLACE VIEW core.vw_active_customer_orders AS
SELECT
    c.*,
    o.order_id,
    o.ordered_at,
    net_amount * (1 + tax_rate) AS gross_amount
FROM core.customers AS c
INNER JOIN core.orders AS o
    ON o.customer_id = c.customer_id
WHERE o.order_status = 'COMPLETED';`;

  const etlSql = `CREATE OR REPLACE FUNCTION mart.fn_refresh_segment_revenue(p_min_orders INT)
RETURNS VOID
AS $$
BEGIN
    WITH segment_rollup AS (
        SELECT
            v.country_code,
            v.segment_tier,
            COUNT(v.order_id) AS completed_orders,
            SUM(v.gross_amount) AS total_revenue
        FROM core.vw_active_customer_orders AS v
        GROUP BY v.country_code, v.segment_tier
        HAVING COUNT(v.order_id) >= p_min_orders
    )
    INSERT INTO mart.fact_segment_revenue (
        country_code,
        segment_tier,
        completed_orders,
        total_revenue
    )
    SELECT
        sr.country_code,
        sr.segment_tier,
        sr.completed_orders,
        sr.total_revenue
    FROM segment_rollup AS sr;
END;
$$ LANGUAGE plpgsql;`;

  const queries: SavedQuery[] = [
    {
      id: `qry_sample_1_${Date.now().toString(36)}`,
      projectId,
      folderPath: '01_ddl',
      title: '01_core_schema_ddl.sql',
      dialect: 'postgres',
      role: 'ddl',
      sql: ddlSql,
      tags: ['ddl', 'core'],
      nodeCount: 2,
      edgeCount: 0,
      version: 1,
      snapshots: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: `qry_sample_2_${Date.now().toString(36)}`,
      projectId,
      folderPath: '02_views',
      title: '02_vw_active_customer_orders.sql',
      dialect: 'postgres',
      role: 'view',
      sql: viewSql,
      tags: ['view', 'staging'],
      nodeCount: 3,
      edgeCount: 3,
      version: 1,
      snapshots: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: `qry_sample_3_${Date.now().toString(36)}`,
      projectId,
      folderPath: '03_routines',
      title: '03_fn_refresh_segment_revenue.sql',
      dialect: 'postgres',
      role: 'procedure',
      sql: etlSql,
      tags: ['mart', 'etl'],
      nodeCount: 4,
      edgeCount: 4,
      version: 1,
      snapshots: [],
      createdAt: now,
      updatedAt: now,
    },
  ];

  return { project, queries };
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, val: T) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore storage quota errors
  }
}

const RepositoryContext = createContext<RepositoryContextValue>({
  projects: [],
  queries: [],
  createProject: () => ({ ok: false, reason: 'auth' }),
  updateProject: () => {},
  deleteProject: () => {},
  createFolder: () => ({ ok: false, reason: 'auth' }),
  renameFolder: () => ({ ok: false, reason: 'auth' }),
  deleteFolder: () => {},
  moveQueryToFolder: () => {},
  getProjectFolders: () => [],
  saveQuery: () => ({ ok: false, reason: 'auth' }),
  duplicateQuery: () => ({ ok: false, reason: 'auth' }),
  restoreSnapshot: () => null,
  deleteQuery: () => {},
  loadSampleProject: () => ({ ok: false, reason: 'auth' }),
  buildProjectUnifiedSql: () => null,
  exportBundleJson: () => '{}',
  importBundleJson: () => ({ ok: false, importedCount: 0 }),
});

export const RepositoryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, entitlements, history } = useAuth();
  const [projects, setProjects] = useState<RepoProject[]>([]);
  const [queries, setQueries] = useState<SavedQuery[]>([]);

  // Load user's repository on login / switch (and seed demo accounts or migrate legacy history once)
  useEffect(() => {
    if (!user) {
      setProjects([]);
      setQueries([]);
      return;
    }

    const pKey = `${PROJECTS_KEY_PREFIX}:${user.id}`;
    const qKey = `${QUERIES_KEY_PREFIX}:${user.id}`;
    const sKey = `${SEEDED_KEY_PREFIX}:${user.id}`;

    let loadedProjects = readJson<RepoProject[]>(pKey, []);
    let loadedQueries = readJson<SavedQuery[]>(qKey, []);
    const alreadySeeded = localStorage.getItem(sKey) === '1';

    if (!alreadySeeded && loadedProjects.length === 0 && loadedQueries.length === 0) {
      if (user.isDemo && (user.plan === 'pro' || user.plan === 'enterprise')) {
        const sample = buildSampleProjectEntities();
        loadedProjects = [sample.project];
        loadedQueries = sample.queries;
        writeJson(pKey, loadedProjects);
        writeJson(qKey, loadedQueries);
      } else if (history.length > 0) {
        const now = new Date().toISOString();
        loadedQueries = history.map((h, idx) => ({
          id: `qry_mig_${idx}_${Date.now().toString(36)}`,
          projectId: null,
          title: h.title,
          dialect: h.dialect,
          role: inferQueryRole(h.sql),
          sql: h.sql,
          tags: [],
          nodeCount: h.nodeCount,
          edgeCount: 0,
          version: 1,
          snapshots: [],
          createdAt: h.savedAt || now,
          updatedAt: h.savedAt || now,
        }));
        writeJson(qKey, loadedQueries);
      }
      try {
        localStorage.setItem(sKey, '1');
      } catch {
        // ignore
      }
    }

    setProjects(loadedProjects);
    setQueries(loadedQueries);
  }, [user, history]);

  const persistProjects = useCallback(
    (next: RepoProject[]) => {
      setProjects(next);
      if (user) writeJson(`${PROJECTS_KEY_PREFIX}:${user.id}`, next);
    },
    [user]
  );

  const persistQueries = useCallback(
    (next: SavedQuery[]) => {
      setQueries(next);
      if (user) writeJson(`${QUERIES_KEY_PREFIX}:${user.id}`, next);
    },
    [user]
  );

  const createProject = useCallback(
    (input: { name: string; description?: string; defaultDialect?: string }) => {
      if (!user) return { ok: false as const, reason: 'auth' as const };
      if (entitlements.maxProjects !== null && projects.length >= entitlements.maxProjects) {
        return { ok: false as const, reason: 'limit' as const };
      }
      const cleanName = input.name.trim();
      if (projects.some((p) => p.name.toLowerCase() === cleanName.toLowerCase())) {
        return { ok: false as const, reason: 'duplicate' as const };
      }
      const now = new Date().toISOString();
      const created: RepoProject = {
        id: `prj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        description: (input.description || '').trim(),
        defaultDialect: input.defaultDialect || 'postgres',
        folders: [],
        createdAt: now,
        updatedAt: now,
      };
      persistProjects([created, ...projects]);
      return { ok: true as const, project: created };
    },
    [user, entitlements.maxProjects, projects, persistProjects]
  );

  const updateProject = useCallback(
    (projectId: string, patch: { name?: string; description?: string; defaultDialect?: string }) => {
      if (!user) return;
      const now = new Date().toISOString();
      persistProjects(
        projects.map((p) =>
          p.id === projectId
            ? {
                ...p,
                name: patch.name !== undefined ? patch.name.trim() || p.name : p.name,
                description: patch.description !== undefined ? patch.description.trim() : p.description,
                defaultDialect: patch.defaultDialect ?? p.defaultDialect,
                updatedAt: now,
              }
            : p
        )
      );
    },
    [user, projects, persistProjects]
  );

  const deleteProject = useCallback(
    (projectId: string, deleteQueries = false) => {
      if (!user) return;
      persistProjects(projects.filter((p) => p.id !== projectId));
      if (deleteQueries) {
        persistQueries(queries.filter((q) => q.projectId !== projectId));
      } else {
        persistQueries(
          queries.map((q) =>
            q.projectId === projectId ? { ...q, projectId: null, folderPath: '' } : q
          )
        );
      }
    },
    [user, projects, queries, persistProjects, persistQueries]
  );

  const getProjectFolders = useCallback(
    (projectId: string): string[] => {
      const proj = projects.find((p) => p.id === projectId);
      const queryPaths = queries
        .filter((q) => q.projectId === projectId && q.folderPath)
        .map((q) => q.folderPath || '');
      return mergeFolderPaths(proj?.folders, queryPaths);
    },
    [projects, queries]
  );

  const createFolder = useCallback(
    (projectId: string, folderPath: string) => {
      if (!user) return { ok: false as const, reason: 'auth' as const };
      const normalizedPath = normalizeFolderPath(folderPath);
      if (!normalizedPath) return { ok: false as const, reason: 'invalid' as const };
      const proj = projects.find((p) => p.id === projectId);
      if (!proj) return { ok: false as const, reason: 'invalid' as const };

      const existingFolders = getProjectFolders(projectId);
      if (existingFolders.some((f) => f.toLowerCase() === normalizedPath.toLowerCase())) {
        return { ok: false as const, reason: 'duplicate' as const };
      }

      const now = new Date().toISOString();
      persistProjects(
        projects.map((p) =>
          p.id === projectId
            ? {
                ...p,
                folders: mergeFolderPaths(p.folders, [normalizedPath]),
                updatedAt: now,
              }
            : p
        )
      );
      return { ok: true as const, normalizedPath };
    },
    [user, projects, getProjectFolders, persistProjects]
  );

  const renameFolder = useCallback(
    (projectId: string, oldPath: string, newPath: string) => {
      if (!user) return { ok: false as const, reason: 'auth' as const };
      const normOld = normalizeFolderPath(oldPath);
      const normNew = normalizeFolderPath(newPath);
      if (!normOld || !normNew) return { ok: false as const, reason: 'invalid' as const };
      if (normOld === normNew) return { ok: true as const, normalizedPath: normNew };
      if (normNew.startsWith(`${normOld}/`)) {
        return { ok: false as const, reason: 'invalid' as const };
      }

      const existingFolders = getProjectFolders(projectId);
      if (
        existingFolders.some(
          (f) => f.toLowerCase() === normNew.toLowerCase() && f.toLowerCase() !== normOld.toLowerCase()
        )
      ) {
        return { ok: false as const, reason: 'duplicate' as const };
      }

      const replacePrefix = (p: string): string => {
        const norm = normalizeFolderPath(p);
        if (norm === normOld) return normNew;
        if (norm.startsWith(`${normOld}/`)) return `${normNew}${norm.slice(normOld.length)}`;
        return norm;
      };

      const now = new Date().toISOString();
      persistProjects(
        projects.map((p) => {
          if (p.id !== projectId) return p;
          const remapped = (p.folders || []).map(replacePrefix);
          return {
            ...p,
            folders: mergeFolderPaths(remapped, [normNew]),
            updatedAt: now,
          };
        })
      );

      persistQueries(
        queries.map((q) => {
          if (q.projectId !== projectId || !q.folderPath) return q;
          const updatedPath = replacePrefix(q.folderPath);
          if (updatedPath === normalizeFolderPath(q.folderPath)) return q;
          return { ...q, folderPath: updatedPath, updatedAt: now };
        })
      );

      return { ok: true as const, normalizedPath: normNew };
    },
    [user, projects, queries, getProjectFolders, persistProjects, persistQueries]
  );

  const deleteFolder = useCallback(
    (projectId: string, folderPath: string) => {
      if (!user) return;
      const norm = normalizeFolderPath(folderPath);
      if (!norm) return;
      const parentPath = norm.includes('/') ? norm.slice(0, norm.lastIndexOf('/')) : '';
      const now = new Date().toISOString();

      persistProjects(
        projects.map((p) => {
          if (p.id !== projectId) return p;
          const remaining = (p.folders || []).filter(
            (f) => f !== norm && !f.startsWith(`${norm}/`)
          );
          return { ...p, folders: remaining, updatedAt: now };
        })
      );

      persistQueries(
        queries.map((q) => {
          if (q.projectId !== projectId) return q;
          const qPath = normalizeFolderPath(q.folderPath);
          if (qPath === norm || qPath.startsWith(`${norm}/`)) {
            return { ...q, folderPath: parentPath, updatedAt: now };
          }
          return q;
        })
      );
    },
    [user, projects, queries, persistProjects, persistQueries]
  );

  const moveQueryToFolder = useCallback(
    (queryId: string, projectId: string | null, folderPath: string) => {
      if (!user) return;
      const normFolder = projectId ? normalizeFolderPath(folderPath) : '';
      const now = new Date().toISOString();

      persistQueries(
        queries.map((q) =>
          q.id === queryId
            ? { ...q, projectId, folderPath: normFolder, updatedAt: now }
            : q
        )
      );

      if (projectId && normFolder) {
        persistProjects(
          projects.map((p) =>
            p.id === projectId
              ? {
                  ...p,
                  folders: mergeFolderPaths(p.folders, [normFolder]),
                  updatedAt: now,
                }
              : p
          )
        );
      }
    },
    [user, projects, queries, persistProjects, persistQueries]
  );

  const saveQuery = useCallback(
    (input: SaveQueryInput) => {
      if (!user || entitlements.maxSavedQueries === 0) {
        return { ok: false as const, reason: 'auth' as const };
      }

      const now = new Date().toISOString();
      const cleanTitle = input.title.trim() || `${input.dialect.toUpperCase()} query.sql`;
      const resolvedRole = input.role || inferQueryRole(input.sql);
      const cleanTags = (input.tags || []).map((t) => t.trim()).filter(Boolean);

      const existing = input.existingId
        ? queries.find((q) => q.id === input.existingId)
        : undefined;

      const resolvedFolderPath = input.projectId
        ? normalizeFolderPath(
            input.folderPath !== undefined ? input.folderPath : existing?.folderPath || ''
          )
        : '';

      const ensureFolderOnProject = () => {
        if (input.projectId && resolvedFolderPath) {
          persistProjects(
            projects.map((p) =>
              p.id === input.projectId
                ? {
                    ...p,
                    folders: mergeFolderPaths(p.folders, [resolvedFolderPath]),
                    updatedAt: now,
                  }
                : p
            )
          );
        }
      };

      if (existing) {
        const sqlChanged = existing.sql.trim() !== input.sql.trim();
        const nextVersion = sqlChanged ? existing.version + 1 : existing.version;
        const nextSnapshots =
          sqlChanged && entitlements.canVersionQueries
            ? [
                {
                  version: existing.version,
                  sql: existing.sql,
                  dialect: existing.dialect,
                  savedAt: existing.updatedAt,
                },
                ...existing.snapshots,
              ].slice(0, 8)
            : existing.snapshots;

        const updated: SavedQuery = {
          ...existing,
          projectId: input.projectId,
          folderPath: resolvedFolderPath,
          title: cleanTitle,
          dialect: input.dialect,
          role: resolvedRole,
          sql: input.sql,
          tags: cleanTags,
          nodeCount: input.nodeCount ?? existing.nodeCount,
          edgeCount: input.edgeCount ?? existing.edgeCount,
          version: nextVersion,
          snapshots: nextSnapshots,
          updatedAt: now,
        };

        ensureFolderOnProject();
        persistQueries([updated, ...queries.filter((q) => q.id !== existing.id)]);
        return { ok: true as const, query: updated };
      }

      if (
        entitlements.maxSavedQueries !== null &&
        queries.length >= entitlements.maxSavedQueries
      ) {
        return { ok: false as const, reason: 'limit' as const };
      }

      const created: SavedQuery = {
        id: `qry_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        projectId: input.projectId,
        folderPath: resolvedFolderPath,
        title: cleanTitle,
        dialect: input.dialect,
        role: resolvedRole,
        sql: input.sql,
        tags: cleanTags,
        nodeCount: input.nodeCount ?? 0,
        edgeCount: input.edgeCount ?? 0,
        version: 1,
        snapshots: [],
        createdAt: now,
        updatedAt: now,
      };
      ensureFolderOnProject();
      persistQueries([created, ...queries]);
      return { ok: true as const, query: created };
    },
    [
      user,
      entitlements.maxSavedQueries,
      entitlements.canVersionQueries,
      projects,
      queries,
      persistProjects,
      persistQueries,
    ]
  );

  const duplicateQuery = useCallback(
    (queryId: string) => {
      if (!user) return { ok: false as const, reason: 'auth' as const };
      if (
        entitlements.maxSavedQueries !== null &&
        queries.length >= entitlements.maxSavedQueries
      ) {
        return { ok: false as const, reason: 'limit' as const };
      }
      const orig = queries.find((q) => q.id === queryId);
      if (!orig) return { ok: false as const, reason: 'auth' as const };
      const now = new Date().toISOString();
      const copy: SavedQuery = {
        ...orig,
        id: `qry_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        title: `${orig.title.replace(/\.sql$/i, '')}_copy.sql`,
        version: 1,
        snapshots: [],
        createdAt: now,
        updatedAt: now,
      };
      persistQueries([copy, ...queries]);
      return { ok: true as const, query: copy };
    },
    [user, entitlements.maxSavedQueries, queries, persistQueries]
  );

  const restoreSnapshot = useCallback(
    (queryId: string, version: number): SavedQuery | null => {
      if (!user) return null;
      const target = queries.find((q) => q.id === queryId);
      const snap = target?.snapshots.find((s) => s.version === version);
      if (!target || !snap) return null;

      const now = new Date().toISOString();
      const updated: SavedQuery = {
        ...target,
        sql: snap.sql,
        dialect: snap.dialect,
        version: target.version + 1,
        snapshots: [
          {
            version: target.version,
            sql: target.sql,
            dialect: target.dialect,
            savedAt: target.updatedAt,
          },
          ...target.snapshots,
        ].slice(0, 8),
        updatedAt: now,
      };
      persistQueries([updated, ...queries.filter((q) => q.id !== target.id)]);
      return updated;
    },
    [user, queries, persistQueries]
  );

  const deleteQuery = useCallback(
    (queryId: string) => {
      if (!user) return;
      persistQueries(queries.filter((q) => q.id !== queryId));
    },
    [user, queries, persistQueries]
  );

  const loadSampleProject = useCallback(() => {
    if (!user) return { ok: false as const, reason: 'auth' as const };
    const sample = buildSampleProjectEntities();
    if (entitlements.maxProjects !== null && projects.length + 1 > entitlements.maxProjects) {
      return { ok: false as const, reason: 'limit' as const };
    }
    if (
      entitlements.maxSavedQueries !== null &&
      queries.length + sample.queries.length > entitlements.maxSavedQueries
    ) {
      return { ok: false as const, reason: 'limit' as const };
    }
    persistProjects([sample.project, ...projects]);
    persistQueries([...sample.queries, ...queries]);
    return { ok: true as const, project: sample.project };
  }, [user, entitlements.maxProjects, entitlements.maxSavedQueries, projects, queries, persistProjects, persistQueries]);

  const buildProjectUnifiedSql = useCallback(
    (projectId: string) => {
      const project = projects.find((p) => p.id === projectId);
      const projectQueries = queries
        .filter((q) => q.projectId === projectId && q.sql.trim().length > 0)
        .sort((a, b) => {
          const roleDiff = ROLE_ORDER[a.role] - ROLE_ORDER[b.role];
          if (roleDiff !== 0) return roleDiff;
          return a.title.localeCompare(b.title);
        });

      if (projectQueries.length === 0) return null;

      // Determine dominant dialect (project default or first script's dialect)
      const dialect = project?.defaultDialect || projectQueries[0].dialect;
      const total = projectQueries.length;

      const chunks = projectQueries.map((q, idx) => {
        let body = q.sql.trim();
        if (!/[;/]$|\bGO\s*$/i.test(body)) {
          body = `${body};`;
        }
        const displayPath = q.folderPath ? `${q.folderPath}/${q.title}` : q.title;
        return `-- =====================================================================\n-- [SCRIPT ${idx + 1}/${total} · ${q.role.toUpperCase()}] ${displayPath} (v${q.version})\n-- =====================================================================\n${body}`;
      });

      return {
        combinedSql: chunks.join('\n\n'),
        dialect,
        title: `${project?.name || 'Project'} (${total} scripts)`,
        scriptCount: total,
      };
    },
    [projects, queries]
  );

  const exportBundleJson = useCallback(
    (projectId?: string | null) => {
      const filteredProjects = projectId
        ? projects.filter((p) => p.id === projectId)
        : projects;
      const filteredQueries = projectId
        ? queries.filter((q) => q.projectId === projectId)
        : queries;
      const bundle: RepositoryBundle = {
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        projects: filteredProjects,
        queries: filteredQueries,
      };
      return JSON.stringify(bundle, null, 2);
    },
    [projects, queries]
  );

  const importBundleJson = useCallback(
    (rawJson: string) => {
      if (!user) return { ok: false, importedCount: 0, error: 'Sign in required' };
      try {
        const parsed = JSON.parse(rawJson) as Partial<RepositoryBundle>;
        const inProjects = Array.isArray(parsed.projects) ? parsed.projects : [];
        const inQueries = Array.isArray(parsed.queries) ? parsed.queries : [];
        if (inProjects.length === 0 && inQueries.length === 0) {
          return { ok: false, importedCount: 0, error: 'Bundle contains no projects or queries.' };
        }

        const projectIdMap = new Map<string, string>();
        const mergedProjects = [...projects];

        for (const p of inProjects) {
          if (!p?.name) continue;
          const existing = mergedProjects.find(
            (ep) => ep.name.toLowerCase() === p.name.trim().toLowerCase()
          );
          if (existing) {
            projectIdMap.set(p.id, existing.id);
          } else {
            const newId = `prj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
            projectIdMap.set(p.id, newId);
            mergedProjects.unshift({
              id: newId,
              name: p.name.trim(),
              description: p.description || '',
              defaultDialect: p.defaultDialect || 'postgres',
              folders: mergeFolderPaths(p.folders, []),
              createdAt: p.createdAt || new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            });
          }
        }

        const mergedQueries = [...queries];
        let importedCount = 0;
        for (const q of inQueries) {
          if (!q?.sql || !q?.title) continue;
          const mappedProjectId = q.projectId ? projectIdMap.get(q.projectId) ?? null : null;
          const mappedFolder = mappedProjectId ? normalizeFolderPath(q.folderPath) : '';
          if (mappedProjectId && mappedFolder) {
            const pIdx = mergedProjects.findIndex((mp) => mp.id === mappedProjectId);
            if (pIdx >= 0) {
              mergedProjects[pIdx] = {
                ...mergedProjects[pIdx],
                folders: mergeFolderPaths(mergedProjects[pIdx].folders, [mappedFolder]),
              };
            }
          }
          mergedQueries.unshift({
            id: `qry_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            projectId: mappedProjectId,
            folderPath: mappedFolder,
            title: q.title,
            dialect: q.dialect || 'postgres',
            role: q.role || inferQueryRole(q.sql),
            sql: q.sql,
            tags: Array.isArray(q.tags) ? q.tags : [],
            nodeCount: q.nodeCount ?? 0,
            edgeCount: q.edgeCount ?? 0,
            version: q.version ?? 1,
            snapshots: Array.isArray(q.snapshots) ? q.snapshots : [],
            createdAt: q.createdAt || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
          importedCount += 1;
        }

        persistProjects(mergedProjects);
        persistQueries(mergedQueries);
        return { ok: true, importedCount };
      } catch {
        return { ok: false, importedCount: 0, error: 'Invalid JSON repository bundle.' };
      }
    },
    [user, projects, queries, persistProjects, persistQueries]
  );

  return (
    <RepositoryContext.Provider
      value={{
        projects,
        queries,
        createProject,
        updateProject,
        deleteProject,
        createFolder,
        renameFolder,
        deleteFolder,
        moveQueryToFolder,
        getProjectFolders,
        saveQuery,
        duplicateQuery,
        restoreSnapshot,
        deleteQuery,
        loadSampleProject,
        buildProjectUnifiedSql,
        exportBundleJson,
        importBundleJson,
      }}
    >
      {children}
    </RepositoryContext.Provider>
  );
};

export const useRepository = (): RepositoryContextValue => useContext(RepositoryContext);
