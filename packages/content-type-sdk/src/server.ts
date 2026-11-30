import type { CurrentUser, ExportDocumentBlock } from "@cognelo/contracts";
import type { ContentEmbeddingSourceKind } from "./index";
import type { ContentVectorIndexResult, ContentVectorSearchResult } from "./vector";
export {
  buildContentVectorIndex,
  cosineSimilarity,
  createDeterministicContentEmbeddingProvider,
  searchContentVectorIndex
} from "./vector";
export type {
  ContentEmbeddingVector,
  ContentVectorEmbeddingProvider,
  ContentVectorIndex,
  ContentVectorIndexedDocument,
  ContentVectorIndexResult,
  ContentVectorSearchMatch,
  ContentVectorSearchResult
} from "./vector";

export type ServerContentResourceRecord = {
  id: string;
  courseId: string;
  groupId?: string | null;
  contentTypeKey: string;
  pluginKey: string;
  title: string;
  metadata?: Record<string, unknown>;
};

export type ContentTypeRouteContext = {
  user: CurrentUser;
  courseId: string;
  groupId?: string;
  contentTypeKey: string;
  resourceId?: string;
  path: string[];
  resource?: ServerContentResourceRecord;
};

export type ContentTypeRouteHandler = (input: {
  request: Request;
  context: ContentTypeRouteContext;
  readJson: () => Promise<unknown>;
}) => Promise<unknown>;

export type ContentTypeRouteDefinition = {
  path: string;
  contentTypeKeys?: readonly string[];
  methods: Partial<Record<"GET" | "POST" | "PATCH" | "PUT" | "DELETE", ContentTypeRouteHandler>>;
};

export type ContentTypeCreateResult = {
  title: string;
  metadata?: Record<string, unknown>;
  pluginResourceId?: string | null;
  afterPersist?: ContentTypePersistHandler;
};

/** Runs within the host transaction after the public resource row is persisted.
 * Plugins own their private SQL; private payloads must never enter public metadata. */
export type ContentTypePersistHandler = (input: {
  resource: ServerContentResourceRecord;
  transaction: {
    query: <T = unknown>(query: TemplateStringsArray, ...values: unknown[]) => Promise<T>;
    execute: (query: TemplateStringsArray, ...values: unknown[]) => Promise<number>;
  };
}) => Promise<void>;

export type ContentTypeCreateHandler = (input: {
  user: CurrentUser;
  courseId: string;
  groupId?: string | null;
  contentTypeKey: string;
  payload: unknown;
}) => Promise<ContentTypeCreateResult>;

export type ContentTypeUpdateResult = {
  title?: string;
  metadata?: Record<string, unknown>;
  afterPersist?: ContentTypePersistHandler;
};

export type ContentTypeUpdateHandler = (input: {
  user: CurrentUser;
  resource: ServerContentResourceRecord;
  payload: unknown;
}) => Promise<ContentTypeUpdateResult>;

export type ContentTypeDeleteHandler = (input: {
  user: CurrentUser;
  resource: ServerContentResourceRecord;
}) => Promise<void>;

export type ContentTypeDuplicateHandler = (input: {
  user: CurrentUser;
  resource: ServerContentResourceRecord;
  title: string;
}) => Promise<ContentTypeCreateResult>;

export type ContentTypeOpenAction = {
  kind: "download" | "external_url" | "plugin_route" | "viewer" | "none";
  href?: string;
  target?: "_blank" | "_self";
  routePath?: string[];
  metadata?: Record<string, unknown>;
};

export type ContentTypeOpenActionHandler = (input: {
  user: CurrentUser;
  resource: ServerContentResourceRecord;
}) => Promise<ContentTypeOpenAction>;

export type ContentEmbeddingSource =
  | { kind: "text"; text: string; sourceId: string }
  | { kind: "file"; fileRef: string; mimeType?: string; sourceId: string }
  | { kind: "external_url"; url: string; sourceId: string }
  | { kind: "none"; sourceId: string };

export type ContentEmbeddingDiagnostic = {
  code: string;
  message: string;
  severity: "info" | "warning" | "error";
  metadata?: Record<string, unknown>;
};

export type ContentEmbeddingDocument = {
  id: string;
  sourceId: string;
  title: string;
  text: string;
  kind: "markdown" | "plain_text" | "code" | "external_reference";
  languageKey?: string | null;
  path?: string | null;
  metadata?: Record<string, unknown>;
};

export type ContentEmbeddingDocumentsResult = {
  sourceId: string;
  documents: ContentEmbeddingDocument[];
  diagnostics: ContentEmbeddingDiagnostic[];
  metadata?: Record<string, unknown>;
};

export type ContentTypeEmbeddingSourceHandler = (input: {
  resource: ServerContentResourceRecord;
  preferredKind?: ContentEmbeddingSourceKind;
}) => Promise<ContentEmbeddingSource>;

export type ContentTypeEmbeddingDocumentsHandler = (input: {
  resource: ServerContentResourceRecord;
  preferredKind?: ContentEmbeddingSourceKind;
}) => Promise<ContentEmbeddingDocumentsResult>;

export type ContentTypeEmbeddingIndexHandler = (input: {
  user: CurrentUser;
  resource: ServerContentResourceRecord;
  preferredKind?: ContentEmbeddingSourceKind;
}) => Promise<ContentVectorIndexResult>;

export type ContentTypeEmbeddingSearchHandler = (input: {
  user: CurrentUser;
  resource: ServerContentResourceRecord;
  queryText?: string;
  queryVector?: number[];
  limit?: number;
  minScore?: number;
  preferredKind?: ContentEmbeddingSourceKind;
}) => Promise<ContentVectorSearchResult>;

export type PreparedContentIndex = {
  embeddingModel?: string;
  vectorDimensions?: number;
  id: string; sourceId: string; modelKey: string; sourceRevision: string; contentFingerprint: string;
  indexedAt: string; checkedAt: string; documentCount: number; connectionId: string;
};
export type ContentIndexPolicy = { revision: string; maxAgeHours?: number | null };
/** A material plugin owns extraction/index generation; core supplies private storage and embedding facilities. */
export type ContentIndexingService = {
  policy: (resource: ServerContentResourceRecord) => ContentIndexPolicy;
  prepare: (input: {
    user: CurrentUser; resource: ServerContentResourceRecord; signal?: AbortSignal;
    store: (documents: ContentEmbeddingDocumentsResult) => Promise<PreparedContentIndex>;
  }) => Promise<PreparedContentIndex>;
};

/** Portable, learner-facing content that can be embedded in an immutable Test revision. */
export type TestMaterialContext = { courseId?: string; activityBankId?: string; activityId: string };
export type TestMaterialAdapter = {
  normalize(metadata: Record<string, unknown>, context: TestMaterialContext, previous?: Record<string, unknown>): Record<string, unknown> | Promise<Record<string, unknown>>;
  studentMetadata(metadata: Record<string, unknown>): Record<string, unknown>;
  upload?(request: Request, context: TestMaterialContext): Promise<Record<string, unknown>>;
  download?(metadata: Record<string, unknown>): Promise<Response>;
};

export type ServerContentTypePlugin = {
  testMaterial?: TestMaterialAdapter;
  /** Called only for a currently visible learner material. Never return private summaries/indexes. */
  studentExport?: (input: { user: CurrentUser; resource: ServerContentResourceRecord; signal?: AbortSignal }) => Promise<{
    blocks: ExportDocumentBlock[];
    files?: Array<{ name: string; bytes: Uint8Array }>;
  }>;
  indexing?: ContentIndexingService;
  key: string;
  routes?: readonly ContentTypeRouteDefinition[];
  handlers?: {
    create?: ContentTypeCreateHandler;
    update?: ContentTypeUpdateHandler;
    delete?: ContentTypeDeleteHandler;
    duplicate?: ContentTypeDuplicateHandler;
    resolveOpenAction?: ContentTypeOpenActionHandler;
    getEmbeddingSource?: ContentTypeEmbeddingSourceHandler;
    getEmbeddingDocuments?: ContentTypeEmbeddingDocumentsHandler;
    indexEmbeddingDocuments?: ContentTypeEmbeddingIndexHandler;
    searchEmbeddingDocuments?: ContentTypeEmbeddingSearchHandler;
  };
};

const serverPluginsByKey = new Map<string, ServerContentTypePlugin>();

function normalizePath(path: string | readonly string[]) {
  const segments: readonly string[] = typeof path === "string" ? path.split("/") : path;
  return segments.map((segment) => segment.trim()).filter(Boolean).join("/");
}

export function createServerContentTypeRegistry(registryPlugins: readonly ServerContentTypePlugin[]) {
  const pluginKeys = new Set<string>();
  for (const plugin of registryPlugins) {
    if (pluginKeys.has(plugin.key)) {
      throw new Error(`Server content type plugin already registered: ${plugin.key}`);
    }
    pluginKeys.add(plugin.key);
  }

  return {
    getServerContentTypePlugin(key: string) {
      return registryPlugins.find((plugin) => plugin.key === key);
    },
    listServerContentTypePlugins() {
      return [...registryPlugins];
    },
    listContentTypePluginRoutes() {
      return registryPlugins.flatMap((plugin) =>
        (plugin.routes ?? []).map((route) => ({
          pluginKey: plugin.key,
          path: normalizePath(route.path),
          contentTypeKeys: route.contentTypeKeys ?? []
        }))
      );
    },
    resolveContentTypePluginRoute(pluginKey: string, contentTypeKey: string, path: readonly string[]) {
      const normalizedPath = normalizePath(path);
      const plugin = registryPlugins.find((candidate) => candidate.key === pluginKey);
      if (!plugin) {
        return null;
      }

      for (const route of plugin.routes ?? []) {
        if (normalizePath(route.path) !== normalizedPath) {
          continue;
        }
        if (!route.contentTypeKeys?.includes(contentTypeKey)) {
          continue;
        }
        return route;
      }

      return null;
    }
  };
}

function currentRegistry() {
  return createServerContentTypeRegistry([...serverPluginsByKey.values()]);
}

export function registerServerContentTypePlugin(plugin: ServerContentTypePlugin) {
  const replacementPlugins = [...serverPluginsByKey.values()].filter((candidate) => candidate.key !== plugin.key);
  createServerContentTypeRegistry([...replacementPlugins, plugin]);
  serverPluginsByKey.set(plugin.key, plugin);
}

export function registerServerContentTypePlugins(plugins: readonly ServerContentTypePlugin[]) {
  for (const plugin of plugins) registerServerContentTypePlugin(plugin);
}

export function getServerContentTypePlugin(key: string) {
  return currentRegistry().getServerContentTypePlugin(key);
}

export function listServerContentTypePlugins() {
  return currentRegistry().listServerContentTypePlugins();
}

export function listContentTypePluginRoutes() {
  return currentRegistry().listContentTypePluginRoutes();
}

export function resolveContentTypePluginRoute(pluginKey: string, contentTypeKey: string, path: readonly string[]) {
  return currentRegistry().resolveContentTypePluginRoute(pluginKey, contentTypeKey, path);
}
