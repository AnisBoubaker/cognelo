import type { ActivityBankAccessChange, ActivityBankRights } from "@cognelo/contracts";
import { localizedActivityIpError } from "./activity-ip-errors";
import type { GradingReview } from "@cognelo/contracts";
import type { FinalOverrideDecision, FinalOverridePreview } from "@cognelo/contracts";
import type { SystemLogPage, SystemLogQuery } from "@cognelo/contracts";
import type { StudentCourseExportPolicy } from "@cognelo/contracts";
import type { CodingPracticeRunAllowance } from "@cognelo/plugin-coding-exercises";
import type { GradebookActionDefinition } from "@cognelo/activity-sdk";
import type { ActivityClassAssessmentOverview, ActivityLogCursor, ActivityLogPage, ActivityStudentActionList, ActivityBatchActionList } from "@cognelo/contracts";
import type { WorkInspection, WorkInspectionFile } from "@cognelo/contracts";
import type { SubmissionStagePolicies } from "@cognelo/contracts";
import type { SubmissionStageDefinition } from "@cognelo/activity-sdk";
import type { TestAiGradingInstructions, TestLayoutElement } from "@cognelo/contracts";
import type { AiGradingRunSummary, GradingTeamScope } from "@cognelo/contracts";
import type { AnswerExportRequest, AnswerExportStudent, TestAttemptReviewInput } from "@cognelo/contracts";
import type {
  ActivityMessageDeletionInput,
  ActivityMessageTestItemInput,
  ActivityMessageTestItemContext,
  ApplicationTimeSettingsDto,
  CourseTimeSettingsDto,
  MyStudentGroupingDto,
  StudentGroupingDto,
  StudentGroupingInput,
  StudentGroupingUpdate,
  StudentGroupingStudent,
  ActivateAccountInput,
  AdminUserCreate,
  AdminUserPasswordReset,
  AdminUserUpdate,
  ActivityPluginInstallationUpdate,
  ActivityAssignmentOverrideField,
  ActivityAssignmentExceptionInput,
  AiAgentConnectionInput,
  AiAgentConnectionUpdate,
  ActivityInput,
  ActivityBankInput,
  ActivityBankUpdate,
  ActivityUpdate,
  BankActivityInput,
  BankActivityUpdate,
  CourseGroupActivityInput,
  CourseGroupActivityUpdate,
  CourseAllGroupsActivityAssignmentInput,
  CourseGroupInput,
  CourseGroupParticipantInput,
  CourseGroupParticipantRole,
  CourseGroupStatus,
  CourseGroupUpdate,
  CourseInput,
  CourseSettingsInput,
  CourseUpdate,
  CurrentUser,
  ContentTypePluginInstallationUpdate,
  EmailDeliveryConfigurationInput,
  EmailTestInput,
  EmailVerificationCodeInput,
  EmailVerificationRequest,
  ExecutionRunnerConfigurationInput,
  ExecutionRunnerType,
  MaterialKind,
  SubjectInput,
  SubjectProgrammingLanguage,
  SubjectKnowledgeConceptInput,
  SubjectKnowledgeConceptUpdate,
  SubjectKnowledgeGraphDraft,
  SubjectKnowledgeGraphGenerationInput,
  SubjectKnowledgePrerequisiteInput,
  SubjectUpdate,
  UserPasswordChange,
  UserProfileUpdate,
  UserProfilePolicy
} from "@cognelo/contracts";
import type { ActivityVersionDiff, TestRegradeProgress, TestRegradeItemResult } from "@cognelo/contracts";
import type { ContentTypeDefinition } from "@cognelo/content-type-sdk";
import { ACTIVITY_CONTENT_CLOSED_EVENT } from "@cognelo/activity-ui";
import { isSystemErrorCode, type SystemErrorCode, type ApiErrorBody } from "@cognelo/contracts";
import { currentSystemError } from "./system-errors";
import type { ActivityStudentProgress } from "@cognelo/contracts";

export type { StudentGroupingDto, StudentGroupingStudent, MaterialKind, SubjectKnowledgeGraphDraft, SubjectProgrammingLanguage };

export type GradebookPluginAction = GradebookActionDefinition & { participantIds: string[] };

export type AdminRole = { id: string; key: "admin" | "course_manager" | "teacher" | "student"; name: string; description: string | null };
export type ActivityContentAccess = {
  title: string;
  enabled: boolean;
  locked: boolean;
  canFinalize: boolean;
  grade: { score: number; maxScore: number } | null;
  receipts: Array<{ attemptNumber: number; submittedAt: string | null; deleted: boolean; reason?: string | null }>;
};
export type AdminUser = {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  name: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  emailVerified: boolean;
  roles: Array<{ key: AdminRole["key"]; name: string }>;
  createdAt: string;
  updatedAt: string;
};
export type AdminUserFilters = { role?: string; firstName?: string; lastName?: string; email?: string };
export type Pagination = { page: number; pageSize: number; total: number; totalPages: number };

export type AiAgentConnection = {
  models?: Array<{ model: string; purpose: "generation" | "embedding" }>;
  id: string;
  scope: "personal" | "global";
  provider: "ollama" | "openai" | "codex" | "claude";
  displayName: string;
  model: string;
  baseUrl: string | null;
  hasApiKey: boolean;
  isEnabled: boolean;
  createdAt: string;
  updatedAt: string;
};

export type AiAgentPreferences = {
  questionAuthoringAiAgentConnectionId: string | null;
  questionAuthoringModel?: string | null;
};

export type EmailDeliveryConfiguration = {
  configured: boolean;
  transport: "smtp" | "microsoft_graph";
  fromName: string;
  fromEmail: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: "starttls" | "tls" | "none";
  smtpUsername: string;
  hasSmtpPassword: boolean;
  graphTenantId: string;
  graphClientId: string;
  hasGraphClientSecret: boolean;
  updatedAt: string | null;
};

export type ExecutionRunnerConfiguration = {
  configured: boolean;
  id: string | null;
  runnerType: ExecutionRunnerType;
  displayName: string;
  baseUrl: string;
  authHeader: string;
  hasAuthToken: boolean;
  isEnabled: boolean;
  position: number;
  settings: { enablePerProcessAndThreadLimits: boolean };
  updatedAt: string | null;
};

export type ExecutionRunnerCapabilityResult = {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
};

export type MediaGarbageCollectionResult = {
  dryRun: boolean;
  candidateAssets: number;
  expiredStagedAssets: number;
  eligibleActiveAssets: number;
  newlyUnreferenced: number;
  trashDirectories: number;
  staleStagingDirectories: number;
  removedAssets: number;
  trashedBlobs: number;
  purgedTrashDirectories: number;
  purgedStagingDirectories: number;
};

export type MediaMaintenanceOverview = {
  storageRoot: string;
  blobCount: number;
  storedBytes: number;
  assetCount: number;
  activeAssetCount: number;
  stagedAssetCount: number;
  unreferencedActiveAssetCount: number;
  referenceCount: number;
  garbagePreview: MediaGarbageCollectionResult;
  policy: {
    maximumImageBytes: number;
    stagedUploadHours: number;
    activeGraceDays: number;
    trashRetentionDays: number;
    stagingDirectoryRetentionDays: number;
  };
};

export type ActivityPluginInstallation = {
  id: string;
  key: string;
  packageName: string;
  name: string;
  version: string;
  metadata: {
    activityTypeKeys?: string[];
    databaseNamespace?: string;
    databaseTables?: string[];
    databaseNotes?: string[];
    [key: string]: unknown;
  };
  isActivated: boolean;
  isEnabled: boolean;
  activatedAt: string | null;
  deactivatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  tableBackups?: ActivityPluginTableBackup[];
};

export type ActivityPluginTableBackup = {
  id: string;
  pluginKey: string;
  pluginVersion: string;
  sourceTables: string[];
  backupTables: Array<{ sourceTable: string; backupTable: string }>;
  restoredAt: string | null;
  createdAt: string;
};

export type ContentTypePluginInstallation = {
  id: string;
  key: string;
  packageName: string;
  name: string;
  version: string;
  metadata: {
    contentTypeKeys?: string[];
    databaseNamespace?: string;
    databaseTables?: string[];
    databaseNotes?: string[];
    [key: string]: unknown;
  };
  isActivated: boolean;
  isEnabled: boolean;
  activatedAt: string | null;
  deactivatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  tableBackups?: ActivityPluginTableBackup[];
};

export type CourseContentResource = {
  id: string;
  courseId: string;
  groupId: string | null;
  contentTypeKey: string;
  pluginKey: string;
  title: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type ActivityKnowledgeGenerationRequest =
  | { mode: "selected"; concepts: KnowledgeGenerationConcept[]; selectedConcepts: KnowledgeGenerationConcept[] }
  | { mode: "suggest" | "ignore"; concepts: KnowledgeGenerationConcept[] };
type KnowledgeGenerationConcept = { id: string; title: string; skills: string[]; skillIds: string[]; misconceptions: string[]; misconceptionIds: string[] };
export type GeneratedKnowledgeSelection = { conceptId: string; selectsAllSkills: boolean; selectedSkills: string[]; selectedSkillIds: string[]; selectedMisconceptions: string[]; selectedMisconceptionIds: string[] };

export type CodingExercisePromptGenerationInput = {
  description: string;
  language: string;
  locale: "en" | "fr" | "zh" | "ar";
  knowledge: ActivityKnowledgeGenerationRequest;
};

export type CodingExercisePromptGenerationResult = {
  prompt: string;
  attempts: number;
  knowledgeConceptSelections?: GeneratedKnowledgeSelection[];
};

export type CodingExerciseGenerationBaseInput = {
  description: string;
  prompt: string;
  language: string;
  locale: "en" | "fr" | "zh" | "ar";
  knowledge: ActivityKnowledgeGenerationRequest;
};

export type CodingExerciseSolutionGenerationInput = CodingExerciseGenerationBaseInput;

export type CodingExerciseTestsGenerationInput = CodingExerciseGenerationBaseInput & {
  referenceSolution: string;
  templateSource: string;
  templateVisibleLineNumbers: number[];
  projectFiles?: Array<{ id: string; name: string; starterCode: string; studentTemplateSource: string; blankTemplate?: string }>;
  projectReferences?: Record<string, { referenceSolution: string; templateSource: string; templateVisibleLineNumbers: number[] }>;
  visibleTestCount: number;
  hiddenTestCount: number;
  existingTests?: Pick<Exclude<CodingExerciseTestsGenerationResult, { status: "error" }>, "sampleTests" | "hiddenTests">;
};

export type CodingExerciseRubricGenerationInput = CodingExerciseGenerationBaseInput & {
  guidance?: string;
  title: string;
  referenceSolution: string;
};

export type CodingExerciseRubricGenerationResult = {
  criteria: Array<{
    id: string;
    title: string;
    description: string;
    weightPercent: number;
  }>;
  attempts: number;
};

export type CodingExerciseSolutionGenerationResult =
  | {
      status?: "ok" | "warning";
      warningMessage?: string;
      starterCode: string;
      referenceSolution: string;
      templateSource: string;
      templateVisibleLineNumbers: number[];
      attempts: number;
      knowledgeConceptSelections?: GeneratedKnowledgeSelection[];
    }
  | {
      status: "error";
      message: string;
      attempts: number;
      knowledgeConceptSelections?: GeneratedKnowledgeSelection[];
    };

export type CodingExerciseTestsGenerationResult =
  | {
      status?: "ok" | "warning";
      warningMessage?: string;
      sampleTests: Array<{
        id: string;
        input: string;
        output: string;
        testCode: string;
        title: string;
        outputMatchMode: "exact" | "contains_lines" | "regex";
        containsLinesOrderMatters: boolean;
      }>;
      hiddenTests: Array<{
        id: string;
        name: string;
        stdin: string;
        expectedOutput: string;
        testCode: string;
        outputMatchMode: "exact" | "contains_lines" | "regex";
        containsLinesOrderMatters: boolean;
        isEnabled: boolean;
        weight: number;
      }>;
      validationSummary: Record<string, unknown>;
      attempts: number;
    }
  | {
      status: "error";
      message: string;
      attempts: number;
    };

export type Course = {
  id: string;
  subjectId: string;
  title: string;
  description: string;
  status: "draft" | "published" | "archived";
  studentCourseExportEnabled?: boolean;
  studentCourseExportUsageRights?: string | null;
  studentCourseExportConfidential?: boolean;
  metadata?: Record<string, unknown>;
  subject?: Subject;
  memberships?: CourseMembership[];
  materials?: CourseMaterial[];
  activities?: Activity[];
  groups?: CourseGroup[];
  permissions?: CourseCapabilities;
};

export type CourseCapabilities = {
  canViewCourse: boolean;
  canManageCourse: boolean;
  canManageCourseStaff: boolean;
  canViewGradebook: boolean;
  canGrade: boolean;
  canReleaseGrades: boolean;
  canExportGrades: boolean;
  canViewChallenges: boolean;
  canRespondChallenges: boolean;
  gradingGroupIds: string[] | null;
  sectionRoles: Array<{ groupId: string; role: "teacher" | "ta" }>;
};

export type Subject = {
  _count?: { activityBanks: number };
  id: string;
  title: string;
  description: string;
  teachingLanguage: "en" | "fr" | "zh" | "ar";
  programmingLanguage: SubjectProgrammingLanguage | null;
  metadata?: Record<string, unknown>;
  materials?: CourseMaterial[];
  activityBanks?: ActivityBank[];
  courses?: Course[];
  knowledgeConcepts?: SubjectKnowledgeConcept[];
  knowledgePrerequisites?: SubjectKnowledgePrerequisite[];
};

export type SubjectOption = Pick<Subject, "id" | "title">;

export type SubjectKnowledgeConcept = {
  id: string;
  subjectId: string;
  title: string;
  skills: string;
  misconceptions: string[] | null;
  active?: boolean;
  skillRecords: SubjectKnowledgeSkill[];
  misconceptionRecords: SubjectKnowledgeMisconception[];
  positionX: number;
  positionY: number;
};

export type SubjectKnowledgeSkill = {
  id: string;
  subjectId: string;
  conceptId: string;
  title: string;
  position: number;
  active: boolean;
};

export type SubjectKnowledgeMisconception = {
  id: string;
  subjectId: string;
  conceptId: string;
  title: string;
  position: number;
  active: boolean;
};

export type KnowledgeDeletionImpact = {
  bankActivityCount: number;
  courseActivityCount: number;
  historicalVersionCount: number;
};

export type SkillDeletionImpact = KnowledgeDeletionImpact & {
  skill: { id: string; title: string };
  replacementSkills: Array<{ id: string; title: string }>;
};

export type MisconceptionDeletionImpact = KnowledgeDeletionImpact & {
  misconception: { id: string; title: string };
  replacementMisconceptions: Array<{ id: string; title: string }>;
};

export type ConceptDeletionImpact = KnowledgeDeletionImpact & {
  conceptId: string;
  skillCount: number;
  misconceptionCount: number;
};

export type SubjectKnowledgePrerequisite = {
  id: string;
  subjectId: string;
  sourceConceptId: string;
  requiredConceptId: string;
  sourceHandle?: "top" | "right" | "bottom" | "left" | null;
  targetHandle?: "top" | "right" | "bottom" | "left" | null;
};

export type BankCollaborator = Pick<CurrentUser, "id" | "name" | "firstName" | "lastName" | "email">;
export type BankGrant = ActivityBankRights & { user: BankCollaborator; revision: string };
export type BankEvent = {
  id: string; actorName: string; action: string; title: string; createdAt: string;
  metadata: { before?: ActivityBankRights | null; after?: ActivityBankRights | null };
};

export type ActivityBank = {
  collaboratorCount?: number;
  isOwner?: boolean;
  canRead?: boolean;
  canEdit?: boolean;
  canCreate?: boolean;
  canDelete?: boolean;
  id: string;
  subjectId: string;
  title: string;
  description: string;
  ownerId: string;
  canManage?: boolean;
  metadata?: Record<string, unknown>;
  subject?: Subject;
  owner?: {
    id: string;
    email: string;
    name: string | null;
  };
  activities?: BankActivity[];
  folders?: ActivityBankFolder[];
  conceptActivityCounts?: Record<string, number>;
};

export type ActivityBankFolder = {
  id: string;
  bankId: string;
  parentId: string | null;
  title: string;
  position: number;
  createdAt: string;
  updatedAt: string;
};

export type BankActivity = {
  id: string;
  bankId: string;
  activityTypeId: string;
  title: string;
  description: string;
  lifecycle: string;
  config?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  position: number;
  folderId?: string | null;
  createdAt: string;
  currentVersionId?: string | null;
  activityType: ActivityType;
  currentVersion?: ActivityVersion | null;
  versions?: ActivityVersion[];
  knowledgeConcepts?: ActivityKnowledgeConceptLink[];
};

export type ActivityVariationJob = {
  id: string;
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  progress: {
    completed?: number;
    currentActivityTitle?: string;
    fraction?: number;
    stage?: "queued" | "duplicating" | "generating" | "finalizing" | "complete";
    step?: "content" | "prompt" | "solution" | "tests" | "validating" | "saving";
    total?: number;
  };
  result: {
    activityId?: string;
    title?: string;
    warnings?: Array<{ activityId: string; title: string; code: string; message: string }>;
  } | null;
  error: { code?: string; message?: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type ActivityKnowledgeConceptLink = {
  conceptId: string;
  selectsAllSkills: boolean;
  selectedSkills: string[];
  selectedSkillIds: string[];
  selectedMisconceptions: string[];
  selectedMisconceptionIds: string[];
  concept: SubjectKnowledgeConcept;
};

export type ActivityVersion = {
  id: string;
  bankActivityId: string;
  versionNumber: number;
  activityTypeId: string;
  title: string;
  description: string;
  lifecycle: string;
  config?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  createdAt: string;
};

export type CourseMembership = {
  id: string;
  role: "owner" | "teacher" | "ta" | "student";
  source: "explicit" | "section_derived";
  userId: string;
  user?: { id: string; email: string; name?: string | null };
};

export type CourseMaterial = {
  id: string;
  title: string;
  kind: MaterialKind;
  parentId?: string | null;
  body?: string | null;
  url?: string | null;
  metadata?: Record<string, unknown>;
  position: number;
};

export type CourseContentItem = {
  id: string;
  courseId: string;
  groupId?: string | null;
  parentId?: string | null;
  kind: "folder" | "content" | "activity";
  titleSnapshot?: string | null;
  position: number;
  isVisible: boolean;
  materialId?: string | null;
  contentResourceId?: string | null;
  activityId?: string | null;
  courseGroupActivityId?: string | null;
  effectiveVisibility?: "visible" | "hidden" | "hidden_by_parent";
  metadata?: Record<string, unknown>;
};

export type ActivityDeletionImpact = {
  activityId: string;
  title: string;
  recordedAttemptCount: number;
};

export type CourseContentDeletionActivity = ActivityDeletionImpact & {
  activityTypeKey: string;
  isTest: boolean;
  testItems: Array<{ activityId: string; activityTypeKey: string }>;
};

export type CourseContentItemDeletionImpact = {
  contentItemId: string;
  kind: CourseContentItem["kind"];
  parentId: string | null;
  activities: CourseContentDeletionActivity[];
  blockedActivities: CourseContentDeletionActivity[];
  preservedActivityContentItemIds: string[];
};

export type CourseGroup = {
  id: string;
  title: string;
  description: string;
  status: CourseGroupStatus;
  availableFrom?: string | null;
  availableUntil?: string | null;
  hiddenCourseMaterialIds?: string[];
  materials?: CourseGroupMaterial[];
  activities?: CourseGroupActivityAssignment[];
  participants?: GroupParticipant[];
};

export type GroupParticipant = {
  id: string;
  groupId: string;
  userId?: string | null;
  role: CourseGroupParticipantRole;
  firstName: string;
  lastName: string;
  email: string;
  externalId?: string | null;
  createdAt: string;
  updatedAt: string;
  user?: {
    id: string;
    email: string;
    name: string | null;
  } | null;
};

export type GroupParticipantCandidate = {
  id: string;
  email: string;
  name: string | null;
  firstName: string;
  lastName: string;
};

export type CourseGroupMaterial = {
  id: string;
  title: string;
  kind: MaterialKind;
  parentId?: string | null;
  body?: string | null;
  url?: string | null;
  metadata?: Record<string, unknown>;
  position: number;
};

export type ActivityType = {
  id: string;
  key: string;
  name: string;
  description: string;
};

export type ProgrammingLanguageOption = {
  key: string;
  label: string;
};

export type ActivityDefinition = {
  usesMaterialEmbeddings?: boolean;
  supportsSolution?: boolean;
  key: string;
  name: string;
  description: string;
  defaultCategoryIds?: string[];
  icon?: "code" | "checklist" | "document-check" | "list-check" | "placeholder";
  defaultConfig?: Record<string, unknown>;
  provider?: { kind: "core" | "plugin"; key: string };
  creationScopes?: readonly ("bank" | "course")[];
  isEnabledByDefault?: boolean;
  grading?: {
    supportsAttempts?: boolean;
    supportsAutoGrading?: boolean;
    supportsManualGrading?: boolean;
    supportsRegrading?: boolean;
    supportsCompositeExecution?: boolean;
  };
  authoring?: {
    previewTab?: boolean;
    solutionTab?: boolean;
    simulationTab?: boolean;
    gradingTab?: boolean;
    referenceMaterialsTab?: boolean;
    settingsTab?: boolean;
    supportsVariations?: boolean;
  };
  studentView: {
    mode: "interactive";
    execution: "client" | "core" | "plugin";
  } | {
    mode: "read_only" | "unsupported";
  };
  i18n?: Partial<
    Record<
      "en" | "fr" | "zh" | "ar",
      {
        name: string;
        description: string;
        defaultTitle?: string;
      }
    >
  >;
};

export type Activity = {
  sebQuitPolicy?: { individualLength: number | null; enabled: boolean } | null;
  id: string;
  bankActivityId?: string | null;
  activityVersionId?: string | null;
  title: string;
  description: string;
  lifecycle: string;
  config?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  assignment?: {
    id: string;
    availableFrom?: string | null;
    availableUntil?: string | null;
    config?: Record<string, unknown>;
    metadata?: Record<string, unknown>;
    position?: number;
  };
  activityType: ActivityType;
  activityVersion?: Pick<ActivityVersion, "id" | "versionNumber"> | null;
  position: number;
  knowledgeConcepts?: ActivityKnowledgeConceptLink[];
  groupAssignments?: Array<{ groupId: string }>;
};

export type SafeExamBrowserAccess = {
  preparationAllowed?: boolean;
  title: string;
  requiresSafeExamBrowser: boolean;
  accessGranted: boolean;
  downloadSafeExamBrowserUrl: string;
};

export type SafeExamBrowserLaunch = {
  launchUrl: string;
  downloadUrl: string;
  expiresInSeconds: number;
};

export type ActivityBankSyncStatus = {
  status: "in_sync" | "course_ahead" | "bank_ahead" | "diverged";
  attemptCount: number;
  retrievalAllowed: boolean;
  canWriteToBank: boolean;
  originalVersion: { id: string; versionNumber: number };
  latestVersion: { id: string; versionNumber: number };
};

export type CourseTestSettings = {
  layout?: TestLayoutElement[];
  timeLimitMinutes: number | null;
  navigationMode: "free" | "sequential";
  randomizeItems: boolean;
  allowResume: boolean;
};

export type CourseTestItem = {
  id: string;
  activityId: string;
  position: number;
  pointsPossible: number;
  isRequired: boolean;
  metadata: Record<string, unknown>;
  activity: Activity;
};

export type CourseTest = {
  id: string;
  courseId: string;
  activityId: string;
  settings: CourseTestSettings;
  activity: Activity;
  items: CourseTestItem[];
};

export type BankTestItem = {
  id: string;
  bankActivityId: string;
  position: number;
  pointsPossible: number;
  isRequired: boolean;
  metadata: Record<string, unknown>;
  activity: BankActivity;
};

export type BankTest = {
  id: string;
  bankActivityId: string;
  settings: CourseTestSettings;
  activity: BankActivity;
  items: BankTestItem[];
};

export type TestItemRuntimeAttempt = {
  id: string;
  lifecycle: "started" | "submitted" | "graded" | "deleted";
  rawScore: number | null;
  rawMaxScore: number | null;
  normalizedScore: number | null;
  normalizedMaxScore: number | null;
  state: Record<string, unknown>;
  submittedAt: string | null;
  gradedAt: string | null;
};

export type CourseTestRuntimeItem = CourseTestItem & {
  itemAttempt: TestItemRuntimeAttempt | null;
};

export type CourseTestRuntime = {
  test: Omit<CourseTest, "items"> & { items: CourseTestRuntimeItem[] };
  attempt: {
    id: string;
    attemptNumber: number;
    lifecycle: "started" | "submitted" | "graded" | "deleted";
    startedAt: string;
    submittedAt: string | null;
    gradedAt: string | null;
  } | null;
  timing: {
    timeLimitMinutes: number | null;
    expiresAt: string | null;
    remainingSeconds: number | null;
    isExpired: boolean;
  };
  resume: {
    allowed: boolean;
    blocked: boolean;
  };
  availability: {
    canStart: boolean;
    reason: string | null;
    attemptLimitMode?: string;
    maxAttempts?: number | null;
    usedAttempts?: number;
    attemptsRemaining: number | null;
    gradesReleased?: boolean;
  };
  hasPreviousSubmissions: boolean;
};

export type StudentPreviewWorkspace = {
  course: Pick<Course, "id" | "title" | "description" | "status" | "metadata" | "materials"> & {
    subject: Pick<Subject, "title"> | null;
  };
  group: Pick<CourseGroup, "id" | "title" | "status" | "availableFrom" | "availableUntil" | "materials" | "activities">;
  contentItems: CourseContentItem[];
  isAvailable: boolean;
};

export type ActivityResponseDraft = {
  id: string;
  state: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type TimedActivityRuntime = {
  timeLimitMinutes: number | null;
  attempt: {
    id: string;
    attemptNumber: number;
    lifecycle: "started";
    startedAt: string;
    reopenedAt?: string;
  } | null;
  timing: {
    expiresAt: string | null;
    remainingSeconds: number | null;
    isExpired: boolean;
  };
  availability: {
    canStart: boolean;
    reason: string | null;
    attemptsRemaining: number | null;
  };
};

export type ActivityConversationMessage = {
  testItemContext: ActivityMessageTestItemContext | null;
  deletedAt: string | null;
  canDelete: boolean;
  broadcastId: string | null;
  attemptNumber: number;
  id: string;
  senderKind: "staff" | "student" | "system";
  senderName: string;
  body: string;
  createdAt: string;
};

export type LearnerActivityMessagingStatus = { id: string; attemptNumber: number; canSend: boolean; unreadCount: number; version: string };
export type ActivityMessagingStatus = {
  enabled: boolean; version: string; unreadCount: number; unreadParticipantId: string | null; studentMessageCount: number;
  latestStudentMessage: { id: string; senderName: string; participantId: string; createdAt: string } | null;
};
export type ActivityMessageDeletionMarker = { id: string; deletedAt: string };
export type ActivityMessageDeletion = { messageId: string | null; broadcastId: string | null; deletedAt: string };
export type ActivityMessageHistory = { deletedMessages: ActivityMessageDeletionMarker[]; messages: ActivityConversationMessage[]; hasMore: boolean; unreadCount: number; canSend: boolean };
export type StaffActivityConversation = ActivityMessageHistory & { studentName: string };
export type LearnerActivityConversation = ActivityMessageHistory & {
  id: string;
  attemptId: string | null;
  attemptNumber: number;
  unreadCount: number;
  messages: ActivityConversationMessage[];
};

export type ActivityBroadcast = {
  deletedAt: string | null;
  canDelete: boolean;
  id: string;
  senderName: string;
  body: string;
  createdAt: string;
  recipientCount: number;
  readCount: number;
};

export type ActivityMessagingOverview = {
  deletedBroadcasts: ActivityMessageDeletionMarker[];
  twoWayEnabled: boolean;
  recipientCount: number;
  hasMoreBroadcasts: boolean;
  conversations: { participantId: string; studentName: string; groupId: string; groupTitle: string; unread: boolean }[];
  enabled: boolean;
  activeRecipientCount: number;
  broadcasts: ActivityBroadcast[];
};

export type CourseGroupActivityAssignment = {
  id: string;
  activityId: string;
  availableFrom?: string | null;
  availableUntil?: string | null;
  config?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  position: number;
  activity: Activity;
};

export type ActivityAssignmentGradebookSettings = {
  pointsPossible: number;
  gradingMode: "points" | "pass_fail";
  passThresholdPoints: number | null;
  passThresholdOutOf: number | null;
  attemptLimitMode: "unlimited" | "max_attempts" | "until_due";
  maxAttempts: number | null;
  gradeStrategy: "latest" | "best" | "first" | "weighted_average";
  dropLowestAttempt: boolean;
};

export type CourseActivityAssignmentSettings = {
  sebQuit?: import("@cognelo/contracts").SebQuitPolicySettings | null;
  submissionStages?: Array<SubmissionStageDefinition & { active?: boolean }>;
  general: {
    deferTestRunnerExecutions?: boolean;
    submissionStages?: SubmissionStagePolicies;
    teamworkEnabled?: boolean;
    teamworkLocked?: boolean;
    messagingEnabled: boolean;
    twoWayMessagingEnabled: boolean;
    releaseSolution: boolean;
    hideAfterAttempts: boolean;
    ipPolicy?: import("@cognelo/contracts").ActivityIpPolicy;
    availableFrom: string | null;
    availableUntil: string | null;
    timeLimitMinutes: number | null;
    assessmentMode: "formative" | "formative_ai" | "summative";
    requireSafeExamBrowser: boolean;
    gradeChallengesEnabled: boolean;
    gradebookSettings: ActivityAssignmentGradebookSettings;
    contentPlacement: {
      parentId: string | null;
      titleSnapshot: string | null;
      isVisible: boolean;
      metadata: Record<string, unknown>;
    };
  };
  groups: Array<{
    groupId: string;
    submissionStages?: SubmissionStagePolicies;
    groupings?: Array<{ id: string; title: string }>;
    teamGroupingId?: string | null;
    allowIndividualSubmission?: boolean;
    teamworkLocked?: boolean;
    title: string;
    assigned: boolean;
    assignmentId: string | null;
    students: StudentGroupingStudent[];
    teams: Array<{ id: string; title: string; groupingTitle: string; participantIds: string[] }>;
    exceptions: ActivityAssignmentExceptionInput[];
    overrideFields: ActivityAssignmentOverrideField[];
    availableFrom: string | null;
    availableUntil: string | null;
    timeLimitMinutes: number | null;
    requireSafeExamBrowser: boolean;
    gradeChallengesEnabled: boolean;
    gradebookSettings: ActivityAssignmentGradebookSettings;
    contentPlacement: {
      parentId: string | null;
      titleSnapshot: string | null;
      isVisible: boolean;
      metadata: Record<string, unknown>;
    };
  }>;
};

export type StudentActivitySubmissionAudit = {
  submittedAttemptCount: number;
  deletedSubmissions: DeletedSubmissionAudit[];
};

export type CodingExerciseHiddenTest = {
  id: string;
  name: string;
  stdin: string;
  expectedOutput: string;
  testCode: string;
  outputMatchMode: "exact" | "contains_lines" | "regex";
  containsLinesOrderMatters: boolean;
  isEnabled: boolean;
  weight: number;
  orderIndex: number;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type CodingExerciseResponseInput = {
  sourceCode: string;
  blankAnswers?: Record<string, string>;
  blankTemplate?: string;
};

export type CodingExerciseReferenceSolution = {
  sourceCode: string;
  privateConfig: {
    rubricGenerationGuidance?: string;
    blankReferenceAnswers?: Record<string, string>;
    hiddenSupportCode: string;
    templateSource: string;
    templateVisibleLineNumbers: number[];
    templatePrefix: string;
    templateSuffix: string;
    aiFeedback: {
      enabled: boolean;
      gradingEnabled: boolean;
      testsEnabled?: boolean;
      instructions: string;
      testWeightPercent: number;
      aiWeightPercent: number;
      criteria: Array<{ id: string; title: string; description: string; weightPercent: number }>;
    };
  };
  validationSummary: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type CodingExerciseValidationReceipt = {
  validationSummary: Record<string, unknown>;
  expiresAt: string;
  signature: string;
};

export type CodingExerciseExecution = {
  id: string;
  activityId: string;
  userId: string;
  kind: "run" | "submit";
  status: "pending" | "completed" | "failed";
  languageKey: string;
  judge0LanguageId: number;
  sourceCode: string;
  files?: Array<{ id: string; name: string; sourceCode: string; blankTemplate?: string; studentTemplateSource?: string }>;
  judge0Token?: string | null;
  stdin: string;
  expectedOutput: string;
  stdout?: string | null;
  stderr?: string | null;
  compileOutput?: string | null;
  message?: string | null;
  timeSeconds?: string | null;
  memoryKb?: number | null;
  judge0StatusId?: number | null;
  judge0StatusLabel?: string | null;
  resultSummary: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type CodingExerciseAttemptHistory = {
  submission: CodingExerciseExecution;
  runs: CodingExerciseExecution[];
  aiFeedback: CodingExerciseAttemptAiFeedback | null;
};

export type CodingExerciseAttemptAiFeedback = {
  feedbackRef: string;
  feedbackVersion: number;
  feedbackHash: string;
  feedback: Record<string, unknown>;
};

export type CodingExerciseReviewAttempt = CodingExerciseExecution & {
  aiFeedback: CodingExerciseAttemptAiFeedback | null;
};

export type CodingExerciseAttemptAvailability = {
  attemptLimitMode?: string;
  gradesReleased?: boolean;
  maxAttempts: number | null;
  usedAttempts: number | null;
  attemptsRemaining: number | null;
  canStart: boolean;
  reason: string | null;
};

export type CodingExerciseSubmitResponse = {
  execution: CodingExerciseExecution;
  availability: CodingExerciseAttemptAvailability;
  aiFeedback: {
    feedbackRef: string;
    feedbackVersion: number;
    feedbackHash: string;
    feedback: Record<string, unknown>;
  } | null;
  aiFeedbackError: string | null;
};

export type WebDesignExerciseFile = {
  id: string;
  path: string;
  language: "html" | "css" | "javascript";
  starterCode: string;
  isEditable: boolean;
  orderIndex: number;
};

export type WebDesignExerciseTest = {
  id: string;
  name: string;
  kind: "sample" | "hidden";
  testCode: string;
  isEnabled: boolean;
  weight: number;
  orderIndex: number;
  metadata: Record<string, unknown>;
  validationSummary: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type WebDesignExerciseReferenceBundle = {
  files: WebDesignExerciseFile[];
  validationSummary: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type WebDesignExerciseTestResult = {
  id: string;
  testId: string | null;
  name: string;
  status: "pending" | "completed" | "failed";
  weight: number;
  score: number | null;
  message: string | null;
  durationMs: number | null;
  details: Record<string, unknown>;
  createdAt: string;
};

export type WebDesignExerciseSubmission = {
  id: string;
  activityId: string;
  userId: string;
  kind: "run" | "submit";
  status: "pending" | "completed" | "failed";
  files: WebDesignExerciseFile[];
  resultSummary: Record<string, unknown>;
  score: number | null;
  maxScore: number | null;
  message: string | null;
  createdAt: string;
  updatedAt: string;
  testResults: WebDesignExerciseTestResult[];
};

export type GradebookStatus = "all" | "missing" | "late" | "needs_grading" | "graded";

export type GradebookFilters = {
  groupId?: string;
  activityId?: string;
  status?: GradebookStatus;
  assessmentMode?: "summative";
  query?: string;
  conceptId?: string;
};

export type CourseGradebook = {
  filters: {
    groupId: string | null;
    activityId: string | null;
    status: GradebookStatus;
    assessmentMode?: "summative";
    query?: string;
    conceptId?: string;
  };
  groups: Array<{ id: string; title: string }>;
  activityGroups?: Array<{ id: string; title: string }>;
  activities: Array<{ id: string; title: string }>;
  concepts?: Array<{ id: string; title: string }>;
  items: CourseGradebookItemSummary[];
  rows: CourseGradebookRow[];
};

export type CourseGradebookSummary = {
  filters: CourseGradebook["filters"];
  groups: CourseGradebook["groups"];
  activities: CourseGradebook["activities"];
  concepts?: CourseGradebook["concepts"];
  overview: {
    activityCount: number;
    submissionCount: number;
    gradedCount: number;
    meanScore: number | null;
    meanMaxScore: number | null;
  };
  activitySummaries: CourseGradebookActivitySummary[];
};

export type CourseGradebookGroupSummary = {
  groupId: string;
  groupTitle: string;
  gradebookItemId: string;
  gradesReleased: boolean;
  assessmentMode: "formative" | "summative";
  studentCount: number;
  submissionCount: number;
  gradedCount: number;
  incompleteGradeCount: number;
  meanScore: number | null;
  meanMaxScore: number | null;
};

export type CourseGradebookActivitySummary = {
  activityId: string;
  activityTitle: string;
  activityTypeName: string;
  assessmentMode: "formative" | "summative";
  gradebookItemIds: string[];
  allGradesReleased: boolean;
  submissionCount: number;
  gradedCount: number;
  incompleteGradeCount: number;
  meanScore: number | null;
  meanMaxScore: number | null;
  groups: CourseGradebookGroupSummary[];
};

export type CourseGradebookItemSummary = {
  gradebookItemId: string;
  groupId: string;
  groupTitle: string;
  activityId: string;
  activityTitle: string;
  activityTypeKey: string;
  activityTypeName: string;
  assessmentMode: "formative" | "summative";
  gradesReleased: boolean;
  pointsPossible: number;
  studentCount: number;
  incompleteGradeCount: number;
  canReleaseGrades: boolean;
};

export type GradeCompletion = {
  status: "complete" | "partial" | "ungraded";
  completedComponentCount: number;
  requiredComponentCount: number;
};

export type CourseGradebookRow = {
  team?: { id: string; title: string } | null;
  evaluationFlags?: import("@cognelo/contracts").EvaluationFlag[];
  evaluationFlagReview?: import("@cognelo/contracts").EvaluationFlagReview;
  gradingReviews?: GradingReview[];
  gradingReviewRevision?: string | null;
  gradebookItemId: string;
  groupId: string;
  groupTitle: string;
  activityId: string;
  activityTitle: string;
  activityTypeKey: string;
  activityTypeName: string;
  supportsSubmissionContinuation?: boolean;
  assessmentMode: "formative" | "summative";
  gradesReleased: boolean;
  participantId: string;
  participantName: string;
  participantEmail: string;
  participantFirstName: string;
  participantLastName: string;
  externalId?: string | null;
  status: Exclude<GradebookStatus, "all">;
  score: number | null;
  maxScore: number;
  gradeUpdatedAt: string | null;
  gradeSource: "auto" | "manual" | "override" | "regrade" | null;
  canEditFinalOverride?: boolean;
  isPass: boolean | null;
  latePenaltyApplied: boolean;
  latePenaltyPercent: number | null;
  feedback: StudentGradeFeedback | null;
  gradeCompletion: GradeCompletion | null;
  selectedAttemptNumber: number | null;
  attemptCount: number;
  lateAttemptCount: number;
  submittedAttemptCount: number;
  needsGradingCount: number;
  attempts: Array<{
    id: string;
    attemptNumber: number;
    lifecycle: "started" | "submitted" | "graded" | "deleted";
    pluginAttemptRef: string | null;
    assessmentMode: "formative" | "summative";
    startedAt: string;
    submittedAt: string | null;
    gradedAt: string | null;
    isLate: boolean;
    lateBySeconds: number | null;
    durationSeconds: number | null;
  }>;
  deletedSubmissions: DeletedSubmissionAudit[];
};

export type CourseActivityInProgressAttempt = {
  participantId: string;
  groupId: string;
  attemptNumber: number;
  startedAt: string;
};

export type GradebookMutationGrade = {
  id: string;
  updatedAt: string;
  selectedAttemptId: string | null;
  normalizedScore: number;
  normalizedMaxScore: number;
  isPass: boolean | null;
  latePenaltyApplied: boolean;
  latePenaltyPercent: number | null;
  source: "override" | "regrade";
};

export type GradebookMutationAttempt = {
  id: string;
  attemptNumber: number;
  lifecycle: "started" | "submitted" | "graded" | "deleted";
  submittedAt: string | null;
  gradedAt: string | null;
  isLate: boolean;
  lateBySeconds: number | null;
  durationSeconds: number | null;
};

export type StudentReleasedGrades = {
  rows: StudentReleasedGradeRow[];
};

export type StudentReleasedGradeRow = {
  contentClosed?: boolean;
  gradebookItemId: string;
  activityId: string;
  activityTitle: string;
  activityTypeKey: string;
  activityTypeName: string;
  gradeKind: "final" | "latest";
  status: Exclude<GradebookStatus, "all">;
  score: number | null;
  maxScore: number;
  isPass: boolean | null;
  latePenaltyApplied: boolean;
  latePenaltyPercent: number | null;
  feedback: StudentGradeFeedback | null;
  selectedAttemptId: string | null;
  challengeAttemptId: string | null;
  gradeChallengeTarget: { feedbackRef: string; feedbackVersion: number } | null;
  gradeChallengesEnabled: boolean;
  selectedAttemptNumber: number | null;
  attemptCount: number;
  submittedAttemptCount: number;
  deletedSubmissions: DeletedSubmissionAudit[];
  availableFrom: string | null;
  availableUntil: string | null;
  gradedAt: string | null;
  gradingReport: Record<string, unknown> | null;
};

export type GradeChallenge = {
  id: string;
  courseId: string;
  groupId: string;
  activityId: string;
  gradebookItemId: string;
  participantId: string;
  attemptId: string;
  pluginKey: string;
  feedbackRef: string;
  feedbackVersion: number;
  explanation: string;
  status: "open" | "upheld" | "adjusted";
  teacherResponse: string | null;
  releasedGradeSnapshot: Record<string, unknown>;
  resultingGradeSnapshot: Record<string, unknown> | null;
  createdAt: string;
  resolvedAt: string | null;
  participantName?: string;
  participantEmail?: string;
  activityTitle?: string;
  groupTitle?: string;
  reviewActivityId?: string;
};

export type DeletedSubmissionAudit = {
  eventId: string;
  attemptId: string | null;
  attemptNumber: number | null;
  lifecycle: string | null;
  submittedAt: string | null;
  gradedAt: string | null;
  deletedAt: string;
  reason: string | null;
  actor: {
    id: string;
    name: string | null;
    email: string;
  } | null;
  pluginKey: string | null;
  pluginAttemptRef: string | null;
  metadata: Record<string, unknown>;
  gradeSnapshot: Record<string, unknown> | null;
};

export type StudentGradeFeedback = {
  kind: string;
  feedbackText?: string | null;
  details?: Record<string, unknown>;
};

export type TeacherAiFeedbackReview = {
  hasFinalOverride?: boolean;
  gradeScore?: number | null;
  gradebookGradingReviews?: GradingReview[];
  gradingReviews?: GradingReview[];
  gradingReviewRevision?: string | null;
  attemptId: string;
  gradeId: string | null;
  gradeUpdatedAt: string | null;
  gradesReleased: boolean;
  activityTypeKey: string;
  participant: {
    id: string;
    name: string;
    email: string;
  };
  feedback: Record<string, unknown>;
  submission: Record<string, unknown>;
};

export type AiGradingBatchSetup = {
  available: boolean;
  instructions: string | null;
  templates: Array<{
    attemptId: string;
    participantName: string;
    attemptNumber: number;
    questionCount?: number;
  }>;
};

export type CourseTestAttemptReview = {
  gradebookGradingReviews?: GradingReview[];
  gradingReviews?: GradingReview[];
  gradingReviewRevision?: string | null;
  id: string;
  feedbackText: string;
  updatedAt: string;
  readOnly: boolean;
  gradeUpdatedAt: string | null;
  grade: { score: number; maxScore: number; source: string; updatedAt: string } | null;
  attemptNumber: number;
  lifecycle: string;
  submittedAt: string | null;
  gradedAt: string | null;
  items: Array<{
    testItemId: string;
    activityId: string;
    activityTypeKey: string;
    title: string;
    pointsPossible: number;
    activity: Activity;
    itemAttempt: {
      gradingReviews?: GradingReview[];
      id: string;
      updatedAt: string;
      manuallyGraded: boolean;
      pluginAttemptRef?: string | null;
      lifecycle: string;
      rawScore: number | null;
      rawMaxScore: number | null;
      normalizedScore: number | null;
      normalizedMaxScore: number | null;
      state: Record<string, unknown>;
      feedback: Record<string, unknown>;
    };
  }>;
};

export type TestItemTeacherReview = {
  gradingReviews?: GradingReview[];
  testItemId: string;
  activityTypeKey: string;
  submission: Record<string, unknown> | null;
  feedback: Record<string, unknown> | null;
  feedbackHash: string | null;
  feedbackText: string;
  score: number | null;
  maxScore: number;
  manuallyGraded: boolean;
  updatedAt: string;
  gradesReleased: boolean;
  readOnly: boolean;
};

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export function apiAbsoluteUrl(path: string) {
  return `${API_URL}/api${path}`;
}

export class ApiError extends Error {
  code?: string;
  systemCode?: SystemErrorCode;
  details?: unknown;
  status?: number;

  constructor(message: string, options?: { code?: string; systemCode?: SystemErrorCode; details?: unknown; status?: number }) {
    super(message);
    this.name = "ApiError";
    this.code = options?.code;
    this.systemCode = options?.systemCode;
    this.details = options?.details;
    this.status = options?.status;
  }
}

function systemApiError(systemCode: SystemErrorCode, options?: { code?: string; status?: number }) {
  return new ApiError(currentSystemError(systemCode), { ...options, systemCode });
}

function responseApiError(error: Partial<ApiErrorBody["error"]> | undefined, status: number) {
  if (status >= 500 || isSystemErrorCode(error?.systemCode)) {
    const systemCode = isSystemErrorCode(error?.systemCode) ? error.systemCode : "SYS-001";
    return systemApiError(systemCode, { code: error?.code, status });
  }
  return new ApiError(localizedActivityIpError(error?.code) ?? error?.message ?? "Request failed.", { code: error?.code, details: error?.details, status });
}

export const API_UNAUTHORIZED_EVENT = "cognelo:api-unauthorized";

function notifyUnauthorized() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(API_UNAUTHORIZED_EVENT));
  }
}

type LiveChangeConfirmation = (canNotifyStudents: boolean) => Promise<string | null>;
let liveChangeConfirmation: LiveChangeConfirmation | null = null;
export function setLiveChangeConfirmation(handler: LiveChangeConfirmation | null) { liveChangeConfirmation = handler; }

async function requestAuthoring<T>(path: string, init?: RequestInit): Promise<T> {
  try { return await request<T>(path, init); }
  catch (error) {
    if (!(error instanceof ApiError) || error.code !== "ACTIVITY_SETTINGS_ACTIVE_STUDENTS" || !liveChangeConfirmation) throw error;
    const message = await liveChangeConfirmation((error.details as { canNotifyStudents?: boolean })?.canNotifyStudents === true);
    if (message === null) throw new ApiError("", { code: "ACTION_CANCELLED" });
    const result = await request<T>(path, { ...init, body: JSON.stringify({
      ...JSON.parse(typeof init?.body === "string" ? init.body : "{}"), confirmActiveStudents: true, studentMessage: message
    }) });
    // A plugin's coordinated public/private save shares the same teacher confirmation.
    if (result && typeof result === "object" && "activity" in result) {
      (result.activity as Activity & { liveChangeConfirmed?: boolean }).liveChangeConfirmed = true;
    }
    return result;
  }
}

async function request<T, Progress = TestRegradeProgress>(path: string, init?: RequestInit, onProgress?: (progress: Progress) => void): Promise<T> {
  assertStudentViewRequestIsSafe(path, init);
  const response = await fetch(`${API_URL}/api${path}`, {
    cache: "no-store",
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(init?.headers ?? {})
    }
  }).catch((error: unknown) => {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw systemApiError("SYS-007");
  });

  if (response.ok && response.headers.get("content-type")?.includes("application/x-ndjson")) {
    if (!response.body) throw new ApiError("The grading response was interrupted. Refresh the results before retrying.");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffered = "";
    try {
      while (true) {
        const { value, done } = await reader.read();
        buffered += decoder.decode(value, { stream: !done });
        const lines = buffered.split("\n");
        buffered = lines.pop() ?? "";
        if (done && buffered.trim()) lines.push(buffered);
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line);
          if (event.type === "progress") onProgress?.(event.progress);
          if (event.type === "result") return event.result as T;
          if (event.type === "error") {
            if (event.status === 401) notifyUnauthorized();
            throw responseApiError(event.error, event.status);
          }
        }
        if (done) throw new ApiError("The grading response was interrupted. Refresh the results before retrying.");
      }
    } finally { reader.releaseLock(); }
  }

  const body = await response.json().catch(() => {
    if (response.ok && response.status !== 204) throw systemApiError("SYS-008", { status: response.status });
    return {};
  });
  if (body?.activityContentClosed || body?.error?.code === "ACTIVITY_CONTENT_CLOSED") {
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(ACTIVITY_CONTENT_CLOSED_EVENT, { detail: { path } }));
    throw new ApiError("This activity is closed. Its questions and answers are no longer available.", { code: "ACTIVITY_CONTENT_CLOSED", status: 403 });
  }
  if (!response.ok) {
    if (response.status === 401 || body?.error?.code === "UNAUTHORIZED") {
      notifyUnauthorized();
    }
    throw responseApiError(body?.error, response.status);
  }
  return body as T;
}

function assertStudentViewRequestIsSafe(path: string, init?: RequestInit) {
  if (typeof window === "undefined" || !window.location?.pathname?.includes("/student-view")) return;
  const method = (init?.method ?? "GET").toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return;
  if (path.includes("/student-preview/")) return;
  throw new ApiError("Student view cannot call an endpoint that records changes.", {
    code: "STUDENT_PREVIEW_PERSISTENCE_BLOCKED",
    status: 409
  });
}

export function apiRequest<T, Progress = TestRegradeProgress>(path: string, init?: RequestInit, onProgress?: (progress: Progress) => void): Promise<T> {
  return request<T, Progress>(path, init, onProgress);
}

export const api = {
  activityContentAccess: (courseId: string, groupId: string, activityId: string, messaging?: "presence" | "history") => request<{ access: ActivityContentAccess; messaging?: LearnerActivityMessagingStatus | null; quitUrl?: string }>(`/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/content-access${messaging ? `?messaging=${messaging}` : ""}`),
  submittedSebExit: (courseId: string, groupId: string, activityId?: string) =>
    request<{ quitUrl: string | null }>(`/courses/${courseId}/groups/${groupId}/seb-exit${activityId ? `?activityId=${encodeURIComponent(activityId)}` : ""}`),
  sebStudentPassword: (courseId: string, activityId: string, participantId: string, signal: AbortSignal) =>
    request<{ password: string; revision: string }>(
      `/courses/${courseId}/activities/${activityId}/seb-passwords?participantId=${encodeURIComponent(participantId)}`, { signal }
    ),
  changeSebStudentPassword: (courseId: string, activityId: string, input: { participantId: string; revision: string; password?: string }) =>
    request<{ password: string; revision: string }>(`/courses/${courseId}/activities/${activityId}/seb-passwords`, {
      method: "PATCH", body: JSON.stringify(input)
    }),
  downloadSebPasswords: async (courseId: string, activityId: string, groupId: string | undefined, locale: string, signal: AbortSignal) => {
    const path = `/courses/${courseId}/activities/${activityId}/seb-passwords`;
    assertStudentViewRequestIsSafe(path, { method: "POST" });
    const response = await fetch(`${API_URL}/api${path}`, {
      method: "POST", credentials: "include", signal, cache: "no-store",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ groupId, locale })
    });
    if (!response.ok) {
      if (response.status === 401) notifyUnauthorized();
      const body = await response.json().catch(() => ({}));
      throw responseApiError(body.error, response.status);
    }
    return response.blob();
  },
  finalizeClosedActivityContent: (courseId: string, groupId: string, activityId: string) => request<{ access: ActivityContentAccess }>(`/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/content-access`, { method: "POST" }),
  applicationTime: () => request<{ timeZone: string; serverNow: string }>("/application-time"),
  applicationTimeSettings: () => request<ApplicationTimeSettingsDto>("/settings/time"),
  systemLogs: (filters: SystemLogQuery, signal?: AbortSignal) =>
    request<SystemLogPage>(`/settings/system-logs?${new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== undefined))}`, { signal }),
  systemLogDetails: (id: string, signal?: AbortSignal) =>
    request<{ details: string | null }>(`/settings/system-logs/${encodeURIComponent(id)}/details`, { signal }),
  studentCourseExportPolicy: () => request<StudentCourseExportPolicy>("/settings/course-exports"),
  updateStudentCourseExportPolicy: (input: StudentCourseExportPolicy) => request<StudentCourseExportPolicy>("/settings/course-exports", { method: "PUT", body: JSON.stringify(input) }),
  userProfilePolicy: () => request<UserProfilePolicy>("/settings/users"),
  updateUserProfilePolicy: (input: UserProfilePolicy) => request<UserProfilePolicy>("/settings/users", { method: "PUT", body: JSON.stringify(input) }),
  updateApplicationTimeSettings: (timeZone: string, allowCourseTimeZone?: boolean) => request<ApplicationTimeSettingsDto>("/settings/time", { method: "PUT", body: JSON.stringify({ timeZone, allowCourseTimeZone }) }),
  courseTimeSettings: (courseId: string) => request<CourseTimeSettingsDto>(`/courses/${courseId}/time`),
  updateCourseTimeSettings: (courseId: string, timeZone: string | null) => request<CourseTimeSettingsDto>(`/courses/${courseId}/time`, { method: "PUT", body: JSON.stringify({ timeZone }) }),
  login: (email: string, password: string) =>
    request<{ user: CurrentUser }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password })
    }),
  activateAccount: (input: ActivateAccountInput) =>
    request<{ user: CurrentUser }>("/auth/activate", {
      method: "POST",
      body: JSON.stringify(input)
    }),
  requestEmailVerification: (input: EmailVerificationRequest) =>
    request<{ required: boolean; sent: boolean; retryAfterSeconds: number; expiresInSeconds: number }>("/auth/email-verification/send", {
      method: "POST",
      body: JSON.stringify(input)
    }),
  verifyEmailAddress: (input: EmailVerificationCodeInput) =>
    request<{ verified: true }>("/auth/email-verification/verify", {
      method: "POST",
      body: JSON.stringify(input)
    }),
  logout: () => request<{ ok: true }>("/auth/logout", { method: "POST" }),
  me: () => request<{ user: CurrentUser }>("/users/me"),
  updateMyProfile: (input: UserProfileUpdate) =>
    request<{ user: CurrentUser }>("/users/me", {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  changeMyPassword: (input: UserPasswordChange) =>
    request<{ ok: true }>("/users/me/password", {
      method: "PUT",
      body: JSON.stringify(input)
    }),
  users: (filters: AdminUserFilters = {}, pagination: { page?: number; pageSize?: number } = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value); });
    if (pagination.page) params.set("page", String(pagination.page));
    if (pagination.pageSize) params.set("pageSize", String(pagination.pageSize));
    return request<{ users: AdminUser[]; roles: AdminRole[]; pagination: Pagination }>(`/users${params.size ? `?${params.toString()}` : ""}`);
  },
  createUser: (input: AdminUserCreate) =>
    request<{ user: AdminUser }>("/users", { method: "POST", body: JSON.stringify(input) }),
  updateUser: (userId: string, input: AdminUserUpdate) =>
    request<{ user: AdminUser }>(`/users/${userId}`, { method: "PATCH", body: JSON.stringify(input) }),
  confirmUserEmail: (userId: string) =>
    request<{ user: AdminUser }>(`/users/${userId}/email-verification`, { method: "PUT" }),
  resetUserPassword: (userId: string, input: AdminUserPasswordReset) =>
    request<{ ok: true }>(`/users/${userId}/password`, { method: "PUT", body: JSON.stringify(input) }),
  aiAgentConnections: () => request<{ connections: AiAgentConnection[]; preferences: AiAgentPreferences }>("/ai-agents"),
  updateAiAgentPreferences: (input: AiAgentPreferences) =>
    request<{ preferences: AiAgentPreferences }>("/ai-agents/preferences", {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  createAiAgentConnection: (input: AiAgentConnectionInput) =>
    request<{ connection: AiAgentConnection }>("/ai-agents", {
      method: "POST",
      body: JSON.stringify(input)
    }),
  updateAiAgentConnection: (connectionId: string, input: AiAgentConnectionUpdate) =>
    request<{ connection: AiAgentConnection }>(`/ai-agents/${connectionId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  deleteAiAgentConnection: (connectionId: string) =>
    request<{ ok: true }>(`/ai-agents/${connectionId}`, {
      method: "DELETE"
    }),
  emailDeliveryConfiguration: () =>
    request<{ configuration: EmailDeliveryConfiguration }>("/settings/email"),
  updateEmailDeliveryConfiguration: (input: EmailDeliveryConfigurationInput) =>
    request<{ configuration: EmailDeliveryConfiguration }>("/settings/email", {
      method: "PUT",
      body: JSON.stringify(input)
    }),
  sendEmailDeliveryTest: (input: EmailTestInput) =>
    request<{ ok: true }>("/settings/email/test", {
      method: "POST",
      body: JSON.stringify(input)
    }),
  executionRunnerConfigurations: () =>
    request<{ configurations: ExecutionRunnerConfiguration[] }>("/settings/runners"),
  updateExecutionRunnerConfiguration: (runnerType: ExecutionRunnerType, input: ExecutionRunnerConfigurationInput) =>
    request<{ configuration: ExecutionRunnerConfiguration }>(`/settings/runners/${runnerType}`, {
      method: "PUT",
      body: JSON.stringify(input)
    }),
  testExecutionRunnerConnection: (runnerType: ExecutionRunnerType) =>
    request<{ ok: boolean; capabilities: ExecutionRunnerCapabilityResult[] }>(`/settings/runners/${runnerType}/test`, { method: "POST" }),
  mediaMaintenanceOverview: () =>
    request<{ overview: MediaMaintenanceOverview }>("/maintenance/media"),
  runMediaMaintenance: () =>
    request<{ cleanup: MediaGarbageCollectionResult; overview: MediaMaintenanceOverview }>("/maintenance/media", {
      method: "POST"
    }),
  activityPlugins: () => request<{ plugins: ActivityPluginInstallation[] }>("/plugins"),
  updateActivityPlugin: (pluginKey: string, input: ActivityPluginInstallationUpdate) =>
    request<{ plugin: ActivityPluginInstallation }>(`/plugins/${pluginKey}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  contentTypePlugins: () => request<{ plugins: ContentTypePluginInstallation[] }>("/content-type-plugins"),
  updateContentTypePlugin: (pluginKey: string, input: ContentTypePluginInstallationUpdate) =>
    request<{ plugin: ContentTypePluginInstallation }>(`/content-type-plugins/${pluginKey}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  subjects: () => request<{ subjects: Subject[] }>("/subjects"),
  subjectOptions: () => request<{ subjects: SubjectOption[] }>("/subjects?view=options"),
  deleteSubject: (subjectId: string) => request<{ ok: true }>(`/subjects/${subjectId}`, { method: "DELETE" }),
  subject: (subjectId: string) => request<{ subject: Subject }>(`/subjects/${subjectId}`),
  createSubject: (input: SubjectInput) =>
    request<{ subject: Subject }>("/subjects", {
      method: "POST",
      body: JSON.stringify(input)
    }),
  updateSubject: (subjectId: string, input: SubjectUpdate) =>
    request<{ subject: Subject }>(`/subjects/${subjectId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  createSubjectKnowledgeConcept: (subjectId: string, input: SubjectKnowledgeConceptInput) =>
    request<{ concept: SubjectKnowledgeConcept }>(`/subjects/${subjectId}/concepts`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  updateSubjectKnowledgeConcept: (subjectId: string, conceptId: string, input: SubjectKnowledgeConceptUpdate) =>
    request<{ concept: SubjectKnowledgeConcept }>(`/subjects/${subjectId}/concepts/${conceptId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  deleteSubjectKnowledgeConcept: (subjectId: string, conceptId: string) =>
    request<{ ok: true; impact: ConceptDeletionImpact }>(`/subjects/${subjectId}/concepts/${conceptId}`, { method: "DELETE" }),
  subjectKnowledgeConceptDeletionImpact: (subjectId: string, conceptId: string) =>
    request<{ impact: ConceptDeletionImpact }>(`/subjects/${subjectId}/concepts/${conceptId}`),
  subjectKnowledgeSkillDeletionImpact: (subjectId: string, conceptId: string, skillId: string) =>
    request<{ impact: SkillDeletionImpact }>(`/subjects/${subjectId}/concepts/${conceptId}/skills/${skillId}`),
  deleteSubjectKnowledgeSkill: (subjectId: string, conceptId: string, skillId: string, input: { mode: "remove" } | { mode: "replace"; replacementSkillId: string }) =>
    request<{ ok: true; impact: SkillDeletionImpact }>(`/subjects/${subjectId}/concepts/${conceptId}/skills/${skillId}`, {
      method: "DELETE",
      body: JSON.stringify(input)
    }),
  subjectKnowledgeMisconceptionDeletionImpact: (subjectId: string, conceptId: string, misconceptionId: string) =>
    request<{ impact: MisconceptionDeletionImpact }>(`/subjects/${subjectId}/concepts/${conceptId}/misconceptions/${misconceptionId}`),
  deleteSubjectKnowledgeMisconception: (subjectId: string, conceptId: string, misconceptionId: string, input: { mode: "remove" } | { mode: "replace"; replacementMisconceptionId: string }) =>
    request<{ ok: true; impact: MisconceptionDeletionImpact }>(`/subjects/${subjectId}/concepts/${conceptId}/misconceptions/${misconceptionId}`, {
      method: "DELETE",
      body: JSON.stringify(input)
    }),
  createSubjectKnowledgePrerequisite: (subjectId: string, input: SubjectKnowledgePrerequisiteInput) =>
    request<{ prerequisite: SubjectKnowledgePrerequisite }>(`/subjects/${subjectId}/prerequisites`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  deleteSubjectKnowledgePrerequisite: (subjectId: string, prerequisiteId: string) =>
    request<{ ok: true }>(`/subjects/${subjectId}/prerequisites/${prerequisiteId}`, { method: "DELETE" }),
  generateSubjectKnowledgeGraph: (subjectId: string, input: SubjectKnowledgeGraphGenerationInput) =>
    request<{ concepts: SubjectKnowledgeConcept[]; prerequisites: SubjectKnowledgePrerequisite[] }>(
      `/subjects/${subjectId}/knowledge-graph/generate`,
      { method: "POST", body: JSON.stringify(input) }
    ),
  activityBanks: (subjectId?: string) =>
    request<{ activityBanks: ActivityBank[] }>(`/activity-banks${subjectId ? `?subjectId=${encodeURIComponent(subjectId)}` : ""}`),
  activityBank: (activityBankId: string) => request<{ activityBank: ActivityBank }>(`/activity-banks/${activityBankId}`),
  myBankAccess: (bankId: string, signal: AbortSignal) =>
    request<{ permissions: Pick<ActivityBank, "ownerId" | "isOwner" | "canRead" | "canManage" | "canCreate" | "canDelete" | "canEdit"> }>(
      `/activity-banks/${bankId}/access?self=1`, { signal }
    ),
  bankAccess: (bankId: string) => request<{ grants: BankGrant[]; collaboratorCount: number }>(`/activity-banks/${bankId}/access`),
  bankCollaborators: (bankId: string, query: string, signal: AbortSignal) =>
    request<{ users: BankCollaborator[] }>(`/activity-banks/${bankId}/access?q=${encodeURIComponent(query)}`, { signal }),
  changeBankAccess: (bankId: string, input: ActivityBankAccessChange) =>
    request<{ grants: BankGrant[]; collaboratorCount: number }>(`/activity-banks/${bankId}/access`, { method: "PUT", body: JSON.stringify(input) }),
  bankEvents: (bankId: string, cursor = "") =>
    request<{ events: BankEvent[] }>(`/activity-banks/${bankId}/access?history=1&cursor=${encodeURIComponent(cursor)}`),
  createActivityBank: (input: ActivityBankInput) =>
    request<{ activityBank: ActivityBank }>("/activity-banks", {
      method: "POST",
      body: JSON.stringify(input)
    }),
  updateActivityBank: (activityBankId: string, input: ActivityBankUpdate) =>
    request<{ activityBank: ActivityBank }>(`/activity-banks/${activityBankId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  deleteActivityBank: (activityBankId: string, input: { action: "move" | "delete"; targetActivityBankId?: string; force?: boolean }) =>
    request<{ ok: true; activityCount: number }>(`/activity-banks/${activityBankId}`, {
      method: "DELETE",
      body: JSON.stringify(input)
    }),
  bankActivities: (activityBankId: string) =>
    request<{ activities: BankActivity[] }>(`/activity-banks/${activityBankId}/activities`),
  bankActivity: (activityBankId: string, bankActivityId: string) =>
    request<{ activity: BankActivity }>(`/activity-banks/${activityBankId}/activities/${bankActivityId}`),
  createBankActivity: (activityBankId: string, input: BankActivityInput) =>
    request<{ activity: BankActivity }>(`/activity-banks/${activityBankId}/activities`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  createBankTest: (activityBankId: string, input: {
    title: string;
    description?: string;
    lifecycle?: "draft" | "published" | "paused" | "archived";
    settings?: Partial<CourseTestSettings>;
    position?: number;
    folderId?: string | null;
  }) => request<{ test: BankTest }>(`/activity-banks/${activityBankId}/tests`, {
    method: "POST",
    body: JSON.stringify(input)
  }),
  bankTest: (activityBankId: string, bankActivityId: string) =>
    request<{ test: BankTest }>(`/activity-banks/${activityBankId}/activities/${bankActivityId}/test`),
  bankContentTypes: (bankId: string) =>
    request<{ contentTypes: ContentTypeDefinition[]; activeContentTypes?: ContentTypeDefinition[] }>(`/activity-banks/${bankId}/content-types`),
  uploadTestMaterialFile: (scope: "course" | "bank", ownerId: string, activityId: string, contentTypeKey: string, file: File) => {
    const body = new FormData();
    body.append("file", file);
    const owner = scope === "course" ? "courses" : "activity-banks";
    return request<{ metadata: Record<string, unknown> }>(`/${owner}/${ownerId}/activities/${activityId}/test/material-files?contentTypeKey=${encodeURIComponent(contentTypeKey)}`, { method: "POST", body });
  },
  testAiGradingInstructions: (scope: "course" | "bank", ownerId: string, activityId: string, signal?: AbortSignal) =>
    request<TestAiGradingInstructions>(`${scope === "course" ? `/courses/${ownerId}` : `/activity-banks/${ownerId}`}/activities/${activityId}/test/ai-grading-instructions`, { signal }),
  replaceTestAiGradingInstructions: (scope: "course" | "bank", ownerId: string, activityId: string, input: { instructions: string; expectedRevision: string }) =>
    requestAuthoring<{ updatedCount: number }>(`${scope === "course" ? `/courses/${ownerId}` : `/activity-banks/${ownerId}`}/activities/${activityId}/test/ai-grading-instructions`, {
      method: "PUT", body: JSON.stringify(input)
    }),
  updateBankTest: (activityBankId: string, bankActivityId: string, input: {
    expectedLayout?: TestLayoutElement[];
    title?: string;
    description?: string;
    lifecycle?: "draft" | "published" | "paused" | "archived";
    settings?: Partial<CourseTestSettings>;
  }) => request<{ test: BankTest }>(`/activity-banks/${activityBankId}/activities/${bankActivityId}/test`, {
    method: "PATCH",
    body: JSON.stringify(input)
  }),
  createBankTestItem: (activityBankId: string, bankActivityId: string, input: Record<string, unknown>) =>
    request<{ item: BankTestItem }>(`/activity-banks/${activityBankId}/activities/${bankActivityId}/test/items`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  updateBankTestItem: (activityBankId: string, bankActivityId: string, itemId: string, input: Partial<Pick<BankTestItem, "position" | "pointsPossible" | "isRequired" | "metadata">>) =>
    request<{ item: BankTestItem }>(`/activity-banks/${activityBankId}/activities/${bankActivityId}/test/items/${itemId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  deleteBankTestItem: (activityBankId: string, bankActivityId: string, itemId: string) =>
    request<{ ok: true }>(`/activity-banks/${activityBankId}/activities/${bankActivityId}/test/items/${itemId}`, { method: "DELETE" }),
  createActivityBankFolder: (activityBankId: string, input: { title: string; parentId?: string | null; position?: number }) =>
    request<{ folder: ActivityBankFolder }>(`/activity-banks/${activityBankId}/folders`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  updateActivityBankFolder: (activityBankId: string, folderId: string, input: { title?: string; parentId?: string | null; position?: number }) =>
    request<{ folder: ActivityBankFolder }>(`/activity-banks/${activityBankId}/folders/${folderId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  deleteActivityBankFolder: (activityBankId: string, folderId: string) =>
    request<{ ok: true; activityCount: number }>(`/activity-banks/${activityBankId}/folders/${folderId}`, { method: "DELETE" }),
  updateBankActivityPlacement: (activityBankId: string, bankActivityId: string, input: { folderId?: string | null; position?: number }) =>
    request<{ activity: BankActivity }>(`/activity-banks/${activityBankId}/activities/${bankActivityId}/placement`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  updateBankActivity: (activityBankId: string, bankActivityId: string, input: BankActivityUpdate) =>
    request<{ activity: BankActivity }>(`/activity-banks/${activityBankId}/activities/${bankActivityId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  compareBankActivityVersions: (activityBankId: string, bankActivityId: string, fromVersionId: string, toVersionId: string) =>
    request<{ diff: ActivityVersionDiff }>(`/activity-banks/${activityBankId}/activities/${bankActivityId}/versions/diff?${new URLSearchParams({ fromVersionId, toVersionId })}`),
  duplicateBankActivity: (activityBankId: string, bankActivityId: string, title: string) =>
    request<{ activity: BankActivity }>(`/activity-banks/${activityBankId}/activities/${bankActivityId}/duplicate`, {
      method: "POST",
      body: JSON.stringify({ title })
    }),
  createBankActivityVariation: (
    activityBankId: string,
    bankActivityId: string,
    input: { title: string; instructions: string; locale: "en" | "fr" | "zh" | "ar" }
  ) =>
    request<{ job: ActivityVariationJob }>(`/activity-banks/${activityBankId}/activities/${bankActivityId}/variation`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  bankActivityVariationJob: (activityBankId: string, bankActivityId: string, jobId: string) =>
    request<{ job: ActivityVariationJob }>(
      `/activity-banks/${activityBankId}/activities/${bankActivityId}/variation?${new URLSearchParams({ jobId })}`
    ),
  moveBankActivity: (activityBankId: string, bankActivityId: string, targetActivityBankId: string) =>
    request<{ activity: BankActivity }>(`/activity-banks/${activityBankId}/activities/${bankActivityId}/move`, {
      method: "POST",
      body: JSON.stringify({ targetActivityBankId })
    }),
  deleteBankActivity: (activityBankId: string, bankActivityId: string, input?: { force?: boolean }) =>
    request<{ ok: true; courseCount: number }>(`/activity-banks/${activityBankId}/activities/${bankActivityId}`, {
      method: "DELETE",
      body: JSON.stringify(input ?? {})
    }),
  courses: () => request<{ courses: Course[] }>("/courses"),
  course: (courseId: string) => request<{ course: Course }>(`/courses/${courseId}`),
  addCourseMembership: (courseId: string, input: { userId: string; role: "owner" | "teacher" }) =>
    request<{ membership: CourseMembership }>(`/courses/${courseId}/memberships`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  removeCourseMembership: (courseId: string, membershipId: string) =>
    request<{ ok: true }>(`/courses/${courseId}/memberships/${membershipId}`, { method: "DELETE" }),
  courseGradebook: (courseId: string, filters?: GradebookFilters) => {
    const params = new URLSearchParams();
    if (filters?.assessmentMode) params.set("assessmentMode", filters.assessmentMode);
    if (filters?.query) params.set("query", filters.query);
    if (filters?.conceptId) params.set("conceptId", filters.conceptId);
    if (filters?.groupId) {
      params.set("groupId", filters.groupId);
    }
    if (filters?.activityId) {
      params.set("activityId", filters.activityId);
    }
    if (filters?.status && filters.status !== "all") {
      params.set("status", filters.status);
    }
    const query = params.toString();
    return request<{ gradebook: CourseGradebook }>(`/courses/${courseId}/gradebook${query ? `?${query}` : ""}`);
  },
  courseGradebookSummary: (courseId: string, filters?: GradebookFilters) => {
    const params = new URLSearchParams({ view: "summary" });
    if (filters?.query) params.set("query", filters.query);
    if (filters?.conceptId) params.set("conceptId", filters.conceptId);
    if (filters?.groupId) {
      params.set("groupId", filters.groupId);
    }
    if (filters?.activityId) {
      params.set("activityId", filters.activityId);
    }
    if (filters?.status && filters.status !== "all") {
      params.set("status", filters.status);
    }
    return request<{ gradebook: CourseGradebookSummary }>(`/courses/${courseId}/gradebook?${params.toString()}`);
  },
  courseActivityInProgressAttempts: (courseId: string, activityId: string, groupId?: string) => {
    const params = new URLSearchParams({ view: "in-progress-attempts", activityId });
    if (groupId) {
      params.set("groupId", groupId);
    }
    return request<{ attempts: CourseActivityInProgressAttempt[] }>(`/courses/${courseId}/gradebook?${params.toString()}`);
  },
  courseActivityProgress: (courseId: string, activityId: string, groupId?: string) => {
    const params = new URLSearchParams({ view: "in-progress-attempts", activityId, includeProgress: "1" });
    if (groupId) params.set("groupId", groupId);
    return request<{ attempts: CourseActivityInProgressAttempt[]; progress: ActivityStudentProgress[]; ipFlagsRevision?: string }>(`/courses/${courseId}/gradebook?${params}`);
  },
  gradebookPluginActions: (courseId: string, activityId: string, groupId?: string, signal?: AbortSignal) => request<{ actions: GradebookPluginAction[] }>(`/courses/${courseId}/gradebook/activities/${activityId}/plugin-actions${groupId ? `?groupId=${encodeURIComponent(groupId)}` : ""}`, { signal }),
  activityLogs: (courseId: string, activityId: string, groupId?: string, cursor?: ActivityLogCursor, signal?: AbortSignal) => {
    const params = new URLSearchParams();
    if (groupId) params.set("groupId", groupId);
    if (cursor) params.set("cursor", JSON.stringify(cursor));
    return request<ActivityLogPage>(`/courses/${courseId}/gradebook/activities/${activityId}/logs?${params}`, { signal });
  },
  inspectActivityWork: (courseId: string, activityId: string, groupId: string, participantId: string, testItemId?: string, signal?: AbortSignal) => {
    const params = new URLSearchParams({ groupId, participantId }); if (testItemId) params.set("testItemId", testItemId);
    return request<WorkInspection>(`/courses/${courseId}/gradebook/activities/${activityId}/work-in-progress?${params}`, { signal });
  },
  inspectActivityWorkFile: (courseId: string, activityId: string, groupId: string, participantId: string, file: string, signal?: AbortSignal) =>
    request<WorkInspectionFile>(`/courses/${courseId}/gradebook/activities/${activityId}/work-in-progress?${new URLSearchParams({ groupId, participantId, file })}`, { signal }),
  activityClassAssessmentOverview: (courseId: string, activityId: string, groupId?: string) =>
    request<{ assessment: ActivityClassAssessmentOverview | null }>(`/courses/${courseId}/gradebook/activities/${activityId}/overview${groupId ? `?groupId=${encodeURIComponent(groupId)}` : ""}`),
  activityStudentActions: (courseId: string, activityId: string, groupId?: string, signal?: AbortSignal) => request<ActivityStudentActionList>(`/courses/${courseId}/gradebook/activities/${activityId}/student-actions${groupId ? `?groupId=${encodeURIComponent(groupId)}` : ""}`, { signal }),
  activityBatchActions: (courseId: string, activityId: string, groupId?: string, signal?: AbortSignal) => request<ActivityBatchActionList>(`/courses/${courseId}/gradebook/activities/${activityId}/activity-actions${groupId ? `?groupId=${encodeURIComponent(groupId)}` : ""}`, { signal }),
  executeActivityBatchAction: (courseId: string, activityId: string, input: { actionId: string; reason: string; revision: string; operationId: string; groupId?: string }) => request<{ completed: boolean; affectedCount: number }>(`/courses/${courseId}/gradebook/activities/${activityId}/activity-actions`, { method: "POST", body: JSON.stringify(input) }),
  executeActivityStudentAction: (courseId: string, activityId: string, input: { actionId: string; targetId: string; participantId: string; groupId: string; reason: string }) => request<{ completed: boolean }>(`/courses/${courseId}/gradebook/activities/${activityId}/student-actions`, { method: "POST", body: JSON.stringify(input) }),
  downloadGradebookPluginAction: async (courseId: string, activityId: string, input: { actionId: string; groupId?: string; participantId?: string }, signal: AbortSignal) => {
    const path = `/courses/${courseId}/gradebook/activities/${activityId}/plugin-actions`;
    assertStudentViewRequestIsSafe(path, { method: "POST" });
    const response = await fetch(`${API_URL}/api${path}`, { method: "POST", signal, credentials: "include", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
    if (!response.ok) {
      if (response.status === 401) notifyUnauthorized();
      const body = await response.json().catch(() => ({}));
      throw new ApiError(body.error?.message ?? "Download failed.", { ...body.error, status: response.status });
    }
    const disposition = response.headers.get("Content-Disposition") ?? "";
    const encodedName = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
    let fileName = /filename="([^"]+)"/i.exec(disposition)?.[1] ?? "download";
    if (encodedName) { try { fileName = decodeURIComponent(encodedName); } catch { /* Preserve the ordinary filename when an external provider has a malformed filename*. */ } }
    return { blob: await response.blob(), fileName };
  },
  answerExportStudents: (courseId: string, activityId: string, groupId?: string, teamId?: string) => {
    const query = new URLSearchParams();
    if (groupId) query.set("groupId", groupId);
    if (teamId) query.set("teamId", teamId);
    return request<{ students: AnswerExportStudent[] }>(`/courses/${courseId}/gradebook/activities/${activityId}/answers-export${query.size ? `?${query}` : ""}`);
  },
  downloadGradingReport: async (courseId: string, groupId: string, activityId: string,
    input: { locale: string; participantId?: string; attemptId?: string; submissionId?: string }, signal: AbortSignal) => {
    const path = `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/grading-report`;
    assertStudentViewRequestIsSafe(path, { method: "POST" });
    const response = await fetch(`${API_URL}/api${path}`, { method: "POST", signal, credentials: "include", cache: "no-store",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
    if (!response.ok) {
      if (response.status === 401) notifyUnauthorized();
      const body = await response.json().catch(() => ({}));
      throw responseApiError(body.error, response.status);
    }
    const encoded = /filename\*=UTF-8''([^;]+)/i.exec(response.headers.get("Content-Disposition") ?? "")?.[1];
    return { blob: await response.blob(), fileName: encoded ? decodeURIComponent(encoded) : "grading-report.pdf" };
  },
  exportStudentCourse: async (courseId: string, locale: string, signal: AbortSignal) => {
    const path = `/courses/${courseId}/student-export`;
    assertStudentViewRequestIsSafe(path, { method: "POST" });
    const response = await fetch(`${API_URL}/api${path}`, { method: "POST", signal, credentials: "include", cache: "no-store",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ locale }) }).catch((error: unknown) => {
        if (error instanceof Error && error.name === "AbortError") throw error;
        throw systemApiError("SYS-007");
      });
    if (!response.ok) {
      if (response.status === 401) notifyUnauthorized();
      const body = await response.json().catch(() => ({}));
      throw responseApiError(body.error, response.status);
    }
    const encoded = /filename\*=UTF-8''([^;]+)/i.exec(response.headers.get("Content-Disposition") ?? "")?.[1];
    let fileName = "course.zip";
    if (encoded) { try { fileName = decodeURIComponent(encoded); } catch { /* Retain the safe fallback. */ } }
    return { blob: await response.blob(), fileName };
  },
  exportActivityAnswers: async (courseId: string, activityId: string, input: AnswerExportRequest) => {
    const path = `/courses/${courseId}/gradebook/activities/${activityId}/answers-export`;
    assertStudentViewRequestIsSafe(path, { method: "POST" });
    const response = await fetch(`${API_URL}/api${path}`, { method: "POST", credentials: "include", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
    if (!response.ok) {
      if (response.status === 401) notifyUnauthorized();
      const body = await response.json().catch(() => ({}));
      throw new ApiError(body.error?.message ?? "Export failed.", { ...body.error, status: response.status });
    }
    return { blob: await response.blob(), fileName: decodeURIComponent(/filename\*=UTF-8''([^;]+)/i.exec(response.headers.get("Content-Disposition") ?? "")?.[1] ?? `answers.${input.format}`) };
  },
  activityMessagingStatus: (courseId: string, activityId: string, groupId?: string) =>
    request<{ messaging: ActivityMessagingStatus }>(`/courses/${courseId}/gradebook/activities/${activityId}/messages?${new URLSearchParams({ summary: "1", ...(groupId ? { groupId } : {}) })}`),
  activityMessagingOverview: (courseId: string, activityId: string, groupId?: string, before?: string) => {
    const params = new URLSearchParams();
    if (groupId) params.set("groupId", groupId);
    if (before) params.set("before", before);
    const query = params.size ? `?${params.toString()}` : "";
    return request<{ messaging: ActivityMessagingOverview }>(
      `/courses/${courseId}/gradebook/activities/${activityId}/messages${query}`
    );
  },
  deleteActivityMessage: (courseId: string, activityId: string, input: ActivityMessageDeletionInput) =>
    request<ActivityMessageDeletion>(`/courses/${courseId}/gradebook/activities/${activityId}/messages`, { method: "DELETE", body: JSON.stringify(input) }),
  sendActivityBroadcast: (courseId: string, activityId: string, body: string, groupId?: string) => {
    const params = new URLSearchParams();
    if (groupId) params.set("groupId", groupId);
    const query = params.size ? `?${params.toString()}` : "";
    return request<{ broadcast: ActivityBroadcast }>(
      `/courses/${courseId}/gradebook/activities/${activityId}/messages${query}`,
      { method: "POST", body: JSON.stringify({ body }) }
    );
  },
  staffActivityConversation: (courseId: string, activityId: string, participantId: string, options: { before?: string; attemptId?: string } = {}) =>
    request<{ conversation: StaffActivityConversation }>(`/courses/${courseId}/gradebook/activities/${activityId}/messages/conversations/${participantId}?${new URLSearchParams({ ...(options.before ? { before: options.before } : {}), ...(options.attemptId ? { attemptId: options.attemptId } : {}) })}`),
  sendStaffActivityReply: (courseId: string, activityId: string, participantId: string, body: string) =>
    request<{ sent: boolean }>(`/courses/${courseId}/gradebook/activities/${activityId}/messages/conversations/${participantId}`, { method: "POST", body: JSON.stringify({ body }) }),
  markStaffActivityConversationRead: (courseId: string, activityId: string, participantId: string, lastMessageId: string, attemptId?: string) =>
    request<{ readAt: string }>(`/courses/${courseId}/gradebook/activities/${activityId}/messages/conversations/${participantId}`, { method: "PATCH", body: JSON.stringify({ lastMessageId, attemptId }) }),
  sendLearnerActivityMessage: (courseId: string, groupId: string, activityId: string, body: string, testItem?: ActivityMessageTestItemInput) =>
    request<{ sent: boolean }>(`/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/messages`, { method: "POST", body: JSON.stringify({ body, testItem }) }),
  courseGradebookCsvUrl: (courseId: string, filters?: GradebookFilters) => {
    const params = new URLSearchParams({ format: "csv" });
    if (filters?.assessmentMode) params.set("assessmentMode", filters.assessmentMode);
    if (filters?.query) params.set("query", filters.query);
    if (filters?.conceptId) params.set("conceptId", filters.conceptId);
    if (filters?.groupId) {
      params.set("groupId", filters.groupId);
    }
    if (filters?.activityId) {
      params.set("activityId", filters.activityId);
    }
    if (filters?.status && filters.status !== "all") {
      params.set("status", filters.status);
    }
    return `${API_URL}/api/courses/${courseId}/gradebook?${params.toString()}`;
  },
  courseActivityGradeExportUrl: (
    courseId: string,
    activityId: string,
    options: { format: "csv" | "xlsx"; fileName: string; groupId?: string }
  ) => {
    const params = new URLSearchParams({ format: options.format, fileName: options.fileName });
    if (options.groupId) {
      params.set("groupId", options.groupId);
    }
    return `${API_URL}/api/courses/${courseId}/gradebook/activities/${activityId}/export?${params.toString()}`;
  },
  setGradebookItemRelease: (courseId: string, gradebookItemId: string, input: { released: boolean }) =>
    request<{ gradebookItem: { id: string; gradesReleased: boolean } }>(
      `/courses/${courseId}/gradebook/items/${gradebookItemId}/release`,
      {
        method: "PATCH",
        body: JSON.stringify(input)
      }
    ),
  finalOverridePreview: (courseId: string, itemId: string, participantId: string, signal?: AbortSignal) =>
    request<FinalOverridePreview>(`/courses/${courseId}/gradebook/items/${itemId}/participants/${participantId}/final-override`, { signal }),
  changeFinalOverride: (courseId: string, itemId: string, participantId: string, decision: FinalOverrideDecision) =>
    request<{ score: number; updatedAt: string; source: string }>(`/courses/${courseId}/gradebook/items/${itemId}/participants/${participantId}/final-override`,
      { method: "PATCH", body: JSON.stringify(decision) }),
  overrideGradebookGrade: (
    courseId: string,
    gradebookItemId: string,
    participantId: string,
    input: {
      score: number;
      maxScore?: number;
      isPass?: boolean | null;
      reason?: string | null;
      feedbackText?: string | null;
      expectedGradeUpdatedAt: string | null;
      expectedGradingReviewRevision?: string | null;
    }
  ) =>
    request<{ grade: GradebookMutationGrade }>(
      `/courses/${courseId}/gradebook/items/${gradebookItemId}/participants/${participantId}/override`,
      {
        method: "PATCH",
        body: JSON.stringify(input)
      }
    ),
  regradeActivityAttempt: (courseId: string, attemptId: string, input?: { reason?: string | null; teamScope?: GradingTeamScope }, onProgress?: (progress: TestRegradeProgress) => void, signal?: AbortSignal) =>
    request<{ result: { attempt: GradebookMutationAttempt; grade: GradebookMutationGrade } | null; deferred?: string; componentSaved?: boolean; items?: TestRegradeItemResult[] }>(
      `/courses/${courseId}/gradebook/attempts/${attemptId}/regrade`,
      {
        method: "POST", signal,
        ...(onProgress ? { headers: { Accept: "application/x-ndjson" } } : {}),
        body: JSON.stringify(input ?? {})
      }, onProgress
    ),
  prepareActivityAiGradingBatch: (courseId: string, activityId: string, attemptIds: string[], signal?: AbortSignal) =>
    request<AiGradingBatchSetup>(`/courses/${courseId}/gradebook/activities/${activityId}/ai-grading-batch`, {
      method: "POST",
      body: JSON.stringify({ attemptIds }), signal
    }),
  updateActivityAiGradingInstructions: (courseId: string, activityId: string, attemptId: string, instructions: string) =>
    request<{ updated: true }>(`/courses/${courseId}/gradebook/activities/${activityId}/ai-grading-batch`, {
      method: "PATCH",
      body: JSON.stringify({ attemptId, instructions })
    }),
  evaluationFlagReview: (courseId: string, attemptId: string, signal?: AbortSignal) =>
    request<{ review: import("@cognelo/contracts").EvaluationFlagReview }>(`/courses/${courseId}/gradebook/attempts/${attemptId}/evaluation-flag`, { signal }),
  saveEvaluationFlagDecision: (courseId: string, attemptId: string, input: { decision: import("@cognelo/contracts").EvaluationFlagDecisionValue; reason: string; expectedRevision: string }) =>
    request<{ review: import("@cognelo/contracts").EvaluationFlagReview }>(`/courses/${courseId}/gradebook/attempts/${attemptId}/evaluation-flag`, { method: "PATCH", body: JSON.stringify(input) }),
  pendingAiGradingRun: (courseId: string, activityId: string, groupId?: string) =>
    request<{ run: AiGradingRunSummary | null; automaticGradingOptions: import("@cognelo/contracts").AutomaticGradingOption[] }>(`/courses/${courseId}/gradebook/activities/${activityId}/ai-grading-runs${groupId ? `?groupId=${encodeURIComponent(groupId)}` : ""}`),
  createAiGradingRun: (courseId: string, activityId: string, input: { attemptIds: string[]; testRun?: "single" | "batch"; instructions?: string; templateAttemptIds?: string[]; actionId?: string; componentIds?: string[]; teamScope?: GradingTeamScope }) =>
    request<{ run: AiGradingRunSummary }>(`/courses/${courseId}/gradebook/activities/${activityId}/ai-grading-runs`, { method: "POST", body: JSON.stringify(input) }),
  aiGradingRun: (courseId: string, runId: string) =>
    request<{ run: AiGradingRunSummary }>(`/courses/${courseId}/gradebook/ai-grading-runs/${runId}`),
  actOnAiGradingRun: (courseId: string, runId: string, action: "heartbeat" | "cancel" | "interrupt" | "keep" | "discard" | "finish") =>
    request<{ run: AiGradingRunSummary }>(`/courses/${courseId}/gradebook/ai-grading-runs/${runId}`, { method: "PATCH", body: JSON.stringify({ action }) }),
  processAiGradingRunAttempt: (courseId: string, runId: string, attemptId: string, signal?: AbortSignal) =>
    request<{ run: AiGradingRunSummary }>(`/courses/${courseId}/gradebook/ai-grading-runs/${runId}/attempts/${attemptId}`, { method: "POST", signal }),
  generateActivityAttemptAiFeedback: (courseId: string, attemptId: string, input?: {
    triggerKind?: "teacher_single" | "teacher_selection" | "teacher_batch";
    instructions?: string;
    templateAttemptIds?: string[];
  }) =>
    request<{ evaluation: { feedbackRef: string; feedbackVersion: number }; result: unknown }>(
      `/courses/${courseId}/gradebook/attempts/${attemptId}/ai-feedback`,
      { method: "POST", body: JSON.stringify(input ?? {}) }
    ),
  activityAttemptAiFeedbackReview: (courseId: string, attemptId: string) =>
    request<{ review: TeacherAiFeedbackReview }>(`/courses/${courseId}/gradebook/attempts/${attemptId}/ai-feedback`),
  reviseActivityAttemptAiFeedback: (
    courseId: string,
    attemptId: string,
    feedback: unknown,
    expectedFeedbackHash: string | null,
    expectedGradingReviewRevision?: string | null
  ) =>
    request<{
      feedback: Record<string, unknown>;
      teacherRevision: number;
      feedbackHash: string;
      gradeUpdatedAt: string | null;
      grade: GradebookMutationGrade | null;
      gradingReviews: TeacherAiFeedbackReview["gradingReviews"];
      gradebookGradingReviews: TeacherAiFeedbackReview["gradebookGradingReviews"];
      gradingReviewRevision: TeacherAiFeedbackReview["gradingReviewRevision"];
    }>(
      `/courses/${courseId}/gradebook/attempts/${attemptId}/ai-feedback`,
      { method: "PATCH", body: JSON.stringify({ feedback, expectedFeedbackHash, expectedGradingReviewRevision }) }
    ),
  recordActivityAttemptAiFeedbackViewed: (courseId: string, attemptId: string) =>
    request<{ recorded: number }>(`/courses/${courseId}/gradebook/attempts/${attemptId}/ai-feedback/view`, { method: "POST" }),
  attemptGradeChallenges: (courseId: string, attemptId: string) =>
    request<{ challenges: GradeChallenge[] }>(`/courses/${courseId}/gradebook/attempts/${attemptId}/challenges`),
  createGradeChallenge: (courseId: string, attemptId: string, input: { feedbackRef: string; feedbackVersion: number; explanation: string }) =>
    request<{ challenge: GradeChallenge }>(`/courses/${courseId}/gradebook/attempts/${attemptId}/challenges`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  courseGradeChallenges: (courseId: string, status?: "open" | "upheld" | "adjusted") =>
    request<{ challenges: GradeChallenge[] }>(`/courses/${courseId}/grade-challenges${status ? `?status=${status}` : ""}`),
  resolveGradeChallenge: (
    courseId: string,
    challengeId: string,
    input: { teacherResponse: string; notifyStudent: boolean }
  ) => request<{ challenge: GradeChallenge }>(`/courses/${courseId}/grade-challenges/${challengeId}`, {
    method: "PATCH",
    body: JSON.stringify(input)
  }),
  testItemTeacherReview: (courseId: string, attemptId: string, testItemId: string) =>
    request<{ review: TestItemTeacherReview }>(`/courses/${courseId}/gradebook/attempts/${attemptId}/test-items/${testItemId}/review`),
  saveTestItemTeacherReview: (courseId: string, attemptId: string, testItemId: string, input: {
    expectedUpdatedAt: string; expectedFeedbackHash: string | null; feedback?: unknown;
    feedbackText?: string; score?: number; reason?: string | null;
  }) => request<{ review: TestItemTeacherReview }>(`/courses/${courseId}/gradebook/attempts/${attemptId}/test-items/${testItemId}/review`, {
    method: "PATCH", body: JSON.stringify(input)
  }),
  gradeTestItem: (
    courseId: string,
    attemptId: string,
    testItemId: string,
    input: { score: number; reason?: string | null; feedbackText?: string | null }
  ) =>
    request<{ result: { attempt: GradebookMutationAttempt; grade: GradebookMutationGrade } }>(
      `/courses/${courseId}/gradebook/attempts/${attemptId}/test-items/${testItemId}/grade`,
      {
        method: "POST",
        body: JSON.stringify(input)
      }
    ),
  testAttemptReview: (courseId: string, attemptId: string) =>
    request<{ review: CourseTestAttemptReview }>(`/courses/${courseId}/gradebook/attempts/${attemptId}/test-review`),
  saveTestAttemptReview: (courseId: string, attemptId: string, input: TestAttemptReviewInput) =>
    request<{ review: CourseTestAttemptReview; items: TestItemTeacherReview[] }>(`/courses/${courseId}/gradebook/attempts/${attemptId}/test-review`, {
      method: "PATCH", body: JSON.stringify(input)
    }),
  reopenActivitySubmission: (courseId: string, attemptId: string) =>
    request<{ result: { attempt: GradebookMutationAttempt } }>(
      `/courses/${courseId}/gradebook/attempts/${attemptId}/reopen`, { method: "POST" }
    ),
  deleteActivitySubmission: (courseId: string, attemptId: string, input: { reason: string }) =>
    request<{ result: { attempt: GradebookMutationAttempt; grade: GradebookMutationGrade | null } }>(
      `/courses/${courseId}/gradebook/attempts/${attemptId}`,
      {
        method: "DELETE",
        body: JSON.stringify(input)
      }
    ),
  studentGroupGrades: (courseId: string, groupId: string) =>
    request<{ grades: StudentReleasedGrades }>(`/courses/${courseId}/groups/${groupId}/grades`),
  studentActivitySubmissions: (courseId: string, groupId: string, activityId: string) =>
    request<{ audit: StudentActivitySubmissionAudit }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/submissions`
    ),
  createCourse: (input: CourseInput) =>
    request<{ course: Course }>("/courses", {
      method: "POST",
      body: JSON.stringify(input)
    }),
  updateCourse: (courseId: string, input: CourseUpdate) =>
    request<{ course: Course }>(`/courses/${courseId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  updateCourseSettings: (courseId: string, input: CourseSettingsInput) =>
    request<{ course: Course }>(`/courses/${courseId}/settings`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  archiveCourse: (courseId: string) => request<{ course: Course }>(`/courses/${courseId}`, { method: "DELETE" }),
  groups: (courseId: string) => request<{ groups: CourseGroup[] }>(`/courses/${courseId}/groups`),
  group: (courseId: string, groupId: string) => request<{ group: CourseGroup }>(`/courses/${courseId}/groups/${groupId}`),
  myStudentGroupings: (courseId: string, groupId: string) =>
    request<{ groupings: MyStudentGroupingDto[] }>(`/courses/${courseId}/groups/${groupId}/my-teams`),
  chooseStudentTeam: (courseId: string, groupId: string, groupingId: string, teamId: string) =>
    request<{ ok: true }>(`/courses/${courseId}/groups/${groupId}/my-teams/${groupingId}`, { method: "POST", body: JSON.stringify({ teamId }) }),
  studentGroupings: (courseId: string, groupId: string) =>
    request<{ groupings: StudentGroupingDto[]; students: StudentGroupingStudent[] }>(`/courses/${courseId}/groups/${groupId}/groupings`),
  createStudentGrouping: (courseId: string, groupId: string, input: StudentGroupingInput) =>
    request<{ grouping: StudentGroupingDto }>(`/courses/${courseId}/groups/${groupId}/groupings`, {
      method: "POST", body: JSON.stringify(input)
    }),
  updateStudentGrouping: (courseId: string, groupId: string, groupingId: string, input: StudentGroupingUpdate) =>
    request<{ grouping: StudentGroupingDto }>(`/courses/${courseId}/groups/${groupId}/groupings/${groupingId}`, {
      method: "PATCH", body: JSON.stringify(input)
    }),
  deleteStudentGrouping: (courseId: string, groupId: string, groupingId: string, revision: number) =>
    request<{ ok: true }>(`/courses/${courseId}/groups/${groupId}/groupings/${groupingId}`, {
      method: "DELETE", body: JSON.stringify({ revision })
    }),
  createGroup: (courseId: string, input: CourseGroupInput) =>
    request<{ group: CourseGroup }>(`/courses/${courseId}/groups`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  updateGroup: (courseId: string, groupId: string, input: CourseGroupUpdate) =>
    request<{ group: CourseGroup }>(`/courses/${courseId}/groups/${groupId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  deleteGroup: (courseId: string, groupId: string, input: { action: "move"; targetGroupId: string } | { action: "delete"; confirmParticipantDeletion?: boolean }) =>
    request<{ ok: true }>(`/courses/${courseId}/groups/${groupId}`, {
      method: "DELETE",
      body: JSON.stringify(input)
    }),
  addGroupParticipant: (courseId: string, groupId: string, input: CourseGroupParticipantInput) =>
    request<{ participant: GroupParticipant }>(`/courses/${courseId}/groups/${groupId}/participants`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  groupParticipantCandidate: (courseId: string, email: string, groupId?: string) =>
    request<{ candidate: GroupParticipantCandidate | null }>(
      `/courses/${courseId}/groups/participant-candidates?email=${encodeURIComponent(email)}${groupId ? `&groupId=${encodeURIComponent(groupId)}` : ""}`
    ),
  removeGroupParticipant: (courseId: string, groupId: string, participantId: string) =>
    request<{ ok: true }>(`/courses/${courseId}/groups/${groupId}/participants/${participantId}`, {
      method: "DELETE"
    }),
  activityTypes: () => request<{ activityTypes: ActivityType[]; registeredDefinitions: ActivityDefinition[] }>("/activity-types"),
  programmingLanguages: () => request<{ languages: ProgrammingLanguageOption[] }>("/programming-languages"),
  activity: (courseId: string, activityId: string) =>
    request<{ activity: Activity }>(`/courses/${courseId}/activities/${activityId}`),
  groupActivity: (courseId: string, groupId: string, activityId: string, entryId?: string) =>
    request<{ activity: Activity }>(`/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}${entryId ? `?entryId=${encodeURIComponent(entryId)}` : ""}`),
  activitySolutionAvailability: (courseId: string, groupId: string, activityId: string) =>
    request<{ available: boolean }>(`/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/solution`),
  activitySolution: (courseId: string, groupId: string, activityId: string) =>
    request<{ solution: import("@cognelo/activity-sdk").ActivitySolution }>(`/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/solution`, { method: "POST" }),
  studentPreviewWorkspace: (courseId: string, groupId: string) =>
    request<{ workspace: StudentPreviewWorkspace }>(`/courses/${courseId}/groups/${groupId}/student-preview`),
  studentPreviewActivity: (courseId: string, groupId: string, activityId: string) =>
    request<{ activity: Activity }>(`/courses/${courseId}/groups/${groupId}/student-preview/activities/${activityId}`),
  executeStudentPreviewAction: <TResult>(courseId: string, groupId: string, activityId: string, action: string, payload: unknown) =>
    request<TResult>(
      `/courses/${courseId}/groups/${groupId}/student-preview/activities/${activityId}/actions/${encodeURIComponent(action)}`,
      { method: "POST", body: JSON.stringify(payload) }
    ),
  studentPreviewTestRuntime: (courseId: string, groupId: string, activityId: string) =>
    request<{ runtime: CourseTestRuntime }>(`/courses/${courseId}/groups/${groupId}/student-preview/activities/${activityId}/test`),
  executeStudentPreviewTestItemAction: <TResult>(courseId: string, groupId: string, activityId: string, testItemId: string, action: string, payload: unknown) =>
    request<TResult>(
      `/courses/${courseId}/groups/${groupId}/student-preview/activities/${activityId}/test/items/${testItemId}/actions/${encodeURIComponent(action)}`,
      { method: "POST", body: JSON.stringify(payload) }
    ),
  groupActivitySafeExamBrowserAccess: (courseId: string, groupId: string, activityId: string, entryId?: string) =>
    request<{ access: SafeExamBrowserAccess }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/seb${entryId ? `?entryId=${encodeURIComponent(entryId)}` : ""}`
    ),
  launchGroupActivityInSafeExamBrowser: (courseId: string, groupId: string, activityId: string) =>
    request<{ launch: SafeExamBrowserLaunch | null }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/seb`,
      { method: "POST", body: JSON.stringify({}) }
    ),
  activateGroupActivitySafeExamBrowser: (
    courseId: string,
    groupId: string,
    activityId: string,
    input: { token: string; configKeyHash?: string; version?: string },
    entryId?: string
  ) =>
    request<{ accessGranted: true }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/seb/activate${entryId ? `?entryId=${encodeURIComponent(entryId)}` : ""}`,
      { method: "POST", body: JSON.stringify(input) }
    ),
  activityResponseDraft: (courseId: string, groupId: string, activityId: string) =>
    request<{ draft: ActivityResponseDraft | null }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/draft`
    ),
  saveActivityResponseDraft: (courseId: string, groupId: string, activityId: string, state: Record<string, unknown>) =>
    request<{ draft: ActivityResponseDraft }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/draft`,
      { method: "PUT", body: JSON.stringify({ state }) }
    ),
  clearActivityResponseDraft: (courseId: string, groupId: string, activityId: string) =>
    request<{ ok: true }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/draft`,
      { method: "DELETE" }
    ),
  timedActivityRuntime: (courseId: string, groupId: string, activityId: string) =>
    request<{ runtime: TimedActivityRuntime }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/timing`
    ),
  startTimedActivityAttempt: (courseId: string, groupId: string, activityId: string) =>
    request<{ runtime: TimedActivityRuntime }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/timing`,
      { method: "POST" }
    ),
  learnerActivityConversation: (courseId: string, groupId: string, activityId: string, options: { before?: string; history?: boolean } = {}) =>
    request<{ conversation: LearnerActivityConversation | null }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/messages?${new URLSearchParams({ ...(options.before ? { before: options.before } : {}), ...(options.history ? { history: "1" } : {}) })}`
    ),
  markLearnerActivityConversationRead: (
    courseId: string,
    groupId: string,
    activityId: string,
    conversationId: string,
    lastMessageId?: string
  ) => request<{ readAt: string }>(
    `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/messages`,
    { method: "PATCH", body: JSON.stringify({ conversationId, lastMessageId }) }
  ),
  finalizeTimedActivityAttempt: (courseId: string, groupId: string, activityId: string) =>
    request<{ runtime: TimedActivityRuntime }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/timing/finalize`,
      { method: "POST" }
    ),
  assignActivityToAllCourseGroups: (courseId: string, activityId: string, input: CourseAllGroupsActivityAssignmentInput) =>
    request<{ activity: Activity }>(`/courses/${courseId}/activities/${activityId}/assign-all-groups`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  suggestActivityKnowledge: (scope: "course" | "bank", ownerId: string, activityId: string, signal?: AbortSignal) =>
    request<{ knowledgeConceptSelections: import("@cognelo/contracts").ActivityKnowledgeConceptSelection[] }>(
      scope === "course" ? `/courses/${ownerId}/activities/${activityId}/knowledge-suggestions`
        : `/activity-banks/${ownerId}/activities/${activityId}/knowledge-suggestions`,
      { method: "POST", body: "{}", signal }),
  courseActivityAssignmentSettings: (courseId: string, activityId: string) =>
    request<{ settings: CourseActivityAssignmentSettings }>(
      `/courses/${courseId}/activities/${activityId}/assign-all-groups`
    ),
  removeActivityFromAllCourseGroupsPolicy: (courseId: string, activityId: string) =>
    request<{ activity: Activity }>(`/courses/${courseId}/activities/${activityId}/assign-all-groups`, {
      method: "DELETE"
    }),
  codingExerciseHiddenTests: (courseId: string, activityId: string) =>
    request<{ tests: CodingExerciseHiddenTest[]; referenceSolution: CodingExerciseReferenceSolution | null }>(
      `/courses/${courseId}/activities/${activityId}/coding-exercises/hidden-tests`
    ),
  codingExerciseReviewAll: (courseId: string, activityId: string, input?: { participantId?: string; attemptId?: string }) => {
    const params = new URLSearchParams();
    if (input?.participantId) params.set("participantId", input.participantId);
    if (input?.attemptId) params.set("attemptId", input.attemptId);
    const query = params.size ? `?${params.toString()}` : "";
    return request<{ submissions: Array<{
      participantId: string;
      execution: CodingExerciseExecution;
      attempts: CodingExerciseReviewAttempt[];
      rubricEvaluations: Array<{
        executionId: string;
        criteria: Array<{ criterionId: string; scorePercent: number }>;
      }>;
    }> }>(`/courses/${courseId}/activities/${activityId}/coding-exercises/review-all${query}`);
  },
  saveCodingExerciseHiddenTests: (
    courseId: string,
    activityId: string,
    input: {
      tests: Array<Omit<CodingExerciseHiddenTest, "orderIndex" | "metadata" | "createdAt" | "updatedAt"> & { orderIndex?: number }>;
      sampleTests: Array<{
        id: string;
        input: string;
        output: string;
        testCode: string;
        title: string;
        outputMatchMode: "exact" | "contains_lines" | "regex";
        containsLinesOrderMatters: boolean;
      }>;
      referenceSolution: string;
      privateConfig?: CodingExerciseReferenceSolution["privateConfig"];
      activityConfig?: Record<string, unknown>;
      validateOnly?: boolean;
      validationReceipt?: CodingExerciseValidationReceipt;
    }
  ) =>
    requestAuthoring<{ tests: CodingExerciseHiddenTest[]; referenceSolution: CodingExerciseReferenceSolution | null; validationReceipt?: CodingExerciseValidationReceipt }>(
      `/courses/${courseId}/activities/${activityId}/coding-exercises/hidden-tests`,
      {
        method: "PUT",
        body: JSON.stringify(input)
      }
    ),
  runCodingExercise: (
    courseId: string,
    activityId: string,
    input: CodingExerciseResponseInput & {
      stdin?: string;
      expectedOutput?: string;
      testCode?: string;
      outputMatchMode?: "exact" | "contains_lines" | "regex";
      containsLinesOrderMatters?: boolean;
      compareOutput?: boolean;
    }
  ) =>
    request<{ execution: CodingExerciseExecution; practiceRuns?: CodingPracticeRunAllowance }>(`/courses/${courseId}/activities/${activityId}/coding-exercises/run`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  codingExerciseRuns: (courseId: string, activityId: string) =>
    request<{ executions: CodingExerciseExecution[]; practiceRuns?: CodingPracticeRunAllowance }>(`/courses/${courseId}/activities/${activityId}/coding-exercises/run`),
  submitCodingExercise: (courseId: string, activityId: string, input: CodingExerciseResponseInput) =>
    request<CodingExerciseSubmitResponse>(`/courses/${courseId}/activities/${activityId}/coding-exercises/submit`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  codingExerciseSubmissions: (courseId: string, activityId: string) =>
    request<{ executions: CodingExerciseExecution[]; practiceRuns?: CodingPracticeRunAllowance }>(`/courses/${courseId}/activities/${activityId}/coding-exercises/submit`),
  codingExerciseHistory: (courseId: string, activityId: string) =>
    request<{ currentRuns: CodingExerciseExecution[]; attempts: CodingExerciseAttemptHistory[]; availability: CodingExerciseAttemptAvailability }>(
      `/courses/${courseId}/activities/${activityId}/coding-exercises/history`
    ),
  generateCodingExercisePrompt: (courseId: string, activityId: string, input: CodingExercisePromptGenerationInput) =>
    request<CodingExercisePromptGenerationResult>(`/courses/${courseId}/activities/${activityId}/coding-exercises/generate-prompt`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  generateCodingExerciseSolution: (courseId: string, activityId: string, input: CodingExerciseSolutionGenerationInput) =>
    request<CodingExerciseSolutionGenerationResult>(`/courses/${courseId}/activities/${activityId}/coding-exercises/generate-solution`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  generateCodingExerciseTests: (courseId: string, activityId: string, input: CodingExerciseTestsGenerationInput) =>
    request<CodingExerciseTestsGenerationResult>(`/courses/${courseId}/activities/${activityId}/coding-exercises/generate-tests`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  generateCodingExerciseRubric: (courseId: string, activityId: string, input: CodingExerciseRubricGenerationInput, signal?: AbortSignal) =>
    request<CodingExerciseRubricGenerationResult>(`/courses/${courseId}/activities/${activityId}/coding-exercises/generate-rubric`, {
      method: "POST",
      signal,
      body: JSON.stringify(input)
    }),
  saveCodingExerciseRubricGuidance: (courseId: string, activityId: string, guidance: string) =>
    request<{ guidance: string }>(`/courses/${courseId}/activities/${activityId}/coding-exercises/rubric-guidance`, {
      method: "PUT", body: JSON.stringify({ guidance })
    }),
  bankCodingExerciseHiddenTests: (activityBankId: string, bankActivityId: string) =>
    request<{ tests: CodingExerciseHiddenTest[]; referenceSolution: CodingExerciseReferenceSolution | null }>(
      `/activity-banks/${activityBankId}/activities/${bankActivityId}/coding-exercises/hidden-tests`
    ),
  saveBankCodingExerciseHiddenTests: (
    activityBankId: string,
    bankActivityId: string,
    input: {
      tests: Array<Omit<CodingExerciseHiddenTest, "orderIndex" | "metadata" | "createdAt" | "updatedAt"> & { orderIndex?: number }>;
      sampleTests: Array<{
        id: string;
        input: string;
        output: string;
        testCode: string;
        title: string;
        outputMatchMode: "exact" | "contains_lines" | "regex";
        containsLinesOrderMatters: boolean;
      }>;
      referenceSolution: string;
      privateConfig?: CodingExerciseReferenceSolution["privateConfig"];
      activityConfig?: Record<string, unknown>;
      validateOnly?: boolean;
      validationReceipt?: CodingExerciseValidationReceipt;
    }
  ) =>
    request<{ tests: CodingExerciseHiddenTest[]; referenceSolution: CodingExerciseReferenceSolution | null; validationReceipt?: CodingExerciseValidationReceipt }>(
      `/activity-banks/${activityBankId}/activities/${bankActivityId}/coding-exercises/hidden-tests`,
      {
        method: "PUT",
        body: JSON.stringify(input)
      }
    ),
  generateBankCodingExercisePrompt: (activityBankId: string, bankActivityId: string, input: CodingExercisePromptGenerationInput) =>
    request<CodingExercisePromptGenerationResult>(
      `/activity-banks/${activityBankId}/activities/${bankActivityId}/coding-exercises/generate-prompt`,
      {
        method: "POST",
        body: JSON.stringify(input)
      }
    ),
  generateBankCodingExerciseSolution: (activityBankId: string, bankActivityId: string, input: CodingExerciseSolutionGenerationInput) =>
    request<CodingExerciseSolutionGenerationResult>(
      `/activity-banks/${activityBankId}/activities/${bankActivityId}/coding-exercises/generate-solution`,
      {
        method: "POST",
        body: JSON.stringify(input)
      }
    ),
  generateBankCodingExerciseTests: (activityBankId: string, bankActivityId: string, input: CodingExerciseTestsGenerationInput) =>
    request<CodingExerciseTestsGenerationResult>(
      `/activity-banks/${activityBankId}/activities/${bankActivityId}/coding-exercises/generate-tests`,
      {
        method: "POST",
        body: JSON.stringify(input)
      }
    ),
  generateBankCodingExerciseRubric: (activityBankId: string, bankActivityId: string, input: CodingExerciseRubricGenerationInput, signal?: AbortSignal) =>
    request<CodingExerciseRubricGenerationResult>(
      `/activity-banks/${activityBankId}/activities/${bankActivityId}/coding-exercises/generate-rubric`,
      {
        method: "POST",
        signal,
        body: JSON.stringify(input)
      }
    ),
  saveBankCodingExerciseRubricGuidance: (activityBankId: string, bankActivityId: string, guidance: string) =>
    request<{ guidance: string }>(`/activity-banks/${activityBankId}/activities/${bankActivityId}/coding-exercises/rubric-guidance`, {
      method: "PUT", body: JSON.stringify({ guidance })
    }),
  webDesignExerciseTests: (courseId: string, activityId: string) =>
    request<{ tests: WebDesignExerciseTest[]; referenceBundle: WebDesignExerciseReferenceBundle | null }>(
      `/courses/${courseId}/activities/${activityId}/web-design-coding-exercises/tests`
    ),
  webDesignExerciseReviewAll: (courseId: string, activityId: string) =>
    request<{ submissions: Array<{ participantId: string; submission: WebDesignExerciseSubmission; attempts: WebDesignExerciseSubmission[] }> }>(
      `/courses/${courseId}/activities/${activityId}/web-design-coding-exercises/review-all`
    ),
  bankWebDesignExerciseTests: (activityBankId: string, bankActivityId: string) =>
    request<{ tests: WebDesignExerciseTest[]; referenceBundle: WebDesignExerciseReferenceBundle | null }>(
      `/activity-banks/${activityBankId}/activities/${bankActivityId}/web-design-coding-exercises/tests`
    ),
  webDesignExerciseExpectedResult: (courseId: string, activityId: string) =>
    request<{ imageDataUrl: string | null }>(`/courses/${courseId}/activities/${activityId}/web-design-coding-exercises/expected-result`),
  bankWebDesignExerciseExpectedResult: (activityBankId: string, bankActivityId: string) =>
    request<{ imageDataUrl: string | null }>(
      `/activity-banks/${activityBankId}/activities/${bankActivityId}/web-design-coding-exercises/expected-result`
    ),
  saveWebDesignExerciseTests: (
    courseId: string,
    activityId: string,
    input: {
      shouldCaptureExpectedResult?: boolean;
      shouldCropExpectedResult?: boolean;
      referenceFiles: WebDesignExerciseFile[];
      tests: Array<Omit<WebDesignExerciseTest, "orderIndex" | "createdAt" | "updatedAt" | "validationSummary">>;
    }
  ) =>
    requestAuthoring<{ tests: WebDesignExerciseTest[]; referenceBundle: WebDesignExerciseReferenceBundle | null }>(
      `/courses/${courseId}/activities/${activityId}/web-design-coding-exercises/tests`,
      {
        method: "PUT",
        body: JSON.stringify(input)
      }
    ),
  saveBankWebDesignExerciseTests: (
    activityBankId: string,
    bankActivityId: string,
    input: {
      shouldCaptureExpectedResult?: boolean;
      shouldCropExpectedResult?: boolean;
      referenceFiles: WebDesignExerciseFile[];
      tests: Array<Omit<WebDesignExerciseTest, "orderIndex" | "createdAt" | "updatedAt" | "validationSummary">>;
    }
  ) =>
    request<{ tests: WebDesignExerciseTest[]; referenceBundle: WebDesignExerciseReferenceBundle | null }>(
      `/activity-banks/${activityBankId}/activities/${bankActivityId}/web-design-coding-exercises/tests`,
      {
        method: "PUT",
        body: JSON.stringify(input)
      }
    ),
  runWebDesignExercise: (courseId: string, activityId: string, input: { files: WebDesignExerciseFile[] }) =>
    request<{ submission: WebDesignExerciseSubmission }>(
      `/courses/${courseId}/activities/${activityId}/web-design-coding-exercises/run`,
      {
        method: "POST",
        body: JSON.stringify(input)
      }
    ),
  webDesignExerciseRuns: (courseId: string, activityId: string) =>
    request<{ submissions: WebDesignExerciseSubmission[] }>(
      `/courses/${courseId}/activities/${activityId}/web-design-coding-exercises/run`
    ),
  submitWebDesignExercise: (courseId: string, activityId: string, input: { files: WebDesignExerciseFile[] }) =>
    request<{ submission: WebDesignExerciseSubmission }>(
      `/courses/${courseId}/activities/${activityId}/web-design-coding-exercises/submit`,
      {
        method: "POST",
        body: JSON.stringify(input)
      }
    ),
  webDesignExerciseSubmissions: (courseId: string, activityId: string) =>
    request<{ submissions: WebDesignExerciseSubmission[] }>(
      `/courses/${courseId}/activities/${activityId}/web-design-coding-exercises/submit`
    ),
  createActivity: (courseId: string, input: ActivityInput) =>
    request<{ activity: Activity }>(`/courses/${courseId}/activities`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  duplicateCourseActivity: (courseId: string, activityId: string, input: { title: string; contentItemId: string }) =>
    request<{ activity: Activity }>(`/courses/${courseId}/activities/${activityId}/duplicate`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  publishActivityToBank: (courseId: string, activityId: string, activityBankId: string) =>
    request<{ bankActivityId: string }>(`/courses/${courseId}/activities/${activityId}/publish-to-bank`, {
      method: "POST", body: JSON.stringify({ activityBankId })
    }),
  courseActivityBankSyncStatus: (courseId: string, activityId: string) =>
    request<{ sync: ActivityBankSyncStatus }>(`/courses/${courseId}/activities/${activityId}/bank-sync`),
  syncCourseActivityWithBank: (courseId: string, activityId: string, action: "retrieve_original" | "retrieve_latest" | "publish_to_bank") =>
    request<{ activity: Activity; version: ActivityVersion }>(`/courses/${courseId}/activities/${activityId}/bank-sync`, {
      method: "POST",
      body: JSON.stringify({ action })
    }),
  createTest: (courseId: string, input: {
    title: string;
    description?: string;
    lifecycle?: "draft" | "published" | "archived";
    settings?: Partial<CourseTestSettings>;
    position?: number;
    contentPlacement?: { parentId?: string | null; position?: number; isVisible?: boolean; titleSnapshot?: string; metadata?: Record<string, unknown> };
  }) => request<{ test: CourseTest }>(`/courses/${courseId}/tests`, { method: "POST", body: JSON.stringify(input) }),
  createTestFromBank: (courseId: string, input: {
    bankActivityId: string;
    activityVersionId?: string;
    lifecycle?: "draft" | "published" | "archived";
    position?: number;
    contentPlacement?: { parentId?: string | null; position?: number; isVisible?: boolean; titleSnapshot?: string; metadata?: Record<string, unknown> };
  }) => request<{ test: CourseTest }>(`/courses/${courseId}/tests/from-bank`, { method: "POST", body: JSON.stringify(input) }),
  test: (courseId: string, activityId: string) =>
    request<{ test: CourseTest }>(`/courses/${courseId}/activities/${activityId}/test`),
  updateTest: (courseId: string, activityId: string, input: {
    expectedLayout?: TestLayoutElement[];
    title?: string;
    description?: string;
    lifecycle?: "draft" | "published" | "archived";
    settings?: Partial<CourseTestSettings>;
  }) => requestAuthoring<{ test: CourseTest }>(`/courses/${courseId}/activities/${activityId}/test`, { method: "PATCH", body: JSON.stringify(input) }),
  duplicateTest: (courseId: string, activityId: string, input: { title?: string; contentItemId?: string } = {}) =>
    request<{ test: CourseTest }>(`/courses/${courseId}/activities/${activityId}/test/duplicate`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  publishTestToBank: (courseId: string, activityId: string, input: { activityBankId: string; title?: string }) =>
    request<{ test: BankTest }>(`/courses/${courseId}/activities/${activityId}/test/publish-to-bank`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  createTestItem: (courseId: string, activityId: string, input: Record<string, unknown>) =>
    requestAuthoring<{ item: CourseTestItem }>(`/courses/${courseId}/activities/${activityId}/test/items`, { method: "POST", body: JSON.stringify(input) }),
  updateTestItem: (courseId: string, activityId: string, itemId: string, input: Partial<Pick<CourseTestItem, "position" | "pointsPossible" | "isRequired" | "metadata">>) =>
    requestAuthoring<{ item: CourseTestItem }>(`/courses/${courseId}/activities/${activityId}/test/items/${itemId}`, { method: "PATCH", body: JSON.stringify(input) }),
  deleteTestItem: (courseId: string, activityId: string, itemId: string) =>
    requestAuthoring<{ ok: true }>(`/courses/${courseId}/activities/${activityId}/test/items/${itemId}`, { method: "DELETE", body: "{}" }),
  testRuntime: (courseId: string, groupId: string, activityId: string, view: "attempt" | "previous" = "attempt", sessionId = "") =>
    request<{ runtime: CourseTestRuntime }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/test?view=${view}&sessionId=${encodeURIComponent(sessionId)}`
    ),
  startTestAttempt: (courseId: string, groupId: string, activityId: string, sessionId: string) =>
    request<{ runtime: CourseTestRuntime }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/test`,
      { method: "POST", body: JSON.stringify({ sessionId }) }
    ),
  testItemAttempt: (courseId: string, groupId: string, activityId: string, testItemId: string, parentAttemptId: string, sessionId: string) =>
    request<{ itemAttempt: TestItemRuntimeAttempt | null }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/test/items/${testItemId}?parentAttemptId=${encodeURIComponent(parentAttemptId)}&sessionId=${encodeURIComponent(sessionId)}`
    ),
  saveTestItemState: (
    courseId: string,
    groupId: string,
    activityId: string,
    testItemId: string,
    parentAttemptId: string,
    state: Record<string, unknown>,
    sessionId: string,
    configSnapshot?: Record<string, unknown>
  ) => request<{ itemAttempt: TestItemRuntimeAttempt }>(
    `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/test/items/${testItemId}`,
    { method: "PUT", body: JSON.stringify({ parentAttemptId, state, sessionId, configSnapshot }) }
  ),
  executeTestItemAction: <TResult>(
    courseId: string,
    groupId: string,
    activityId: string,
    testItemId: string,
    parentAttemptId: string,
    sessionId: string,
    action: string,
    payload: unknown
  ) => request<TResult>(
    `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/test/items/${testItemId}/actions/${encodeURIComponent(action)}`,
    { method: "POST", body: JSON.stringify({ parentAttemptId, sessionId, payload }) }
  ),
  submitTestAttempt: (courseId: string, groupId: string, activityId: string, parentAttemptId: string, sessionId: string, onlyIfExpired = false) =>
    request<{ runtime: CourseTestRuntime }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/test/submit`,
      { method: "POST", body: JSON.stringify({ parentAttemptId, sessionId, onlyIfExpired }) }
    ),
  courseContent: (courseId: string, options?: { includeGroupItems?: boolean; visibleOnly?: boolean }) => {
    const params = new URLSearchParams();
    if (options?.includeGroupItems) {
      params.set("includeGroupItems", "true");
    }
    if (options?.visibleOnly) {
      params.set("visibleOnly", "true");
    }
    const query = params.toString();
    return request<{ contentItems: CourseContentItem[] }>(`/courses/${courseId}/content${query ? `?${query}` : ""}`);
  },
  duplicateCourseContentItem: (courseId: string, contentItemId: string, title: string) =>
    request<{ contentItem: CourseContentItem }>(`/courses/${courseId}/content/${contentItemId}/duplicate`, {
      method: "POST",
      body: JSON.stringify({ title })
    }),
  courseContentTypes: (courseId: string) =>
    request<{ contentTypes: ContentTypeDefinition[]; activeContentTypes?: ContentTypeDefinition[] }>(`/courses/${courseId}/content-types`),
  courseContentResources: (courseId: string) =>
    request<{ resources: CourseContentResource[] }>(`/courses/${courseId}/content-resources`),
  contentResourcePage: (courseId: string, resourceId: string, groupId?: string) =>
    request<{ resource: CourseContentResource; contentItem: CourseContentItem | null; canManage: boolean }>(`/courses/${courseId}${groupId ? `/groups/${groupId}` : ""}/content-resources/${resourceId}`),
  contentResourcePluginRequest: <T>(resource: Pick<CourseContentResource, "id" | "courseId" | "groupId">, path: string[], input: { method?: "GET" | "POST"; payload?: unknown } = {}) =>
    request<T>(`/courses/${resource.courseId}${resource.groupId ? `/groups/${resource.groupId}` : ""}/content-resources/${resource.id}/${path.map(encodeURIComponent).join("/")}`, {
      method: input.method ?? "GET",
      ...(input.payload !== undefined ? { body: JSON.stringify(input.payload) } : {})
    }),
  createCourseContentResource: (
    courseId: string,
    input: {
      contentTypeKey: string;
      payload?: unknown;
      parentId?: string | null;
      position?: number;
      isVisible?: boolean;
      itemMetadata?: Record<string, unknown>;
    }
  ) =>
    request<{ resource: CourseContentResource; contentItem: CourseContentItem }>(`/courses/${courseId}/content-resources`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  updateCourseContentResource: (
    courseId: string,
    resourceId: string,
    input: {
      payload?: unknown;
      isVisible?: boolean;
    }
  ) =>
    request<{ resource: CourseContentResource }>(`/courses/${courseId}/content-resources/${resourceId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  uploadCourseContentResourceFile: async (courseId: string, resourceId: string, input: { title: string; file: File }) => {
    const formData = new FormData();
    formData.append("title", input.title);
    formData.append("file", input.file);
    const response = await fetch(`${API_URL}/api/courses/${courseId}/content-resources/${resourceId}/upload`, {
      cache: "no-store",
      method: "PUT",
      credentials: "include",
      body: formData
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 || body?.error?.code === "UNAUTHORIZED") {
        notifyUnauthorized();
      }
      throw new Error(body?.error?.message ?? "Upload failed.");
    }
    return body as { resource: CourseContentResource };
  },
  courseContentResourceDownloadUrl: (courseId: string, resourceId: string) =>
    `${API_URL}/api/courses/${courseId}/content-resources/${resourceId}/download`,
  deleteCourseContentResource: (courseId: string, resourceId: string) =>
    request<{ ok: true }>(`/courses/${courseId}/content-resources/${resourceId}`, {
      method: "DELETE"
    }),
  createContentFolder: (courseId: string, input: { title: string; parentId?: string | null; isVisible?: boolean; position?: number }) =>
    request<{ contentItem: CourseContentItem }>(`/courses/${courseId}/content/folders`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  updateContentItem: (
    courseId: string,
    contentItemId: string,
    input: { titleSnapshot?: string | null; parentId?: string | null; isVisible?: boolean; position?: number; metadata?: Record<string, unknown> }
  ) =>
    request<{ contentItem: CourseContentItem }>(`/courses/${courseId}/content/${contentItemId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  deleteContentItem: (courseId: string, contentItemId: string) =>
    request<{ ok: true }>(`/courses/${courseId}/content/${contentItemId}`, {
      method: "DELETE"
    }),
  contentItemDeletionImpact: (courseId: string, contentItemId: string) =>
    request<{ impact: CourseContentItemDeletionImpact }>(
      `/courses/${courseId}/content/${contentItemId}/deletion-impact`
    ),
  updateActivity: (courseId: string, activityId: string, input: ActivityUpdate) =>
    requestAuthoring<{ activity: Activity }>(`/courses/${courseId}/activities/${activityId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  activityDeletionImpact: (courseId: string, activityId: string) =>
    request<{ impact: ActivityDeletionImpact }>(
      `/courses/${courseId}/activities/${activityId}/deletion-impact`
    ),
  deleteActivity: (courseId: string, activityId: string, options: { confirmRecordedAttempts?: boolean } = {}) =>
    request<{ ok: true }>(`/courses/${courseId}/activities/${activityId}${options.confirmRecordedAttempts ? "?confirmRecordedAttempts=true" : ""}`, {
      method: "DELETE"
    }),
  deleteMaterial: (courseId: string, materialId: string) =>
    request<{ ok: true }>(`/courses/${courseId}/materials/${materialId}`, {
      method: "DELETE"
    }),
  materialDownloadUrl: (courseId: string, materialId: string) =>
    `${API_URL}/api/courses/${courseId}/materials/${materialId}/download`,
  groupCourseMaterialDownloadUrl: (courseId: string, groupId: string, materialId: string) =>
    `${API_URL}/api/courses/${courseId}/groups/${groupId}/course-materials/${materialId}/download`,
  deleteGroupMaterial: (courseId: string, groupId: string, materialId: string) =>
    request<{ ok: true }>(`/courses/${courseId}/groups/${groupId}/materials/${materialId}`, {
      method: "DELETE"
    }),
  groupMaterialDownloadUrl: (courseId: string, groupId: string, materialId: string) =>
    `${API_URL}/api/courses/${courseId}/groups/${groupId}/materials/${materialId}/download`,
  groupActivityAssignments: (courseId: string, groupId: string) =>
    request<{ assignments: CourseGroupActivityAssignment[] }>(`/courses/${courseId}/groups/${groupId}/activities`),
  groupContent: (courseId: string, groupId: string, options?: { visibleOnly?: boolean }) => {
    const query = options?.visibleOnly ? "?visibleOnly=true" : "";
    return request<{ contentItems: CourseContentItem[] }>(`/courses/${courseId}/groups/${groupId}/content${query}`);
  },
  groupContentResources: (courseId: string, groupId: string) =>
    request<{ resources: CourseContentResource[] }>(`/courses/${courseId}/groups/${groupId}/content-resources`),
  createGroupContentResource: (
    courseId: string,
    groupId: string,
    input: {
      contentTypeKey: string;
      payload?: unknown;
      parentId?: string | null;
      position?: number;
      isVisible?: boolean;
      itemMetadata?: Record<string, unknown>;
    }
  ) =>
    request<{ resource: CourseContentResource; contentItem: CourseContentItem }>(
      `/courses/${courseId}/groups/${groupId}/content-resources`,
      {
        method: "POST",
        body: JSON.stringify(input)
      }
    ),
  updateGroupContentResource: (
    courseId: string,
    groupId: string,
    resourceId: string,
    input: {
      payload?: unknown;
    }
  ) =>
    request<{ resource: CourseContentResource }>(`/courses/${courseId}/groups/${groupId}/content-resources/${resourceId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  groupContentResourceDownloadUrl: (courseId: string, groupId: string, resourceId: string) =>
    `${API_URL}/api/courses/${courseId}/groups/${groupId}/content-resources/${resourceId}/download`,
  deleteGroupContentResource: (courseId: string, groupId: string, resourceId: string) =>
    request<{ ok: true }>(`/courses/${courseId}/groups/${groupId}/content-resources/${resourceId}`, {
      method: "DELETE"
    }),
  createGroupActivityContentItem: (
    courseId: string,
    groupId: string,
    input: { activityId: string; parentId?: string | null; titleSnapshot?: string | null; isVisible?: boolean; position?: number }
  ) =>
    request<{ contentItem: CourseContentItem }>(`/courses/${courseId}/groups/${groupId}/content/activities`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  updateGroupContentItem: (
    courseId: string,
    groupId: string,
    contentItemId: string,
    input: { titleSnapshot?: string | null; parentId?: string | null; isVisible?: boolean; position?: number; metadata?: Record<string, unknown> }
  ) =>
    request<{ contentItem: CourseContentItem }>(`/courses/${courseId}/groups/${groupId}/content/${contentItemId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  deleteGroupContentItem: (courseId: string, groupId: string, contentItemId: string) =>
    request<{ ok: true }>(`/courses/${courseId}/groups/${groupId}/content/${contentItemId}`, {
      method: "DELETE"
    }),
  assignGroupActivity: (courseId: string, groupId: string, input: CourseGroupActivityInput) =>
    request<{ assignment: CourseGroupActivityAssignment }>(`/courses/${courseId}/groups/${groupId}/activities`, {
      method: "POST",
      body: JSON.stringify(input)
    }),
  updateGroupActivityAssignment: (
    courseId: string,
    groupId: string,
    assignmentId: string,
    input: CourseGroupActivityUpdate
  ) =>
    request<{ assignment: CourseGroupActivityAssignment }>(`/courses/${courseId}/groups/${groupId}/activities/${assignmentId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),
  deleteGroupActivityAssignment: (courseId: string, groupId: string, assignmentId: string) =>
    request<{ ok: true }>(`/courses/${courseId}/groups/${groupId}/activities/${assignmentId}`, {
      method: "DELETE"
    }),
  groupCodingExerciseHiddenTests: (courseId: string, groupId: string, activityId: string) =>
    request<{ tests: CodingExerciseHiddenTest[]; referenceSolution: CodingExerciseReferenceSolution | null }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/coding-exercises/hidden-tests`
    ),
  saveGroupCodingExerciseHiddenTests: (
    courseId: string,
    groupId: string,
    activityId: string,
    input: {
      tests: Array<Omit<CodingExerciseHiddenTest, "orderIndex" | "metadata" | "createdAt" | "updatedAt"> & { orderIndex?: number }>;
      sampleTests: Array<{
        id: string;
        input: string;
        output: string;
        testCode: string;
        title: string;
        outputMatchMode: "exact" | "contains_lines" | "regex";
        containsLinesOrderMatters: boolean;
      }>;
      referenceSolution: string;
      privateConfig?: CodingExerciseReferenceSolution["privateConfig"];
      activityConfig?: Record<string, unknown>;
      validateOnly?: boolean;
      validationReceipt?: CodingExerciseValidationReceipt;
    }
  ) =>
    request<{ tests: CodingExerciseHiddenTest[]; referenceSolution: CodingExerciseReferenceSolution | null; validationReceipt?: CodingExerciseValidationReceipt }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/coding-exercises/hidden-tests`,
      {
        method: "PUT",
        body: JSON.stringify(input)
      }
    ),
  runGroupCodingExercise: (
    courseId: string,
    groupId: string,
    activityId: string,
    input: CodingExerciseResponseInput & {
      stdin?: string;
      expectedOutput?: string;
      testCode?: string;
      outputMatchMode?: "exact" | "contains_lines" | "regex";
      containsLinesOrderMatters?: boolean;
      compareOutput?: boolean;
    }
  ) =>
    request<{ execution: CodingExerciseExecution; practiceRuns?: CodingPracticeRunAllowance }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/coding-exercises/run`,
      {
        method: "POST",
        body: JSON.stringify(input)
      }
    ),
  groupCodingExerciseRuns: (courseId: string, groupId: string, activityId: string) =>
    request<{ executions: CodingExerciseExecution[]; practiceRuns?: CodingPracticeRunAllowance }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/coding-exercises/run`
    ),
  submitGroupCodingExercise: (courseId: string, groupId: string, activityId: string, input: CodingExerciseResponseInput) =>
    request<CodingExerciseSubmitResponse>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/coding-exercises/submit`,
      {
        method: "POST",
        body: JSON.stringify(input)
      }
    ),
  groupMcqFormativeFeedback: (courseId: string, groupId: string, activityId: string, answers: Record<string, string[]>) =>
    request<{ evaluation: { feedback: Record<string, unknown> } | null; grade: Record<string, unknown> }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/mcq/feedback`,
      { method: "POST", body: JSON.stringify({ answers }) }
    ),
  groupCodingExerciseSubmissions: (courseId: string, groupId: string, activityId: string) =>
    request<{ executions: CodingExerciseExecution[]; practiceRuns?: CodingPracticeRunAllowance }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/coding-exercises/submit`
    ),
  groupCodingExerciseHistory: (courseId: string, groupId: string, activityId: string) =>
    request<{ currentRuns: CodingExerciseExecution[]; attempts: CodingExerciseAttemptHistory[]; availability: CodingExerciseAttemptAvailability }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/coding-exercises/history`
    ),
  groupWebDesignExerciseTests: (courseId: string, groupId: string, activityId: string) =>
    request<{ tests: WebDesignExerciseTest[]; referenceBundle: WebDesignExerciseReferenceBundle | null }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/web-design-coding-exercises/tests`
    ),
  groupWebDesignExerciseExpectedResult: (courseId: string, groupId: string, activityId: string) =>
    request<{ imageDataUrl: string | null }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/web-design-coding-exercises/expected-result`
    ),
  saveGroupWebDesignExerciseTests: (
    courseId: string,
    groupId: string,
    activityId: string,
    input: {
      shouldCaptureExpectedResult?: boolean;
      shouldCropExpectedResult?: boolean;
      referenceFiles: WebDesignExerciseFile[];
      tests: Array<Omit<WebDesignExerciseTest, "orderIndex" | "createdAt" | "updatedAt" | "validationSummary">>;
    }
  ) =>
    request<{ tests: WebDesignExerciseTest[]; referenceBundle: WebDesignExerciseReferenceBundle | null }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/web-design-coding-exercises/tests`,
      {
        method: "PUT",
        body: JSON.stringify(input)
      }
    ),
  runGroupWebDesignExercise: (courseId: string, groupId: string, activityId: string, input: { files: WebDesignExerciseFile[] }) =>
    request<{ submission: WebDesignExerciseSubmission }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/web-design-coding-exercises/run`,
      {
        method: "POST",
        body: JSON.stringify(input)
      }
    ),
  groupWebDesignExerciseRuns: (courseId: string, groupId: string, activityId: string) =>
    request<{ submissions: WebDesignExerciseSubmission[] }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/web-design-coding-exercises/run`
    ),
  submitGroupWebDesignExercise: (courseId: string, groupId: string, activityId: string, input: { files: WebDesignExerciseFile[] }) =>
    request<{ submission: WebDesignExerciseSubmission }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/web-design-coding-exercises/submit`,
      {
        method: "POST",
        body: JSON.stringify(input)
      }
    ),
  groupWebDesignExerciseSubmissions: (courseId: string, groupId: string, activityId: string) =>
    request<{ submissions: WebDesignExerciseSubmission[] }>(
      `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityId}/web-design-coding-exercises/submit`
    )
};
