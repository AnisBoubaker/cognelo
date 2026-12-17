import { ActivityIpPolicySchema } from "./activity-ip";
export * from "./activity-ip";
import { SubmissionStagePoliciesSchema } from "./submission-stages";
import type { SystemErrorCode } from "./system-errors";
export * from "./system-errors";
export * from "./system-logs";
export * from "./submission-stages";
export * from "./activity-progress";
export * from "./activity-reports";
export * from "./work-inspection";
export * from "./material-references";
export * from "./ai-grading-runs";
export * from "./grading-review";
export * from "./evaluation-flags";
import { z } from "zod";
import { ExportUsageRightsTextSchema } from "./student-course-export";
import { TestLayoutSchema } from "./test-layout";
export * from "./test-layout";

// Zod 4 applies inner defaults through optional properties. Patch schemas must
// preserve omitted fields instead of resetting them to creation defaults.
function partialWithoutDefaults<T extends z.ZodRawShape>(schema: z.ZodObject<T>) {
  const strip = (field: z.ZodType): z.ZodType => {
    if (field instanceof z.ZodDefault || field instanceof z.ZodPrefault) return strip(field.unwrap() as z.ZodType);
    if (field instanceof z.ZodOptional) return strip(field.unwrap() as z.ZodType).optional();
    if (field instanceof z.ZodNullable) return strip(field.unwrap() as z.ZodType).nullable();
    return field;
  };
  return z.object(Object.fromEntries(Object.entries(schema.shape).map(([key, field]) => [key, strip(field as z.ZodType).optional()]))) as unknown as z.ZodObject<{ [K in keyof T]: z.ZodOptional<T[K]> }>;
}

export type { TestRegradeProgress, TestRegradeItemResult } from "./test-regrading";
export { TestItemReviewInputSchema, TestAttemptReviewInputSchema, type TestItemReviewInput, type TestAttemptReviewInput } from "./test-review";

export const RoleKeySchema = z.enum(["admin", "course_manager", "teacher", "student"]);
export type RoleKey = z.infer<typeof RoleKeySchema>;

export const CourseStatusSchema = z.enum(["draft", "published", "archived"]);
export type CourseStatus = z.infer<typeof CourseStatusSchema>;

export const CourseMembershipRoleSchema = z.enum(["owner", "teacher", "ta", "student"]);
export type CourseMembershipRole = z.infer<typeof CourseMembershipRoleSchema>;

export const CourseMembershipSourceSchema = z.enum(["explicit", "section_derived"]);
export type CourseMembershipSource = z.infer<typeof CourseMembershipSourceSchema>;

export const MaterialKindSchema = z.enum([
  "folder",
  "text",
  "markdown",
  "pdf",
  "link",
  "github_repo",
  "code_example",
  "dataset",
  "file",
  "module"
]);
export type MaterialKind = z.infer<typeof MaterialKindSchema>;

export const ActivityLifecycleSchema = z.enum(["draft", "published", "paused", "archived"]);
export type ActivityLifecycle = z.infer<typeof ActivityLifecycleSchema>;

export const CourseGroupStatusSchema = z.enum(["draft", "published"]);
export type CourseGroupStatus = z.infer<typeof CourseGroupStatusSchema>;

export const CourseGroupParticipantRoleSchema = z.enum(["teacher", "ta", "student"]);
export type CourseGroupParticipantRole = z.infer<typeof CourseGroupParticipantRoleSchema>;

export const AiAgentProviderSchema = z.enum(["ollama", "openai", "codex", "claude"]);
export type AiAgentProvider = z.infer<typeof AiAgentProviderSchema>;

export const AiAgentScopeSchema = z.enum(["personal", "global"]);
export type AiAgentScope = z.infer<typeof AiAgentScopeSchema>;

export const EmailDeliveryTransportSchema = z.enum(["smtp", "microsoft_graph"]);
export type EmailDeliveryTransport = z.infer<typeof EmailDeliveryTransportSchema>;

export const SmtpSecurityModeSchema = z.enum(["starttls", "tls", "none"]);
export type SmtpSecurityMode = z.infer<typeof SmtpSecurityModeSchema>;

export const UiLocaleSchema = z.enum(["en", "fr", "zh", "ar"]);
export type UiLocale = z.infer<typeof UiLocaleSchema>;

export const RecordIdSchema = z.string().trim().min(1).max(191);
export type RecordId = z.infer<typeof RecordIdSchema>;

export const ActivityBroadcastMessageInputSchema = z.object({
  body: z.string().trim().min(1).max(2000)
}).strict();
export type ActivityBroadcastMessageInput = z.infer<typeof ActivityBroadcastMessageInputSchema>;

export const ActivityMessageTestItemInputSchema = z.object({
  parentAttemptId: RecordIdSchema,
  testItemId: RecordIdSchema
}).strict();
export type ActivityMessageTestItemInput = z.infer<typeof ActivityMessageTestItemInputSchema>;

export const LearnerActivityMessageInputSchema = ActivityBroadcastMessageInputSchema.extend({
  testItem: ActivityMessageTestItemInputSchema.optional()
});

// A server-created snapshot; clients cannot supply an exercise title or number.
export const ActivityMessageTestItemContextSchema = z.object({
  testItemId: RecordIdSchema,
  activityId: RecordIdSchema,
  title: z.string(),
  exerciseNumber: z.number().int().positive()
}).strict();
export type ActivityMessageTestItemContext = z.infer<typeof ActivityMessageTestItemContextSchema>;


export const ActivityMessageDeletionInputSchema = z.union([
  z.object({ messageId: RecordIdSchema }).strict(),
  z.object({ broadcastId: RecordIdSchema }).strict()
]);
export type ActivityMessageDeletionInput = z.infer<typeof ActivityMessageDeletionInputSchema>;


export const NewPasswordSchema = z.string().min(8).max(72).refine((value) => new TextEncoder().encode(value).byteLength <= 72, "Passwords must contain at most 72 UTF-8 bytes.");

export const LoginInputSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(200)
});
export type LoginInput = z.infer<typeof LoginInputSchema>;

export const ActivateAccountInputSchema = z
  .object({
    email: z.string().email(),
    password: NewPasswordSchema,
    confirmPassword: z.string().min(8)
  })
  .superRefine((value, context) => {
    if (value.password !== value.confirmPassword) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["confirmPassword"],
        message: "Passwords must match."
      });
    }
  });
export type ActivateAccountInput = z.infer<typeof ActivateAccountInputSchema>;

export const UserProfileUpdateSchema = z.object({
  firstName: z.string().trim().min(1).max(120),
  lastName: z.string().trim().min(1).max(120)
});
export type UserProfileUpdate = z.infer<typeof UserProfileUpdateSchema>;

export const UserProfilePolicySchema = z.object({
  allowUserNameChanges: z.boolean()
}).strict();
export type UserProfilePolicy = z.infer<typeof UserProfilePolicySchema>;

export const AdminUserCreateSchema = z.object({
  email: z.string().trim().email().max(320),
  firstName: z.string().trim().min(1).max(120),
  lastName: z.string().trim().min(1).max(120),
  password: NewPasswordSchema,
  roles: z.array(RoleKeySchema).min(1).max(RoleKeySchema.options.length)
});
export type AdminUserCreate = z.infer<typeof AdminUserCreateSchema>;

export const AdminUserUpdateSchema = AdminUserCreateSchema.omit({ password: true });
export type AdminUserUpdate = z.infer<typeof AdminUserUpdateSchema>;

export const AdminUserPasswordResetSchema = z
  .object({
    password: NewPasswordSchema,
    confirmPassword: z.string().min(8).max(200)
  })
  .superRefine((value, context) => {
    if (value.password !== value.confirmPassword) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["confirmPassword"],
        message: "Passwords must match."
      });
    }
  });
export type AdminUserPasswordReset = z.infer<typeof AdminUserPasswordResetSchema>;

export const AdminUserFiltersSchema = z.object({
  role: RoleKeySchema.optional(),
  firstName: z.string().trim().max(120).optional(),
  lastName: z.string().trim().max(120).optional(),
  email: z.string().trim().max(320).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().refine((value) => [10, 25, 50, 100].includes(value), "Page size must be 10, 25, 50, or 100.").optional().default(10)
});
export type AdminUserFilters = z.infer<typeof AdminUserFiltersSchema>;

export const UserPasswordChangeSchema = z
  .object({
    currentPassword: z.string().min(8).max(200),
    newPassword: NewPasswordSchema,
    confirmNewPassword: z.string().min(8).max(200)
  })
  .superRefine((value, context) => {
    if (value.newPassword !== value.confirmNewPassword) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["confirmNewPassword"],
        message: "Passwords must match."
      });
    }
    if (value.currentPassword === value.newPassword) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["newPassword"],
        message: "The new password must be different from the current password."
      });
    }
  });
export type UserPasswordChange = z.infer<typeof UserPasswordChangeSchema>;

export const AiAgentModelSchema = z.object({
  model: z.string().trim().min(1).max(160).refine(value => !/[\u0000-\u001f\u007f]/.test(value), "Model names cannot contain control characters."),
  purpose: z.enum(["generation", "embedding"])
});
export type AiAgentModel = z.infer<typeof AiAgentModelSchema>;
export const AiModelSelectionSchema = z.object({ connectionId: RecordIdSchema, model: AiAgentModelSchema.shape.model }).strict();
export type AiModelSelection = z.infer<typeof AiModelSelectionSchema>;

/** Existing single-model connections remain usable; credentials are never copied into this catalog. */
export function aiAgentModels(connection: { model: string; models?: unknown; provider?: string }): AiAgentModel[] {
  const parsed = z.array(AiAgentModelSchema).max(100).safeParse(connection.models);
  const entries: AiAgentModel[] = parsed.success ? [...parsed.data] : [];
  if (!entries.some(entry => entry.model === connection.model)) entries.unshift({ model: connection.model, purpose: "generation" });
  if ((!parsed.success || !parsed.data.length) && (connection.provider === "openai" || connection.provider === "codex")) {
    if (!entries.some(entry => entry.model === "text-embedding-3-small" && entry.purpose === "embedding")) entries.push({ model: "text-embedding-3-small", purpose: "embedding" });
  }
  return [...new Map(entries.map(entry => [`${entry.purpose}:${entry.model}`, entry])).values()];
}

export const AiAgentConnectionInputSchema = z.object({
  displayName: z.string().trim().min(2).max(160),
  provider: AiAgentProviderSchema,
  model: AiAgentModelSchema.shape.model,
  models: z.array(AiAgentModelSchema).max(100).optional(),
  baseUrl: z.string().trim().url().max(500).refine((value) => {
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash;
    } catch { return false; }
  }, "Use an HTTP(S) base URL without credentials, query parameters, or fragments.").optional().nullable(),
  apiKey: z.string().trim().max(2000).optional().nullable(),
  scope: AiAgentScopeSchema.optional().default("personal"),
  isEnabled: z.boolean().optional().default(true)
});
export type AiAgentConnectionInput = z.infer<typeof AiAgentConnectionInputSchema>;

export const AiAgentConnectionUpdateSchema = partialWithoutDefaults(AiAgentConnectionInputSchema);
export type AiAgentConnectionUpdate = z.infer<typeof AiAgentConnectionUpdateSchema>;

export const AiAgentPreferencesInputSchema = z.object({
  questionAuthoringAiAgentConnectionId: RecordIdSchema.nullable().optional(),
  questionAuthoringModel: AiAgentModelSchema.shape.model.nullable().optional()
});
export type AiAgentPreferencesInput = z.infer<typeof AiAgentPreferencesInputSchema>;

const EmailSenderFields = {
  fromName: z.string().trim().min(1).max(160).refine((value) => !/[\r\n]/.test(value), "Sender name cannot contain line breaks."),
  fromEmail: z.string().trim().email().max(320)
};

export const EmailDeliveryConfigurationInputSchema = z.discriminatedUnion("transport", [
  z.object({
    ...EmailSenderFields,
    transport: z.literal("smtp"),
    smtpHost: z.string().trim().min(1).max(255),
    smtpPort: z.coerce.number().int().min(1).max(65535),
    smtpSecurity: SmtpSecurityModeSchema,
    smtpUsername: z.string().trim().max(320).optional().default(""),
    smtpPassword: z.string().max(2000).optional().default("")
  }),
  z.object({
    ...EmailSenderFields,
    transport: z.literal("microsoft_graph"),
    graphTenantId: z.string().trim().min(1).max(255).regex(/^[A-Za-z0-9.-]+$/, "Microsoft tenant ID is invalid."),
    graphClientId: z.string().trim().min(1).max(255).regex(/^[A-Za-z0-9.-]+$/, "Microsoft application ID is invalid."),
    graphClientSecret: z.string().max(2000).optional().default("")
  })
]);
export type EmailDeliveryConfigurationInput = z.infer<typeof EmailDeliveryConfigurationInputSchema>;

export const EmailTestInputSchema = z.object({
  recipientEmail: z.string().trim().email().max(320)
});
export type EmailTestInput = z.infer<typeof EmailTestInputSchema>;

export const ExecutionRunnerTypeSchema = z.enum(["judge0", "web_design", "sagemath"]);
export type ExecutionRunnerType = z.infer<typeof ExecutionRunnerTypeSchema>;

export const ExecutionRunnerConfigurationInputSchema = z.object({
  displayName: z.string().trim().min(1).max(160),
  baseUrl: z.string().trim().url().max(500).refine((value) => {
    try {
      const url = new URL(value);
      return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password;
    } catch {
      return false;
    }
  }, "Runner URL must use HTTP or HTTPS and must not contain credentials."),
  authHeader: z.string().trim().max(160).regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]*$/, "Authentication header is invalid.").optional().default(""),
  authToken: z.string().max(2000).optional().default(""),
  isEnabled: z.boolean().optional().default(true),
  settings: z.object({
    enablePerProcessAndThreadLimits: z.boolean().optional().default(true)
  }).prefault({ enablePerProcessAndThreadLimits: true })
}).superRefine((value, context) => {
  if (value.authToken && !value.authHeader) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["authHeader"],
      message: "An authentication header is required when a token is provided."
    });
  }
});
export type ExecutionRunnerConfigurationInput = z.infer<typeof ExecutionRunnerConfigurationInputSchema>;

export const EmailVerificationCodeInputSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, "Verification code must contain exactly six digits.")
});
export type EmailVerificationCodeInput = z.infer<typeof EmailVerificationCodeInputSchema>;

export const EmailVerificationRequestSchema = z.object({
  locale: UiLocaleSchema.optional().default("en")
});
export type EmailVerificationRequest = z.infer<typeof EmailVerificationRequestSchema>;

export const ActivityPluginInstallationUpdateSchema = z.union([
  z.object({ action: z.literal("activate"), restoreBackupId: z.string().cuid().optional().nullable() }),
  z.object({ action: z.literal("deactivate") }),
  z.object({ isEnabled: z.boolean() })
]);
export type ActivityPluginInstallationUpdate = z.infer<typeof ActivityPluginInstallationUpdateSchema>;

export const ContentTypePluginInstallationUpdateSchema = z.union([
  z.object({ action: z.literal("activate"), restoreBackupId: z.string().cuid().optional().nullable() }),
  z.object({ action: z.literal("deactivate") }),
  z.object({ isEnabled: z.boolean() })
]);
export type ContentTypePluginInstallationUpdate = z.infer<typeof ContentTypePluginInstallationUpdateSchema>;

export const CourseInputSchema = z.object({
  subjectId: RecordIdSchema,
  title: z.string().min(2).max(160),
  description: z.string().max(4000).optional().default(""),
  status: CourseStatusSchema.optional().default("draft")
});
export type CourseInput = z.infer<typeof CourseInputSchema>;

export const StudentContentLayoutSchema = z.enum(["accordion", "folder_tabs"]);
export type StudentContentLayout = z.infer<typeof StudentContentLayoutSchema>;

export const CourseUpdateSchema = partialWithoutDefaults(CourseInputSchema).extend({
  studentContentLayout: StudentContentLayoutSchema.optional(),
  studentCourseExportEnabled: z.boolean().optional(),
  studentCourseExportUsageRights: ExportUsageRightsTextSchema.nullable().optional(),
  studentCourseExportConfidential: z.boolean().optional()
});
export type CourseUpdate = z.infer<typeof CourseUpdateSchema>;

export const CourseSettingsInputSchema = z.object({
  studentSupportAiAgentConnectionId: RecordIdSchema.nullable().optional(),
  studentSupportAiAgentModel: AiAgentModelSchema.shape.model.nullable().optional(),
  assessmentFeedbackAiAgentModel: AiAgentModelSchema.shape.model.nullable().optional(),
  automaticFeedbackEnabled: z.boolean().optional().default(false),
  assessmentFeedbackAiAgentConnectionId: RecordIdSchema.nullable().optional()
}).superRefine((value, context) => {
  if (value.automaticFeedbackEnabled && !value.assessmentFeedbackAiAgentConnectionId) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "An assessment-feedback AI agent is required when automatic feedback is enabled.",
      path: ["assessmentFeedbackAiAgentConnectionId"]
    });
  }
});
export type CourseSettingsInput = z.infer<typeof CourseSettingsInputSchema>;

export const SubjectTeachingLanguageSchema = UiLocaleSchema;
export type SubjectTeachingLanguage = z.infer<typeof SubjectTeachingLanguageSchema>;

export const subjectMultipleProgrammingLanguages = "multiple" as const;
export const SubjectProgrammingLanguageSchema = z.string().trim().min(1).max(80).regex(/^[a-z0-9][a-z0-9-]*$/);
export type SubjectProgrammingLanguage = z.infer<typeof SubjectProgrammingLanguageSchema>;

export const SubjectInputSchema = z.object({
  title: z.string().min(2).max(160),
  description: z.string().max(4000).optional().default(""),
  teachingLanguage: SubjectTeachingLanguageSchema.default("en"),
  programmingLanguage: SubjectProgrammingLanguageSchema.nullable().optional().default(null),
  metadata: z.record(z.string(), z.unknown()).prefault({})
});
export type SubjectInput = z.infer<typeof SubjectInputSchema>;

export const SubjectKnowledgeSkillInputSchema = z.object({
  id: z.string().min(1).max(160),
  title: z.string().trim().min(1).max(1000),
  position: z.number().int().min(0).max(9999),
  active: z.boolean().optional().default(true)
});
export type SubjectKnowledgeSkillInput = z.infer<typeof SubjectKnowledgeSkillInputSchema>;

export const SubjectKnowledgeMisconceptionInputSchema = z.object({
  id: z.string().min(1).max(160),
  title: z.string().trim().min(1).max(1000),
  position: z.number().int().min(0).max(9999),
  active: z.boolean().optional().default(true)
});
export type SubjectKnowledgeMisconceptionInput = z.infer<typeof SubjectKnowledgeMisconceptionInputSchema>;

export const SubjectKnowledgeConceptInputSchema = z.object({
  title: z.string().trim().min(1).max(160),
  skills: z.string().max(4000).optional().default("").transform((value) =>
    value.split(/\r?\n/).map((skill) => skill.trim()).filter(Boolean).join("\n")
  ),
  misconceptions: z.preprocess((value) => value ?? [], z.array(z.string().trim().min(1).max(1000)).max(200)).default([]),
  positionX: z.number().finite().optional().default(0),
  positionY: z.number().finite().optional().default(0),
  skillRecords: z.array(SubjectKnowledgeSkillInputSchema).max(200).optional(),
  misconceptionRecords: z.array(SubjectKnowledgeMisconceptionInputSchema).max(200).optional()
});
export type SubjectKnowledgeConceptInput = z.infer<typeof SubjectKnowledgeConceptInputSchema>;

export const SubjectKnowledgeConceptUpdateSchema = partialWithoutDefaults(SubjectKnowledgeConceptInputSchema);
export type SubjectKnowledgeConceptUpdate = z.infer<typeof SubjectKnowledgeConceptUpdateSchema>;

export const SubjectKnowledgeSkillDeletionSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("remove") }),
  z.object({ mode: z.literal("replace"), replacementSkillId: RecordIdSchema })
]);
export type SubjectKnowledgeSkillDeletion = z.infer<typeof SubjectKnowledgeSkillDeletionSchema>;

export const SubjectKnowledgeMisconceptionDeletionSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("remove") }),
  z.object({ mode: z.literal("replace"), replacementMisconceptionId: RecordIdSchema })
]);
export type SubjectKnowledgeMisconceptionDeletion = z.infer<typeof SubjectKnowledgeMisconceptionDeletionSchema>;

export const SubjectKnowledgeHandleSchema = z.enum(["top", "right", "bottom", "left"]);

export const SubjectKnowledgePrerequisiteInputSchema = z.object({
  sourceConceptId: RecordIdSchema,
  requiredConceptId: RecordIdSchema,
  sourceHandle: SubjectKnowledgeHandleSchema.nullable().optional(),
  targetHandle: SubjectKnowledgeHandleSchema.nullable().optional()
}).refine((value) => value.sourceConceptId !== value.requiredConceptId, {
  message: "A concept cannot require itself."
});
export type SubjectKnowledgePrerequisiteInput = z.infer<typeof SubjectKnowledgePrerequisiteInputSchema>;

export const SubjectKnowledgeGraphDraftSchema = z.object({
  concepts: z.array(SubjectKnowledgeConceptInputSchema.extend({ id: z.string().min(1).max(160) })).max(200),
  prerequisites: z.array(z.object({
    id: z.string().min(1).max(160),
    sourceConceptId: z.string().min(1).max(160),
    requiredConceptId: z.string().min(1).max(160),
    sourceHandle: SubjectKnowledgeHandleSchema.nullable().optional(),
    targetHandle: SubjectKnowledgeHandleSchema.nullable().optional()
  })).max(2000)
});
export type SubjectKnowledgeGraphDraft = z.infer<typeof SubjectKnowledgeGraphDraftSchema>;

export const SubjectKnowledgeGraphDeletionsSchema = z.object({
  conceptIds: z.array(RecordIdSchema).max(200).refine((ids) => new Set(ids).size === ids.length, "Concept deletion identifiers must be unique."),
  skillIds: z.array(RecordIdSchema).max(40000).refine((ids) => new Set(ids).size === ids.length, "Skill deletion identifiers must be unique."),
  misconceptionIds: z.array(RecordIdSchema).max(40000).refine((ids) => new Set(ids).size === ids.length, "Misconception deletion identifiers must be unique.").default([])
});
export type SubjectKnowledgeGraphDeletions = z.infer<typeof SubjectKnowledgeGraphDeletionsSchema>;

export const SubjectUpdateSchema = partialWithoutDefaults(SubjectInputSchema).extend({
  knowledgeGraph: SubjectKnowledgeGraphDraftSchema.optional(),
  knowledgeGraphDeletions: SubjectKnowledgeGraphDeletionsSchema.optional()
}).superRefine((value, context) => {
  if (value.knowledgeGraphDeletions && !value.knowledgeGraph) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["knowledgeGraphDeletions"], message: "Knowledge graph deletions require a graph draft." });
  }
});
export type SubjectUpdate = z.infer<typeof SubjectUpdateSchema>;

export const SubjectKnowledgeGraphGenerationInputSchema = z.object({
  description: z.string().min(10).max(4000),
  directions: z.string().max(4000).optional().default(""),
  maxConcepts: z.number().int().min(1).max(50).default(12),
  teachingLanguage: SubjectTeachingLanguageSchema.optional(),
  mode: z.enum(["new", "iterate"]).default("new"),
  existingGraph: SubjectKnowledgeGraphDraftSchema.optional()
}).superRefine((value, context) => {
  if (value.mode === "iterate" && !value.existingGraph?.concepts.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["existingGraph"], message: "Iteration requires a non-empty existing graph." });
  }
});
export type SubjectKnowledgeGraphGenerationInput = z.infer<typeof SubjectKnowledgeGraphGenerationInputSchema>;

export const ActivityBankAccessChangeSchema = z.object({
  userId: RecordIdSchema,
  revision: z.string().uuid().nullable(),
  rights: z.object({
    canEdit: z.boolean(),
    canCreate: z.boolean(),
    canDelete: z.boolean()
  }).strict().refine(value => value.canEdit || !(value.canCreate || value.canDelete), {
    message: "Create and Delete require Edit."
  }).nullable()
}).strict();
export type ActivityBankAccessChange = z.infer<typeof ActivityBankAccessChangeSchema>;
export type ActivityBankRights = NonNullable<ActivityBankAccessChange["rights"]>;

export const ActivityBankInputSchema = z.object({
  subjectId: RecordIdSchema,
  title: z.string().min(2).max(160),
  description: z.string().max(4000).optional().default(""),
  ownerId: RecordIdSchema.optional(),
  metadata: z.record(z.string(), z.unknown()).prefault({})
});
export type ActivityBankInput = z.infer<typeof ActivityBankInputSchema>;

export const ActivityBankUpdateSchema = partialWithoutDefaults(ActivityBankInputSchema);
export type ActivityBankUpdate = z.infer<typeof ActivityBankUpdateSchema>;

export const ActivityBankFolderInputSchema = z.object({
  title: z.string().trim().min(1).max(160),
  parentId: RecordIdSchema.nullable().optional(),
  position: z.number().int().min(0).optional()
});
export type ActivityBankFolderInput = z.infer<typeof ActivityBankFolderInputSchema>;

export const ActivityBankFolderUpdateSchema = partialWithoutDefaults(ActivityBankFolderInputSchema).refine(
  (value) => Object.values(value).some((field) => field !== undefined),
  { message: "At least one folder field is required." }
);
export type ActivityBankFolderUpdate = z.infer<typeof ActivityBankFolderUpdateSchema>;

export const ActivityBankDeleteSchema = z.object({
  action: z.enum(["move", "delete"]),
  targetActivityBankId: RecordIdSchema.optional(),
  force: z.boolean().optional().default(false)
}).superRefine((value, context) => {
  if (value.action === "move" && !value.targetActivityBankId) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["targetActivityBankId"],
      message: "A destination activity bank is required when moving activities."
    });
  }
});
export type ActivityBankDelete = z.infer<typeof ActivityBankDeleteSchema>;

export const ActivityKnowledgeConceptSelectionSchema = z.object({
  conceptId: RecordIdSchema,
  selectsAllSkills: z.boolean(),
  selectedSkills: z.array(z.string().trim().min(1).max(1000)).max(200).refine((skills) => new Set(skills).size === skills.length, {
    message: "Selected skills must be unique."
  }),
  selectedSkillIds: z.array(RecordIdSchema).max(200).refine((ids) => new Set(ids).size === ids.length, {
    message: "Selected skill identifiers must be unique."
  }).optional(),
  selectedMisconceptions: z.array(z.string().trim().min(1).max(1000)).max(200).refine((items) => new Set(items).size === items.length, {
    message: "Selected misconceptions must be unique."
  }).optional(),
  selectedMisconceptionIds: z.array(RecordIdSchema).max(200).refine((ids) => new Set(ids).size === ids.length, {
    message: "Selected misconception identifiers must be unique."
  }).optional()
}).refine((selection) => selection.selectsAllSkills || (selection.selectedSkillIds?.length ?? 0) > 0 || selection.selectedSkills.length > 0 || (selection.selectedMisconceptionIds?.length ?? 0) > 0 || (selection.selectedMisconceptions?.length ?? 0) > 0, {
  message: "A concept selection must select the concept or at least one skill or misconception."
});
export type ActivityKnowledgeConceptSelection = z.infer<typeof ActivityKnowledgeConceptSelectionSchema>;

const ActivityDescriptionSchema = z.string().max(30000);

export const BankActivityInputSchema = z.object({
  activityTypeKey: z.string().min(2).max(80),
  title: z.string().min(2).max(180),
  description: ActivityDescriptionSchema.optional().default(""),
  lifecycle: ActivityLifecycleSchema.optional().default("draft"),
  config: z.record(z.string(), z.unknown()).prefault({}),
  metadata: z.record(z.string(), z.unknown()).prefault({}),
  knowledgeConceptIds: z.array(RecordIdSchema).max(200).refine((ids) => new Set(ids).size === ids.length, {
    message: "Knowledge concept identifiers must be unique."
  }).optional(),
  knowledgeConceptSelections: z.array(ActivityKnowledgeConceptSelectionSchema).max(200).refine(
    (selections) => new Set(selections.map((selection) => selection.conceptId)).size === selections.length,
    { message: "Knowledge concept selections must be unique by concept." }
  ).optional(),
  position: z.number().int().min(0).optional().default(0),
  folderId: RecordIdSchema.nullable().optional()
});
export type BankActivityInput = z.infer<typeof BankActivityInputSchema>;

export const BankActivityUpdateSchema = partialWithoutDefaults(BankActivityInputSchema);
export type BankActivityUpdate = z.infer<typeof BankActivityUpdateSchema>;

export const BankActivityPlacementUpdateSchema = z.object({
  folderId: RecordIdSchema.nullable().optional(),
  position: z.number().int().min(0).optional()
}).refine(
  (value) => value.folderId !== undefined || value.position !== undefined,
  { message: "A folder or position is required." }
);
export type BankActivityPlacementUpdate = z.infer<typeof BankActivityPlacementUpdateSchema>;

export const BankActivityMoveSchema = z.object({
  targetActivityBankId: RecordIdSchema
});
export type BankActivityMove = z.infer<typeof BankActivityMoveSchema>;

export const BankActivityDuplicateSchema = z.object({
  title: z.string().trim().min(2).max(160)
});
export type BankActivityDuplicate = z.infer<typeof BankActivityDuplicateSchema>;

export const BankActivityDeleteSchema = z.object({
  force: z.boolean().optional().default(false)
});
export type BankActivityDelete = z.infer<typeof BankActivityDeleteSchema>;

export const CourseGroupInputSchema = z.object({
  title: z.string().min(2).max(160)
});
export type CourseGroupInput = z.infer<typeof CourseGroupInputSchema>;

export const StudentTeamInputSchema = z.object({
  id: z.string().min(1).optional(),
  title: z.string().trim().min(1).max(120),
  capacity: z.number().int().min(0).max(5000).default(4),
  participantIds: z.array(z.string().min(1)).max(5000).default([])
});

export const StudentGroupingAssignmentMethodSchema = z.enum(["manual", "random", "student_choice"]);
export type StudentGroupingAssignmentMethod = z.infer<typeof StudentGroupingAssignmentMethodSchema>;

const StudentGroupingBaseSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).default(""),
  visibleToStudents: z.boolean().default(true),
  assignmentMethod: StudentGroupingAssignmentMethodSchema.optional(),
  studentChoiceEnabled: z.boolean().default(false),
  choiceOpensAt: z.string().datetime().nullable().default(null),
  choiceClosesAt: z.string().datetime().nullable().default(null),
  allowChoiceChanges: z.boolean().default(false),
  teams: z.array(StudentTeamInputSchema).max(500).default([])
});
function validateStudentChoiceDates(value: { choiceOpensAt: string | null; choiceClosesAt: string | null }, context: z.RefinementCtx) {
  if (value.choiceOpensAt && value.choiceClosesAt && new Date(value.choiceOpensAt) >= new Date(value.choiceClosesAt)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["choiceClosesAt"], message: "The closing date must be after the opening date." });
  }
}
function normalizeStudentGroupingMethod<T extends { assignmentMethod?: StudentGroupingAssignmentMethod; studentChoiceEnabled: boolean }>(value: T) {
  // Keep older clients that only send the choice flag working. The explicit method is authoritative.
  const assignmentMethod = value.assignmentMethod ?? (value.studentChoiceEnabled ? "student_choice" : "manual");
  return { ...value, assignmentMethod, studentChoiceEnabled: assignmentMethod === "student_choice" };
}
export const StudentGroupingInputSchema = StudentGroupingBaseSchema.superRefine(validateStudentChoiceDates).transform(normalizeStudentGroupingMethod);
export type StudentGroupingInput = z.infer<typeof StudentGroupingInputSchema>;
export const StudentGroupingUpdateSchema = StudentGroupingBaseSchema.extend({
  visibleToStudents: z.boolean().optional(),
  revision: z.number().int().positive()
}).superRefine(validateStudentChoiceDates).transform(normalizeStudentGroupingMethod);
export type StudentGroupingUpdate = z.infer<typeof StudentGroupingUpdateSchema>;
export const StudentGroupingDeleteSchema = z.object({ revision: z.number().int().positive() });
export const StudentTeamChoiceSchema = z.object({ teamId: z.string().min(1) }).strict();
export type StudentGroupingStudent = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
};
export type StudentGroupingDto = Omit<StudentGroupingInput, "teams"> & {
  id: string;
  groupId: string;
  revision: number;
  teams: Array<{ id: string; title: string; capacity: number; participantIds: string[] }>;
};
export type StudentTeamChoiceState = "disabled" | "upcoming" | "closed" | "locked" | "open";
export type MyStudentGroupingDto = {
  id: string;
  title: string;
  ownTeamId: string | null;
  choiceState: StudentTeamChoiceState;
  choiceOpensAt: string | null;
  choiceClosesAt: string | null;
  allowChoiceChanges: boolean;
  teams: Array<{ id: string; title: string; capacity: number; members: Array<{ name: string; isSelf: boolean }> }>;
};

export const CourseGroupUpdateSchema = z
  .object({
    title: z.string().min(2).max(160).optional(),
    status: CourseGroupStatusSchema.optional(),
    availableFrom: z.string().datetime().nullable().optional(),
    availableUntil: z.string().datetime().nullable().optional()
  })
  .superRefine((value, context) => {
    if (value.availableFrom && value.availableUntil && new Date(value.availableUntil) < new Date(value.availableFrom)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["availableUntil"],
        message: "The availability end must be after the start."
      });
    }
  });
export type CourseGroupUpdate = z.infer<typeof CourseGroupUpdateSchema>;

const CourseMaterialBaseSchema = z.object({
  title: z.string().min(2).max(180),
  kind: MaterialKindSchema,
  parentId: RecordIdSchema.nullable().optional(),
  body: z.string().max(20000).optional(),
  url: z.string().trim().url().refine((value) => {
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
    } catch { return false; }
  }, "Use an HTTP(S) URL without embedded credentials.").optional(),
  metadata: z.record(z.string(), z.unknown()).prefault({}),
  position: z.number().int().min(0).optional().default(0)
});

function validateCourseMaterialUrl(value: { kind?: MaterialKind; url?: string }, context: z.RefinementCtx) {
  if (value.kind === "github_repo" && value.url) {
    let host: string;
    try { host = new URL(value.url).host.toLowerCase(); }
    catch { return; } // The URL field reports malformed input as a validation error.
    if (host !== "github.com" && !host.endsWith(".github.com")) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["url"],
        message: "GitHub repository material must use a github.com URL."
      });
    }
  }
}

function validateCourseMaterialCreate(value: { kind?: MaterialKind; url?: string }, context: z.RefinementCtx) {
  validateCourseMaterialUrl(value, context);
}

export const CourseMaterialInputSchema = CourseMaterialBaseSchema.superRefine(validateCourseMaterialCreate);
export type CourseMaterialInput = z.infer<typeof CourseMaterialInputSchema>;

export const CourseMaterialUpdateSchema = partialWithoutDefaults(CourseMaterialBaseSchema).superRefine(validateCourseMaterialUrl);
export type CourseMaterialUpdate = z.infer<typeof CourseMaterialUpdateSchema>;

export const CourseGroupMaterialInputSchema = CourseMaterialBaseSchema.superRefine(validateCourseMaterialCreate);
export type CourseGroupMaterialInput = z.infer<typeof CourseGroupMaterialInputSchema>;

export const CourseGroupMaterialUpdateSchema = partialWithoutDefaults(CourseMaterialBaseSchema).superRefine(validateCourseMaterialUrl);
export type CourseGroupMaterialUpdate = z.infer<typeof CourseGroupMaterialUpdateSchema>;

export const CourseContentPlacementInputSchema = z.object({
  parentId: RecordIdSchema.nullable().optional(),
  titleSnapshot: z.string().trim().min(1).max(180).nullable().optional(),
  isVisible: z.boolean().optional().default(true),
  position: z.number().int().min(0).optional(),
  metadata: z.record(z.string(), z.unknown()).prefault({})
});
export type CourseContentPlacementInput = z.infer<typeof CourseContentPlacementInputSchema>;

export const ActivityInputSchema = z.object({
  bankActivityId: RecordIdSchema.optional(),
  activityVersionId: RecordIdSchema.optional(),
  activityTypeKey: z.string().min(2).max(80),
  title: z.string().min(2).max(180),
  description: ActivityDescriptionSchema.optional().default(""),
  lifecycle: ActivityLifecycleSchema.optional().default("draft"),
  config: z.record(z.string(), z.unknown()).prefault({}),
  metadata: z.record(z.string(), z.unknown()).prefault({}),
  knowledgeConceptIds: z.array(RecordIdSchema).max(200).refine((ids) => new Set(ids).size === ids.length, {
    message: "Knowledge concept identifiers must be unique."
  }).optional(),
  knowledgeConceptSelections: z.array(ActivityKnowledgeConceptSelectionSchema).max(200).refine(
    (selections) => new Set(selections.map((selection) => selection.conceptId)).size === selections.length,
    { message: "Knowledge concept selections must be unique by concept." }
  ).optional(),
  position: z.number().int().min(0).optional().default(0),
  contentPlacement: CourseContentPlacementInputSchema.optional()
});
export type ActivityInput = z.infer<typeof ActivityInputSchema>;

export const CourseActivityDuplicateSchema = z.object({
  title: z.string().trim().min(2).max(180),
  contentItemId: RecordIdSchema
});
export type CourseActivityDuplicate = z.infer<typeof CourseActivityDuplicateSchema>;

export const CourseActivityBankSyncSchema = z.object({
  action: z.enum(["retrieve_original", "retrieve_latest", "publish_to_bank"])
});
export type CourseActivityBankSync = z.infer<typeof CourseActivityBankSyncSchema>;

export type ActivityVersionDiffChange = {
  path: string;
  kind: "added" | "removed" | "changed";
  before?: unknown;
  after?: unknown;
};

export type ActivityVersionDiffField =
  | { kind: "text"; key: string; label: string; before: string; after: string }
  | { kind: "list"; key: string; label: string; before: string[]; after: string[] }
  | { kind: "structured"; key: string; label: string; changes: ActivityVersionDiffChange[] };

export type ActivityVersionDiffSection = {
  key: string;
  title: string;
  fields: ActivityVersionDiffField[];
};

export type ActivityVersionDiff = {
  fromVersion: { id: string; versionNumber: number; createdAt: string };
  toVersion: { id: string; versionNumber: number; createdAt: string };
  sections: ActivityVersionDiffSection[];
  changeCount: number;
};

export const CourseContentDuplicateSchema = z.object({
  title: z.string().trim().min(1).max(180)
});
export type CourseContentDuplicate = z.infer<typeof CourseContentDuplicateSchema>;

export const LiveActivityChangeSchema = z.object({
  confirmActiveStudents: z.boolean().optional(),
  studentMessage: z.string().trim().max(4000).optional()
});
export const ReplaceTestAiGradingInstructionsSchema = z.object({
  instructions: z.string().trim().min(1).max(8000),
  expectedRevision: z.string().min(1),
  ...LiveActivityChangeSchema.shape
}).strict();
export type TestAiGradingInstructions = {
  revision: string;
  items: Array<{ testItemId: string; activityId: string; title: string; instructions: string }>;
};

export const ActivityUpdateSchema = partialWithoutDefaults(ActivityInputSchema).extend(LiveActivityChangeSchema.shape);
export type ActivityUpdate = z.infer<typeof ActivityUpdateSchema>;

export const TestSettingsSchema = z.object({
  layout: TestLayoutSchema.optional(),
  timeLimitMinutes: z.number().int().positive().max(1440).nullable().optional().default(null),
  navigationMode: z.enum(["free", "sequential"]).optional().default("free"),
  randomizeItems: z.boolean().optional().default(false),
  allowResume: z.boolean().optional().default(true)
});
export type TestSettings = z.infer<typeof TestSettingsSchema>;

export const TestCreateSchema = z.object({
  title: z.string().trim().min(2).max(180),
  description: z.string().max(4000).optional().default(""),
  lifecycle: ActivityLifecycleSchema.optional().default("draft"),
  position: z.number().int().min(0).optional().default(0),
  settings: TestSettingsSchema.omit({ layout: true }).strict().prefault({}),
  contentPlacement: CourseContentPlacementInputSchema.optional()
});
export type TestCreate = z.infer<typeof TestCreateSchema>;

export const TestUpdateSchema = z.object({
  ...LiveActivityChangeSchema.shape,
  expectedLayout: TestLayoutSchema.optional(),
  title: z.string().trim().min(2).max(180).optional(),
  description: z.string().max(4000).optional(),
  lifecycle: ActivityLifecycleSchema.optional(),
  settings: partialWithoutDefaults(TestSettingsSchema).optional()
});
export type TestUpdate = z.infer<typeof TestUpdateSchema>;

export const BankTestCreateSchema = z.object({
  title: z.string().trim().min(2).max(180),
  description: z.string().max(4000).optional().default(""),
  lifecycle: ActivityLifecycleSchema.optional().default("draft"),
  position: z.number().int().min(0).optional().default(0),
  folderId: RecordIdSchema.nullable().optional(),
  settings: TestSettingsSchema.omit({ layout: true }).strict().prefault({})
});
export type BankTestCreate = z.infer<typeof BankTestCreateSchema>;

export const BankTestUpdateSchema = z.object({
  expectedLayout: TestLayoutSchema.optional(),
  title: z.string().trim().min(2).max(180).optional(),
  description: z.string().max(4000).optional(),
  lifecycle: ActivityLifecycleSchema.optional(),
  settings: partialWithoutDefaults(TestSettingsSchema).optional()
});
export type BankTestUpdate = z.infer<typeof BankTestUpdateSchema>;

export const TestFromBankCreateSchema = z.object({
  bankActivityId: RecordIdSchema,
  activityVersionId: RecordIdSchema.optional(),
  lifecycle: ActivityLifecycleSchema.optional().default("draft"),
  position: z.number().int().min(0).optional().default(0),
  contentPlacement: CourseContentPlacementInputSchema.optional()
});
export type TestFromBankCreate = z.infer<typeof TestFromBankCreateSchema>;

export const CourseTestPublishToBankSchema = z.object({
  activityBankId: RecordIdSchema,
  title: z.string().trim().min(2).max(180).optional()
});
export type CourseTestPublishToBank = z.infer<typeof CourseTestPublishToBankSchema>;

export const TestDuplicateSchema = z.object({
  title: z.string().trim().min(2).max(180).optional(),
  contentItemId: RecordIdSchema.optional()
});
export type TestDuplicate = z.infer<typeof TestDuplicateSchema>;

const TestItemSettingsSchema = z.object({
  ...LiveActivityChangeSchema.shape,
  pointsPossible: z.number().positive().max(100000).optional().default(1),
  isRequired: z.boolean().optional().default(true),
  position: z.number().int().min(0).optional(),
  metadata: z.record(z.string(), z.unknown()).prefault({})
});

export const TestItemCreateSchema = z.discriminatedUnion("source", [
  TestItemSettingsSchema.extend({
    source: z.literal("bank"),
    bankActivityId: RecordIdSchema,
    activityVersionId: RecordIdSchema.optional()
  }),
  TestItemSettingsSchema.extend({
    source: z.literal("local"),
    activityTypeKey: z.string().min(2).max(80),
    title: z.string().trim().min(2).max(180),
    description: z.string().max(4000).optional().default(""),
    lifecycle: ActivityLifecycleSchema.optional().default("draft"),
    config: z.record(z.string(), z.unknown()).prefault({}),
    activityMetadata: z.record(z.string(), z.unknown()).prefault({})
  })
]);
export type TestItemCreate = z.infer<typeof TestItemCreateSchema>;

export const TestItemUpdateSchema = z.object({
  ...LiveActivityChangeSchema.shape,
  pointsPossible: z.number().positive().max(100000).optional(),
  isRequired: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
  metadata: z.record(z.string(), z.unknown()).optional()
});
export type TestItemUpdate = z.infer<typeof TestItemUpdateSchema>;

export const GradebookItemSettingsInputSchema = z.object({
  pointsPossible: z.number().positive().max(100000).optional(),
  gradingMode: z.enum(["points", "pass_fail"]).optional(),
  passThresholdPoints: z.number().min(0).max(100000).nullable().optional(),
  passThresholdOutOf: z.number().positive().max(100000).nullable().optional(),
  attemptLimitMode: z.enum(["unlimited", "max_attempts", "until_due"]).optional(),
  maxAttempts: z.number().int().positive().max(1000).nullable().optional(),
  gradeStrategy: z.enum(["latest", "best", "first", "weighted_average"]).optional(),
  dropLowestAttempt: z.boolean().optional()
});
export type GradebookItemSettingsInput = z.infer<typeof GradebookItemSettingsInputSchema>;

export const CourseGroupActivityInputSchema = z.object({
  activityId: RecordIdSchema,
  availableFrom: z.string().datetime().nullable().optional(),
  availableUntil: z.string().datetime().nullable().optional(),
  config: z.record(z.string(), z.unknown()).prefault({}),
  metadata: z.record(z.string(), z.unknown()).prefault({}),
  gradebookSettings: GradebookItemSettingsInputSchema.optional(),
  position: z.number().int().min(0).optional().default(0),
  contentPlacement: CourseContentPlacementInputSchema.optional()
});
export type CourseGroupActivityInput = z.infer<typeof CourseGroupActivityInputSchema>;

export const AssignedActivityAssessmentModeSchema = z.enum(["formative", "formative_ai", "summative"]);
export type AssignedActivityAssessmentMode = z.infer<typeof AssignedActivityAssessmentModeSchema>;

export const ActivityAssignmentOverrideFieldSchema = z.enum([
  "availableFrom",
  "availableUntil",
  "timeLimit",
  "visibility",
  "requireSafeExamBrowser",
  "gradeChallenges",
  "pointsPossible",
  "grading",
  "attempts",
  "gradeStrategy"
]);
export type ActivityAssignmentOverrideField = z.infer<typeof ActivityAssignmentOverrideFieldSchema>;

export const ActivityAssignmentOverrideValuesSchema = z.object({
  submissionStages: SubmissionStagePoliciesSchema.optional(),
  overrideFields: z.array(ActivityAssignmentOverrideFieldSchema).max(10).refine(
    (fields) => new Set(fields).size === fields.length,
    { message: "Override fields must be unique." }
  ).optional().default([]),
  availableFrom: z.string().datetime().nullable().optional(),
  availableUntil: z.string().datetime().nullable().optional(),
  timeLimitMinutes: z.number().int().positive().max(1440).nullable().optional(),
  requireSafeExamBrowser: z.boolean().optional(),
  gradeChallengesEnabled: z.boolean().optional(),
  gradebookSettings: GradebookItemSettingsInputSchema.optional(),
  contentPlacement: CourseContentPlacementInputSchema.optional()
});
export const ActivityAssignmentExceptionSchema = ActivityAssignmentOverrideValuesSchema.extend({
  teamId: RecordIdSchema.nullable().optional(),
  participantId: RecordIdSchema.nullable().optional()
}).superRefine((value, context) => {
  if (Boolean(value.teamId) === Boolean(value.participantId)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Choose exactly one team or student for an exception." });
  }
});
export type ActivityAssignmentExceptionInput = z.infer<typeof ActivityAssignmentExceptionSchema>;
export const CourseActivityGroupAssignmentSettingsSchema = ActivityAssignmentOverrideValuesSchema.extend({
  groupId: RecordIdSchema,
  assigned: z.boolean(),
  teamGroupingId: RecordIdSchema.nullable().optional(),
  allowIndividualSubmission: z.boolean().optional(),
  exceptions: z.array(ActivityAssignmentExceptionSchema).max(5000).refine(
    (values) => new Set(values.map((value) => value.teamId ? `team:${value.teamId}` : `student:${value.participantId}`)).size === values.length,
    { message: "Each team or student can have only one exception per activity." }
  ).optional()
});
export type CourseActivityGroupAssignmentSettings = z.infer<typeof CourseActivityGroupAssignmentSettingsSchema>;

export const SebQuitPolicyInputSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("shared"), password: z.string().max(128).optional(), revision: z.string().nullable() }).strict(),
  z.object({ mode: z.literal("individual"), length: z.number().int().min(6).max(32), includeSymbols: z.boolean(), revision: z.string().nullable() }).strict()
]);
export type SebQuitPolicyInput = z.infer<typeof SebQuitPolicyInputSchema>;
export type SebQuitPolicySettings = { individualLength: number | null; includeSymbols: boolean; revision: string };
export const SebQuitPasswordChangeSchema = z.object({
  participantId: RecordIdSchema,
  revision: z.string().uuid(),
  password: z.string().min(1).max(128).optional()
}).strict();

export const CourseAllGroupsActivityAssignmentInputSchema = z.object({
  sebQuit: SebQuitPolicyInputSchema.optional(),
  submissionStages: SubmissionStagePoliciesSchema.optional(),
  deferTestRunnerExecutions: z.boolean().optional(),
  teamworkEnabled: z.boolean().optional(),
  availableFrom: z.string().datetime().nullable().optional(),
  availableUntil: z.string().datetime().nullable().optional(),
  timeLimitMinutes: z.number().int().positive().max(1440).nullable().optional().default(null),
  enablePerGroupSettings: z.boolean().optional().default(true),
  assessmentMode: AssignedActivityAssessmentModeSchema.optional().default("formative"),
  confirmSummativeToFormative: z.boolean().optional(),
  confirmActiveStudents: z.boolean().optional(),
  studentMessage: z.string().trim().max(4000).optional(),
  messagingEnabled: z.boolean().optional(),
  twoWayMessagingEnabled: z.boolean().optional(),
  releaseSolution: z.boolean().optional(),
  hideAfterAttempts: z.boolean().optional(),
  ipPolicy: ActivityIpPolicySchema.optional(),
  requireSafeExamBrowser: z.boolean().optional().default(false),
  gradeChallengesEnabled: z.boolean().optional().default(false),
  gradebookSettings: GradebookItemSettingsInputSchema.optional(),
  contentPlacement: CourseContentPlacementInputSchema.optional(),
  groupAssignments: z.array(CourseActivityGroupAssignmentSettingsSchema).max(500).refine(
    (assignments) => new Set(assignments.map((assignment) => assignment.groupId)).size === assignments.length,
    { message: "Group assignment settings must be unique by group." }
  ).optional()
});
export type CourseAllGroupsActivityAssignmentInput = z.infer<typeof CourseAllGroupsActivityAssignmentInputSchema>;

export const CourseGroupActivityUpdateSchema = z.object({
  availableFrom: z.string().datetime().nullable().optional(),
  availableUntil: z.string().datetime().nullable().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  confirmSummativeToFormative: z.boolean().optional(),
  confirmActiveStudents: z.boolean().optional(),
  studentMessage: z.string().trim().max(4000).optional(),
  position: z.number().int().min(0).optional()
});
export type CourseGroupActivityUpdate = z.infer<typeof CourseGroupActivityUpdateSchema>;

export const CourseGroupParticipantInputSchema = z
  .object({
    role: CourseGroupParticipantRoleSchema.optional().default("student"),
    firstName: z.string().trim().min(1).max(120).optional(),
    lastName: z.string().trim().min(1).max(120).optional(),
    email: z.string().email(),
    assignedPassword: NewPasswordSchema.optional(),
    externalId: z.string().trim().max(120).optional().nullable()
  })
  .superRefine((value, context) => {
    if (value.assignedPassword && value.role !== "student") {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["assignedPassword"],
        message: "Assigned passwords are supported only for student participants."
      });
    }
  });
export type CourseGroupParticipantInput = z.infer<typeof CourseGroupParticipantInputSchema>;

export const CourseGroupDeleteInputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("move"), targetGroupId: RecordIdSchema }),
  z.object({ action: z.literal("delete"), confirmParticipantDeletion: z.boolean().optional().default(false) })
]);
export type CourseGroupDeleteInput = z.infer<typeof CourseGroupDeleteInputSchema>;

export const EnrollmentInputSchema = z.object({
  userId: RecordIdSchema,
  role: CourseMembershipRoleSchema,
  groupId: RecordIdSchema.optional()
});
export type EnrollmentInput = z.infer<typeof EnrollmentInputSchema>;

export type ApiErrorBody = {
  error: {
    code: string;
    message: string;
    systemCode?: SystemErrorCode;
    details?: unknown;
  };
};

export type CurrentUser = {
  id: string;
  email: string;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  roles: RoleKey[];
  mustChangePassword?: boolean;
  emailVerified?: boolean;
};

export function isCourseManager(user: Pick<CurrentUser, "roles">) {
  return user.roles.includes("course_manager") || user.roles.includes("admin");
}

export * from "./application-time";

export * from "./answer-export";
export * from "./export-document";
export * from "./student-course-export";
