import { testAiAuthoringPrompt } from "./test-ai-authoring-context";
import { createHash } from "node:crypto";
import { encryptCredential, decryptCredential } from "./credentials";
import { fetchAiResponse } from "./ai-http";
import {
  aiAgentModels,
  AiModelSelectionSchema,
  type AiAgentModel,
  type AiModelSelection,
  AiAgentConnectionInputSchema,
  AiAgentConnectionUpdateSchema,
  AiAgentPreferencesInputSchema,
  type AiAgentScope,
  type CurrentUser
} from "@cognelo/contracts";
import { Prisma, prisma } from "@cognelo/db";
import { AppError, forbidden, notFound } from "./errors";
import { assertCanViewCourse, isAdmin } from "./authorization";

export async function listAiAgentConnections(user: CurrentUser) {
  const [connections, userRecord] = await Promise.all([
    prisma.aiAgentConnection.findMany({
      where: {
        OR: [{ ownerId: user.id }, { ownerId: null }]
      },
      orderBy: [{ ownerId: "asc" }, { updatedAt: "desc" }]
    }),
    prisma.user.findUnique({ where: { id: user.id }, select: { metadata: true } })
  ]);

  return {
    connections: connections.map(toPublicAiAgentConnection),
    preferences: getAiPreferences(userRecord?.metadata)
  };
}

export async function createAiAgentConnection(user: CurrentUser, input: unknown) {
  const data = AiAgentConnectionInputSchema.parse(input);
  assertCanManageScope(user, data.scope);
  const connection = await prisma.aiAgentConnection.create({
    data: {
      ownerId: data.scope === "global" ? null : user.id,
      provider: data.provider,
      displayName: data.displayName,
      model: data.model,
      ...(data.models ? { models: validatedModelCatalog(data.provider, data.model, data.models) as Prisma.InputJsonValue } : {}),
      baseUrl: normalizeNullable(data.baseUrl),
      apiKey: encryptCredential(normalizeNullable(data.apiKey)),
      isEnabled: data.isEnabled
    }
  });

  return toPublicAiAgentConnection(connection);
}

export async function updateAiAgentConnection(user: CurrentUser, connectionId: string, input: unknown) {
  const existing = await getManageableConnection(user, connectionId);
  const data = AiAgentConnectionUpdateSchema.parse(input);
  const nextScope = data.scope ?? scopeForOwner(existing.ownerId);
  assertCanManageScope(user, nextScope);

  const updateData = {
    ...(data.provider ? { provider: data.provider } : {}),
    ...(data.displayName !== undefined ? { displayName: data.displayName } : {}),
    ...(data.model !== undefined ? { model: data.model } : {}),
    ...(data.models !== undefined ? { models: validatedModelCatalog(data.provider ?? existing.provider, data.model ?? existing.model, data.models) as Prisma.InputJsonValue }
      : (data.model !== undefined || data.provider !== undefined) && Array.isArray(existing.models) && existing.models.length ? { models: validatedModelCatalog(data.provider ?? existing.provider, data.model ?? existing.model, aiAgentModels(existing)) as Prisma.InputJsonValue } : {}),
    ...(data.baseUrl !== undefined ? { baseUrl: normalizeNullable(data.baseUrl) } : {}),
    ...(data.apiKey !== undefined ? { apiKey: encryptCredential(normalizeNullable(data.apiKey)) } : {}),
    ...(data.scope !== undefined ? { ownerId: data.scope === "global" ? null : user.id } : {}),
    ...(data.isEnabled !== undefined ? { isEnabled: data.isEnabled } : {})
  };

  const connection = await prisma.aiAgentConnection.update({
    where: { id: connectionId },
    data: updateData
  });

  return toPublicAiAgentConnection(connection);
}

export async function deleteAiAgentConnection(user: CurrentUser, connectionId: string) {
  await getManageableConnection(user, connectionId);
  await prisma.aiAgentConnection.delete({ where: { id: connectionId } });
  return { ok: true as const };
}

export async function updateAiAgentPreferences(user: CurrentUser, input: unknown) {
  const data = AiAgentPreferencesInputSchema.parse(input);
  const userRecord = await prisma.user.findUnique({ where: { id: user.id }, select: { metadata: true } });
  const metadata = asMetadataRecord(userRecord?.metadata);
  const aiPreferences = asMetadataRecord(metadata.aiPreferences);
  const previous = getAiPreferences(userRecord?.metadata);
  const connectionId = data.questionAuthoringAiAgentConnectionId !== undefined ? data.questionAuthoringAiAgentConnectionId : previous.questionAuthoringAiAgentConnectionId;
  const model = !connectionId ? null : data.questionAuthoringModel !== undefined ? data.questionAuthoringModel : connectionId === previous.questionAuthoringAiAgentConnectionId ? previous.questionAuthoringModel : null;
  const selectedConnection = await assertAiAgentConnectionCanBeSelected(user, connectionId);
  if (selectedConnection) selectAiAgentModel(selectedConnection, "generation", model ?? undefined);
  const updatedUser = await prisma.user.update({
    where: { id: user.id },
    data: {
      metadata: {
        ...metadata,
        aiPreferences: {
          ...aiPreferences,
          questionAuthoringAiAgentConnectionId: connectionId,
          questionAuthoringModel: model
        }
      }
    },
    select: { metadata: true }
  });

  return getAiPreferences(updatedUser.metadata);
}

export async function getQuestionAuthoringAiAgentConnection(user: CurrentUser) {
  const userRecord = await prisma.user.findUnique({ where: { id: user.id }, select: { metadata: true } });
  const preferences = getAiPreferences(userRecord?.metadata);
  if (!preferences.questionAuthoringAiAgentConnectionId) {
    throw new AppError(400, "AI_AGENT_NOT_CONFIGURED", "No AI agent is configured for question authoring.");
  }

  const connection = await prisma.aiAgentConnection.findFirst({
    where: {
      id: preferences.questionAuthoringAiAgentConnectionId,
      isEnabled: true,
      OR: [{ ownerId: user.id }, { ownerId: null }]
    }
  });

  if (!connection) {
    throw notFound("AI agent connection");
  }
  if (!connection.apiKey && connection.provider !== "ollama") {
    throw new AppError(400, "AI_AGENT_KEY_MISSING", "The selected AI agent connection does not have an API key.");
  }

  return selectAiAgentModel(connection, "generation", preferences.questionAuthoringModel ?? undefined);
}

export async function getCourseTeacherQuestionAuthoringAiAgentConnection(user: CurrentUser, courseId: string) {
  await assertCanViewCourse(user, courseId);
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: {
      createdById: true,
      memberships: {
        where: {
          role: { in: ["owner", "teacher"] },
          source: "explicit"
        },
        select: {
          role: true,
          userId: true,
          user: { select: { metadata: true } }
        },
        orderBy: [{ role: "asc" }, { createdAt: "asc" }]
      }
    }
  });
  if (!course) {
    throw notFound("Course");
  }

  const staffPreferences = course.memberships
    .sort((left, right) => staffPreferencePriority(left, right, course.createdById))
    .map((membership) => ({
      userId: membership.userId,
      preferences: getAiPreferences(membership.user.metadata)
    }))
    .filter((entry) => entry.preferences.questionAuthoringAiAgentConnectionId);

  for (const staffPreference of staffPreferences) {
    const connectionId = staffPreference.preferences.questionAuthoringAiAgentConnectionId;
    if (!connectionId) continue;
    const connection = await prisma.aiAgentConnection.findFirst({
      where: {
        id: connectionId,
        isEnabled: true,
        OR: [{ ownerId: staffPreference.userId }, { ownerId: null }]
      }
    });
    if (connection && (connection.apiKey || connection.provider === "ollama")) {
      try { return selectAiAgentModel(connection, "generation", staffPreference.preferences.questionAuthoringModel ?? undefined); }
      catch (error) { if (!(error instanceof AppError)) throw error; }
    }
  }
  throw new AppError(400, "AI_AGENT_NOT_CONFIGURED", "No usable course teacher AI agent is configured for question authoring.");
}

export async function getCourseStudentSupportAiAgentConnection(user: CurrentUser, courseId: string) {
  await assertCanViewCourse(user, courseId);
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { metadata: true } });
  if (!course) {
    throw notFound("Course");
  }

  const metadata = asMetadataRecord(course.metadata);
  const aiSettings = asMetadataRecord(metadata.aiSettings);
  const connectionId = typeof aiSettings.studentSupportAiAgentConnectionId === "string" ? aiSettings.studentSupportAiAgentConnectionId : null;
  if (!connectionId) {
    throw new AppError(400, "AI_AGENT_NOT_CONFIGURED", "No AI agent is configured for this course.");
  }

  const connection = await prisma.aiAgentConnection.findFirst({
    where: {
      id: connectionId,
      isEnabled: true
    }
  });

  if (!connection) {
    throw notFound("AI agent connection");
  }
  if (!connection.apiKey && connection.provider !== "ollama") {
    throw new AppError(400, "AI_AGENT_KEY_MISSING", "The selected AI agent connection does not have an API key.");
  }

  return selectAiAgentModel(connection, "generation", typeof aiSettings.studentSupportAiAgentModel === "string" ? aiSettings.studentSupportAiAgentModel : undefined);
}

export async function getCourseAssessmentFeedbackAiAgentConnection(user: CurrentUser, courseId: string) {
  await assertCanViewCourse(user, courseId);
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { metadata: true } });
  if (!course) {
    throw notFound("Course");
  }

  const metadata = asMetadataRecord(course.metadata);
  const aiSettings = asMetadataRecord(metadata.aiSettings);
  if (aiSettings.automaticFeedbackEnabled !== true) {
    throw new AppError(409, "AI_FEEDBACK_DISABLED", "Automatic assessment feedback is disabled for this course.");
  }
  const connectionId = typeof aiSettings.assessmentFeedbackAiAgentConnectionId === "string"
    ? aiSettings.assessmentFeedbackAiAgentConnectionId
    : null;
  if (!connectionId) {
    throw new AppError(409, "AI_FEEDBACK_MODEL_NOT_CONFIGURED", "No AI agent is configured for assessment feedback in this course.");
  }

  const connection = await prisma.aiAgentConnection.findFirst({
    where: { id: connectionId, isEnabled: true }
  });
  if (!connection) {
    throw notFound("AI agent connection");
  }
  if (!connection.apiKey && connection.provider !== "ollama") {
    throw new AppError(400, "AI_AGENT_KEY_MISSING", "The selected AI agent connection does not have an API key.");
  }
  return selectAiAgentModel(connection, "generation", typeof aiSettings.assessmentFeedbackAiAgentModel === "string" ? aiSettings.assessmentFeedbackAiAgentModel : undefined);
}

export async function generateQuestionAuthoringText(
  user: CurrentUser,
  input: {
    systemPrompt: string;
    userPrompt: string;
    maxOutputTokens?: number;
    signal?: AbortSignal;
  }
) {
  const connection = await getQuestionAuthoringAiAgentConnection(user);
  return generateAiAgentText(connection, input);
}

export async function generateAiAgentText(
  connection: {
    ownerId?: string | null;
    provider: "ollama" | "openai" | "codex" | "claude";
    model: string;
    baseUrl: string | null;
    apiKey: string | null;
  },
  input: {
    systemPrompt: string;
    userPrompt: string;
    maxOutputTokens?: number;
    signal?: AbortSignal;
  }
) {
  return callAiAgent(connection, { ...input, ...await testAiAuthoringPrompt(input) });
}

async function getManageableConnection(user: CurrentUser, connectionId: string) {
  const connection = await prisma.aiAgentConnection.findUnique({ where: { id: connectionId } });
  if (!connection) {
    throw notFound("AI agent connection");
  }
  if (connection.ownerId === null && !isAdmin(user)) {
    throw forbidden();
  }
  if (connection.ownerId !== null && connection.ownerId !== user.id && !isAdmin(user)) {
    throw forbidden();
  }
  return connection;
}

function assertCanManageScope(user: CurrentUser, scope: AiAgentScope) {
  if (scope === "global" && !isAdmin(user)) {
    throw forbidden();
  }
}

function scopeForOwner(ownerId: string | null): AiAgentScope {
  return ownerId === null ? "global" : "personal";
}

function staffPreferencePriority(
  left: { role: string; userId: string },
  right: { role: string; userId: string },
  createdById: string
) {
  const score = (membership: { role: string; userId: string }) => {
    if (membership.userId === createdById) {
      return 0;
    }
    if (membership.role === "owner") {
      return 1;
    }
    return 2;
  };
  return score(left) - score(right);
}

function normalizeNullable(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

async function assertAiAgentConnectionCanBeSelected(user: CurrentUser, connectionId: string | null | undefined) {
  if (!connectionId) {
    return;
  }
  const connection = await prisma.aiAgentConnection.findFirst({
    where: {
      id: connectionId,
      isEnabled: true,
      OR: [{ ownerId: user.id }, { ownerId: null }]
    }
  });
  if (!connection) {
    throw notFound("AI agent connection");
  }
  return connection;
}

function getAiPreferences(metadata: Prisma.JsonValue | undefined) {
  const root = asMetadataRecord(metadata);
  const aiPreferences = asMetadataRecord(root.aiPreferences);
  return {
    questionAuthoringAiAgentConnectionId:
      typeof aiPreferences.questionAuthoringAiAgentConnectionId === "string" ? aiPreferences.questionAuthoringAiAgentConnectionId : null,
    questionAuthoringModel: typeof aiPreferences.questionAuthoringModel === "string" ? aiPreferences.questionAuthoringModel : null
  };
}

function asMetadataRecord(value: Prisma.JsonValue | undefined): Record<string, Prisma.JsonValue> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, Prisma.JsonValue>;
}

export function toPublicAiAgentConnection(connection: {
  id: string;
  ownerId: string | null;
  provider: "ollama" | "openai" | "codex" | "claude";
  displayName: string;
  model: string;
  models?: unknown;
  baseUrl: string | null;
  apiKey: string | null;
  isEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: connection.id,
    scope: scopeForOwner(connection.ownerId),
    provider: connection.provider,
    displayName: connection.displayName,
    model: connection.model,
    models: aiAgentModels(connection),
    baseUrl: connection.baseUrl,
    hasApiKey: Boolean(connection.apiKey),
    isEnabled: connection.isEnabled,
    createdAt: connection.createdAt.toISOString(),
    updatedAt: connection.updatedAt.toISOString()
  };
}

async function callAiAgent(
  connection: {
    ownerId?: string | null;
    provider: "ollama" | "openai" | "codex" | "claude";
    model: string;
    baseUrl: string | null;
    apiKey: string | null;
  },
  input: {
    systemPrompt: string;
    userPrompt: string;
    maxOutputTokens?: number;
    signal?: AbortSignal;
  }
) {
  const owner = connection.ownerId ? await prisma.user.findUnique({ where: { id: connection.ownerId }, select: { isActive: true, roles: { include: { role: true } } } }) : null;
  const administratorOwned = owner?.isActive === true && owner.roles.some((entry) => entry.role.key === "admin");
  const resolved = { ...connection, apiKey: decryptCredential(connection.apiKey), allowPrivate: connection.ownerId === null || administratorOwned };
  if (connection.provider === "ollama") {
    return callOllama(resolved, input);
  }
  if (connection.provider === "claude") {
    return callClaude(resolved, input);
  }
  return callOpenAiCompatible(resolved, input);
}

async function callOpenAiCompatible(
  connection: { model: string; baseUrl: string | null; apiKey: string | null; allowPrivate?: boolean },
  input: { systemPrompt: string; userPrompt: string; maxOutputTokens?: number; signal?: AbortSignal }
) {
  const baseUrl = normalizeBaseUrl(connection.baseUrl ?? "https://api.openai.com/v1");
  const response = await fetchAiResponse(`${baseUrl}/responses`, {
    ...(input.signal ? { signal: input.signal } : {}),
    headers: {
      "Authorization": `Bearer ${connection.apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: connection.model,
      instructions: input.systemPrompt,
      input: input.userPrompt,
      max_output_tokens: input.maxOutputTokens ?? 4000
    })
  }, connection.allowPrivate);
  const payload = await readAiResponse(response);
  return extractOpenAiText(payload);
}

async function callClaude(
  connection: { model: string; baseUrl: string | null; apiKey: string | null; allowPrivate?: boolean },
  input: { systemPrompt: string; userPrompt: string; maxOutputTokens?: number; signal?: AbortSignal }
) {
  const baseUrl = normalizeBaseUrl(connection.baseUrl ?? "https://api.anthropic.com/v1");
  const response = await fetchAiResponse(`${baseUrl}/messages`, {
    ...(input.signal ? { signal: input.signal } : {}),
    headers: {
      "x-api-key": connection.apiKey ?? "",
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: connection.model,
      system: input.systemPrompt,
      messages: [{ role: "user", content: input.userPrompt }],
      max_tokens: input.maxOutputTokens ?? 4000
    })
  }, connection.allowPrivate);
  const payload = await readAiResponse(response);
  return extractClaudeText(payload);
}

async function callOllama(
  connection: { model: string; baseUrl: string | null; apiKey?: string | null; allowPrivate?: boolean },
  input: { systemPrompt: string; userPrompt: string; signal?: AbortSignal }
) {
  const baseUrl = normalizeBaseUrl(connection.baseUrl ?? "http://localhost:11434");
  const response = await fetchAiResponse(`${baseUrl}/api/chat`, {
    ...(input.signal ? { signal: input.signal } : {}),
    headers: { "Content-Type": "application/json", ...(connection.apiKey ? { Authorization: `Bearer ${connection.apiKey}` } : {}) },
    body: JSON.stringify({
      model: connection.model,
      stream: false,
      messages: [
        { role: "system", content: input.systemPrompt },
        { role: "user", content: input.userPrompt }
      ]
    })
  }, connection.allowPrivate);
  const payload = await readAiResponse(response);
  return extractOllamaText(payload);
}

async function readAiResponse(response: Response) {
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new AppError(502, "AI_AGENT_REQUEST_FAILED", `The model provider returned HTTP ${response.status}.`, { providerStatus: response.status });
  }
  return payload;
}

function extractOpenAiText(payload: unknown) {
  if (isRecord(payload) && typeof payload.output_text === "string") {
    return payload.output_text;
  }
  if (isRecord(payload) && Array.isArray(payload.output)) {
    return payload.output
      .flatMap((item) => (isRecord(item) && Array.isArray(item.content) ? item.content : []))
      .map((content) => (isRecord(content) && typeof content.text === "string" ? content.text : ""))
      .join("\n")
      .trim();
  }
  return "";
}

function extractClaudeText(payload: unknown) {
  if (!isRecord(payload) || !Array.isArray(payload.content)) {
    return "";
  }
  return payload.content.map((content) => (isRecord(content) && typeof content.text === "string" ? content.text : "")).join("\n").trim();
}

function extractOllamaText(payload: unknown) {
  if (isRecord(payload) && isRecord(payload.message) && typeof payload.message.content === "string") {
    return payload.message.content;
  }
  if (isRecord(payload) && typeof payload.response === "string") {
    return payload.response;
  }
  return "";
}

function normalizeBaseUrl(value: string) {
  return value.replace(/\/+$/, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}


export type StoredAiModelSelection = AiModelSelection & { selectedByUserId?: string; endpointKey?: string };
type ModelConnection = { model: string; models?: unknown; provider: "openai" | "codex" | "claude" | "ollama"; baseUrl: string | null };
export function aiConnectionBaseUrl(connection: Pick<ModelConnection, "provider" | "baseUrl">) {
  return (connection.baseUrl ?? (connection.provider === "ollama" ? "http://localhost:11434" : connection.provider === "claude" ? "https://api.anthropic.com/v1" : "https://api.openai.com/v1")).replace(/\/+$/, "");
}
export function aiConnectionEndpointKey(connection: Pick<ModelConnection, "provider" | "baseUrl">) {
  return createHash("sha256").update(JSON.stringify({ protocol: connection.provider === "codex" ? "openai" : connection.provider, baseUrl: aiConnectionBaseUrl(connection) })).digest("hex");
}
export function selectAiAgentModel<T extends ModelConnection>(connection: T, purpose: AiAgentModel["purpose"], model?: string, allowHistoricalModel = false): T {
  if (purpose === "embedding" && connection.provider === "claude") throw new AppError(409, "AI_EMBEDDING_PROVIDER_UNSUPPORTED", "This connection supports question generation. Choose an embedding-capable connection for reference indexing.");
  const options = aiAgentModels(connection).filter(entry => entry.purpose === purpose);
  const selected = model ? options.find(entry => entry.model === model) : options.find(entry => entry.model === connection.model) ?? options[0];
  if (!selected && !(model && allowHistoricalModel)) throw new AppError(409, "AI_MODEL_NOT_CONFIGURED", `Choose a configured ${purpose === "embedding" ? "embedding" : "generation"} model for this connection.`);
  return { ...connection, model: selected?.model ?? model! };
}
function validatedModelCatalog(provider: ModelConnection["provider"], model: string, models: AiAgentModel[]) {
  const catalog = aiAgentModels({ provider, model, models });
  if (provider === "claude" && catalog.some(entry => entry.purpose === "embedding")) throw new AppError(400, "AI_EMBEDDING_PROVIDER_UNSUPPORTED", "Claude connections do not expose an embedding API. Configure an embedding-capable connection separately.");
  return catalog;
}
function assertConnectionCredential(connection: { provider: string; apiKey: string | null }) {
  if (!connection.apiKey && connection.provider !== "ollama") throw new AppError(409, "AI_AGENT_KEY_MISSING", "The selected connection has no API key.");
}
export async function getAiAgentConnectionForUser(user: CurrentUser, input: AiModelSelection, purpose: AiAgentModel["purpose"]) {
  const selection = AiModelSelectionSchema.parse(input);
  const connection = await prisma.aiAgentConnection.findFirst({ where: { id: selection.connectionId, isEnabled: true, OR: [{ ownerId: user.id }, { ownerId: null }] } });
  if (!connection) throw new AppError(403, "AI_CONNECTION_UNAVAILABLE", "Choose an enabled personal or shared connection you can access.");
  assertConnectionCredential(connection);
  return selectAiAgentModel(connection, purpose, selection.model);
}
/** For trusted, server-persisted course selections. Students cannot provide a connection grant. */
export async function getCourseAiAgentConnection(user: CurrentUser, courseId: string, selection: Omit<StoredAiModelSelection, "model"> & { model?: string }, purpose: AiAgentModel["purpose"], allowHistoricalModel = false) {
  await assertCanViewCourse(user, courseId);
  const connection = await prisma.aiAgentConnection.findFirst({ where: { id: selection.connectionId, isEnabled: true } });
  if (!connection) throw new AppError(409, "AI_CONNECTION_UNAVAILABLE", "The selected model connection is disabled or no longer exists.");
  if (connection.ownerId) {
    const owner = await prisma.user.findUnique({ where: { id: connection.ownerId }, select: { isActive: true, roles: { include: { role: true } } } });
    const membership = await prisma.courseMembership.findFirst({ where: { courseId, userId: connection.ownerId, source: "explicit", role: { in: ["owner", "teacher"] } } });
    const administratorGrant = owner?.roles.some(entry => entry.role.key === "admin") && (selection.selectedByUserId === connection.ownerId || user.id === connection.ownerId);
    if (!owner?.isActive || (!membership && !administratorGrant)) throw new AppError(403, "AI_CONNECTION_UNAVAILABLE", "The connection owner is no longer authorized for this course.");
  }
  if (selection.endpointKey && selection.endpointKey !== aiConnectionEndpointKey(connection)) throw new AppError(409, "AI_CONNECTION_CHANGED", "The connection endpoint changed after this work was prepared. Reconfigure the activity before starting new work.");
  assertConnectionCredential(connection);
  return selectAiAgentModel(connection, purpose, selection.model, allowHistoricalModel);
}
export function snapshotAiModelSelection(connection: { id: string; model: string; provider: ModelConnection["provider"]; baseUrl: string | null; ownerId?: string | null }, selectedByUserId?: string): StoredAiModelSelection {
  return { connectionId: connection.id, model: connection.model, endpointKey: aiConnectionEndpointKey(connection), ...(selectedByUserId || connection.ownerId ? { selectedByUserId: selectedByUserId ?? connection.ownerId! } : {}) };
}
