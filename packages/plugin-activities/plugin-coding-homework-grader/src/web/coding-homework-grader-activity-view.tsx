"use client";
import { AuthoringSection, getAuthoringCopy } from "@cognelo/activity-ui";
import { HelpLabel } from "@cognelo/activity-ui";
import { HomeworkRubricEditor } from "./homework-rubric-editor";
import { toggleHomeworkComponent } from "../grading-components";
import { defaultHomeworkGrading, homeworkGradingSchema, objectRecord, type HomeworkGradingPolicy } from "../rubric";
import { homeworkRubricCopy } from "./rubric-copy";

import { useHomeworkWorkflowDraft } from "./homework-workflow-draft";
import { homeworkWorkflowCopy } from "./workflow-copy";

import { HomeworkSimulation } from "./homework-simulation";
import { HomeworkDownloads } from "./homework-downloads";
import { HomeworkProvidedFiles } from "./homework-provided-files";
import { HomeworkChallengeQuestion } from "./homework-challenge-question";
import { HomeworkAnswerConfirmation } from "./homework-answer-confirmation";
import { createPortal } from "react-dom";
import { homeworkEditorCopy } from "./editor-copy";
import { homeworkQuestionsEnabled } from "../question-policy";
import { reconcileTeacherSolutionRequirements, type TeacherSolutionSelection } from "../teacher-solution-selection";
import { HomeworkStudentWorkspace } from "./homework-student-workspace";
import { HomeworkSolutionSelector, HomeworkTeacherWorkflow } from "./homework-teacher-workflow";
import type { HomeworkRequest } from "./workflow-types";
import { ActionIcon, isActivityContentClosedError } from "@cognelo/activity-ui";

import { useApplicationTime, formatZonedDateTime } from "@cognelo/activity-ui";

import { type ChangeEvent, type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TimedActivityAutoSubmit } from "@cognelo/activity-sdk";
import {
  EditActionBar, SideNavigation, sideNavigationItemId, ToggleSwitch, RichTextEditor,
  MarkdownRenderer,
  ProgressDialog,
  getEditActionBarCopy,
  useNotifications,
  useUnsavedChangesGuard
} from "@cognelo/activity-ui";
import {
  type CodingHomeworkAssignmentRecord,
  type CodingHomeworkAttachmentRecord,
  type CodingHomeworkAuthoringInput,
  type CodingHomeworkAuthoringRecord,
  type CodingHomeworkAuthoringSubmissionRequirements,
  type CodingHomeworkDocumentationExtractionResult,
  type CodingHomeworkDocumentationPreview,
  type CodingHomeworkDocumentationSnapshotResult,
  type CodingHomeworkLatestSubmissionResult,
  type CodingHomeworkPreflightResult,
  type CodingHomeworkStudentAssignment,
  type CodingHomeworkStudentChallengeQuestionRecord,
  type CodingHomeworkSubmissionRecord,
  type CodingHomeworkSubmissionResult
} from "./client";
import { type CodingHomeworkCopy, type CodingHomeworkLocale, codingHomeworkMessages } from "./messages";

type RenderableActivity = {
  id: string;
  title: string;
  description: string;
  lifecycle: string;
  config?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  activityType: {
    key: string;
    name: string;
    description: string;
  };
};

type SaveActivity = (input: { title: string; description: string; config: Record<string, unknown> }) => Promise<RenderableActivity>;

type AuthoringClient = {
  get: (activityId: string) => Promise<CodingHomeworkAuthoringRecord>;
  createDocumentationSnapshot?: (activityId: string) => Promise<CodingHomeworkDocumentationSnapshotResult>;
  extractDocumentation?: (activityId: string, input?: { snapshotId?: string | null }) => Promise<CodingHomeworkDocumentationExtractionResult>;
  getDocumentationPreview?: (activityId: string) => Promise<CodingHomeworkDocumentationPreview>;
  importRequirements: (activityId: string, input: { base64: string; fileName: string; mimeType?: string }) => Promise<CodingHomeworkAuthoringRecord>;
  deleteProvidedFile: (activityId: string, attachmentId: string) => Promise<CodingHomeworkAuthoringRecord>;
  save: (activityId: string, input: CodingHomeworkAuthoringInput) => Promise<CodingHomeworkAuthoringRecord>;
  uploadAssignmentPdf: (activityId: string, input: { base64: string; fileName: string; mimeType?: string }) => Promise<CodingHomeworkAuthoringRecord>;
  uploadProvidedFile: (activityId: string, input: { base64: string; fileName: string; mimeType?: string }) => Promise<CodingHomeworkAuthoringRecord>;
};

type PreflightClient = {
  run: (activityId: string, input: { base64: string; fileName: string; mimeType?: string }, signal?: AbortSignal) => Promise<CodingHomeworkPreflightResult>;
};

type SubmissionClient = {
  saveAnswers: (
    activityId: string,
    input: { answers: Array<{ questionId: string; answer: string }>; submissionId?: string | null }
  ) => Promise<{ questions: CodingHomeworkStudentChallengeQuestionRecord[]; submission: CodingHomeworkSubmissionRecord }>;
  getAssignment: (activityId: string) => Promise<CodingHomeworkStudentAssignment>;
  getLatestSubmission: (activityId: string) => Promise<CodingHomeworkLatestSubmissionResult>;
  submit: (activityId: string, input: { base64: string; fileName: string; idempotencyKey?: string; locale?: CodingHomeworkLocale; mimeType?: string }) => Promise<CodingHomeworkSubmissionResult>;
  submitAnswers: (
    activityId: string,
    input: { answers: Array<{ questionId: string; answer: string }>; submissionId?: string | null }
  ) => Promise<{ questions: CodingHomeworkStudentChallengeQuestionRecord[]; submission: CodingHomeworkSubmissionRecord }>;
};

type CodingHomeworkGraderActivityViewProps = {
  authoringGradingPortalTarget?: HTMLElement | null;
  activity: RenderableActivity;
  activityFileUrl?: (attachmentId: string) => string;
  providedFilesUrl?: string;
  submittedFilesUrl?: string;
  authoringClient?: AuthoringClient;
  workflowRequest?: HomeworkRequest;
  solutionRequest?: HomeworkRequest;
  canManage: boolean;
  course?: { id: string; title?: string } | null;
  locale?: CodingHomeworkLocale;
  onSave?: SaveActivity;
  preflightClient?: PreflightClient;
  submissionClient?: SubmissionClient;
  onSubmitted?: () => void;
  timedAutoSubmit?: TimedActivityAutoSubmit;
  onAssessmentAccessRequested?: () => void;
  onAssessmentStarted?: () => void;
};

type RequirementDraft = import("../provided-targets").ProvidedTargets & {
  allowedExtensionsText: string;
  ignoredPathsText: string;
  maxArchiveMb: number;
  maxFileCount: number;
  requiredFilesText: string;
  requiredFoldersText: string;
  requiredFunctionsText: string;
  signatureRequirements: CodingHomeworkAuthoringSubmissionRequirements["requiredFunctions"];
};

const defaultRequirements: CodingHomeworkAuthoringSubmissionRequirements = {
  allowedExtensions: [".c", ".h"],
  ignoredPaths: [],
  languageKey: "c",
  maxArchiveBytes: 25 * 1024 * 1024,
  maxFileCount: 200,
  requiredFiles: [],
  requiredFolders: [],
  requiredFunctions: []
};
const processingPollIntervalMs = 2500;

function defaultAuthoring(activity: RenderableActivity): CodingHomeworkAuthoringRecord {
  const now = new Date().toISOString();
  return {
    assignment: {
      id: null,
      candidateLimit: 5,
      createdAt: now,
      generationInstructions: "",
      languageKey: readString(activity.config?.languageKey, "c"),
      promptMarkdown: "",
      promptPdfAttachmentId: null,
      questionCount: readNumber(activity.config?.questionCount, 3),
      retrievedExampleCount: 3,
      settings: {},
      updatedAt: now
    },
    assignmentPdf: null,
    requirements: {
      id: null,
      createdAt: now,
      languageKey: "c",
      metadata: {},
      requirements: defaultRequirements,
      sourceAttachmentId: null,
      updatedAt: now
    },
    requirementsUpload: null,
    providedFiles: []
  };
}

export function CodingHomeworkGraderActivityView(props: CodingHomeworkGraderActivityViewProps) {
  if (!props.canManage && props.workflowRequest) return <HomeworkStudentWorkspace request={props.workflowRequest} title={props.activity.title} locale={props.locale ?? "en"} activityFileUrl={props.activityFileUrl} providedFilesUrl={props.providedFilesUrl} submittedFilesUrl={props.submittedFilesUrl} onAssessmentAccessRequested={props.onAssessmentAccessRequested} onAssessmentStarted={props.onAssessmentStarted} onSubmitted={props.onSubmitted} timedAutoSubmit={props.timedAutoSubmit} />;
  return <LegacyCodingHomeworkActivityView {...props} />;
}
function LegacyCodingHomeworkActivityView({
  authoringGradingPortalTarget,
  activity,
  activityFileUrl,
  providedFilesUrl,
  authoringClient,
  workflowRequest,
  solutionRequest,
  canManage,
  course,
  locale = "en",
  onSave,
  preflightClient,
  submissionClient,
  onSubmitted,
  timedAutoSubmit
}: CodingHomeworkGraderActivityViewProps) {
  const copy: CodingHomeworkCopy = codingHomeworkMessages[locale] ?? codingHomeworkMessages.en;
  const actionCopy = getEditActionBarCopy(locale);
  const notifications = useNotifications();
  const [solutionRevision, setSolutionRevision] = useState(0);
  const [managementRevision, setManagementRevision] = useState(0);
  const teamCopy = homeworkWorkflowCopy(locale), editor = homeworkEditorCopy(locale);
  const [authoringTab, setAuthoringTab] = useState<"activity" | "solution" | "requirements" | "questions" | "submission" | "simulation">("activity");
  const authoringTabs = ["activity", "solution", "requirements", "questions", "submission", ...(workflowRequest && preflightClient ? ["simulation"] : [])] as Array<typeof authoringTab>;
  const [questionPortalTarget, setQuestionPortalTarget] = useState<HTMLDivElement | null>(null), [submissionPortalTarget, setSubmissionPortalTarget] = useState<HTMLDivElement | null>(null);
  const workflow = useHomeworkWorkflowDraft(canManage ? workflowRequest : undefined, locale, managementRevision);
  const { discard: discardWorkflow, changes: workflowChanges, acceptSaved: acceptWorkflowSaved } = workflow;
  const questionPolicyLocked = Boolean(workflowRequest) && (workflow.settings?.questionPolicyLocked ?? true);
  const preflightController = useRef<AbortController | null>(null);
  useEffect(() => () => preflightController.current?.abort(), []);
  const [title, setTitle] = useState(activity.title);
  const [description, setDescription] = useState(activity.description);
  const [assignment, setAssignment] = useState<CodingHomeworkAssignmentRecord>(() => defaultAuthoring(activity).assignment);
  const questionsEnabled = homeworkQuestionsEnabled(assignment.settings);
  const gradingPolicy = { ...defaultHomeworkGrading(questionsEnabled), ...objectRecord(assignment.settings.grading) } as HomeworkGradingPolicy;
  const checkedGrading = homeworkGradingSchema.safeParse(gradingPolicy);
  const gradingError = !checkedGrading.success ? checkedGrading.error.issues[0].message
    : gradingPolicy.enabled && !questionsEnabled && gradingPolicy.questionsWeightPercent > 0 ? homeworkRubricCopy(locale).questionsUnavailableHelp : null;
  const [assignmentPdf, setAssignmentPdf] = useState<CodingHomeworkAttachmentRecord | null>(null);
  const [requirementDraft, setRequirementDraft] = useState<RequirementDraft>(() => requirementsToDraft(defaultRequirements));
  const [requirementsUpload, setRequirementsUpload] = useState<CodingHomeworkAttachmentRecord | null>(null);
  const [loading, setLoading] = useState(Boolean(canManage && authoringClient));
  const loadedAuthoringId = useRef<string | null>(null);
  const activityForLoad = useRef(activity); activityForLoad.current = activity;
  const [authoringLoadError, setAuthoringLoadError] = useState(false), [authoringReload, setAuthoringReload] = useState(0);
  const [preflightResult, setPreflightResult] = useState<CodingHomeworkPreflightResult | null>(null);
  useEffect(() => { preflightController.current?.abort(); setPreflightResult(null); setAuthoringTab("activity"); }, [activity.id]);
  const [runningPreflight, setRunningPreflight] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [importingRequirements, setImportingRequirements] = useState(false);
  const [studentAssignment, setStudentAssignment] = useState<CodingHomeworkStudentAssignment | null>(null);
  const [latestSubmission, setLatestSubmission] = useState<CodingHomeworkLatestSubmissionResult>(null);
  const [submissionResult, setSubmissionResult] = useState<CodingHomeworkSubmissionResult | null>(null);
  const [challengeQuestions, setChallengeQuestions] = useState<CodingHomeworkStudentChallengeQuestionRecord[]>([]);
  const [challengeAnswers, setChallengeAnswers] = useState<Record<string, string>>({});
  const [savingAnswers, setSavingAnswers] = useState(false);
  const [submittingAnswers, setSubmittingAnswers] = useState(false);
  const [loadingStudentAssignment, setLoadingStudentAssignment] = useState(Boolean(!canManage && submissionClient));
  const [submitting, setSubmitting] = useState(false);
  const savedSnapshotRef = useRef("");
  const lastTimedAutoSubmitRequestRef = useRef(0);

  const applyAuthoring = useCallback(
    (record: CodingHomeworkAuthoringRecord, nextTitle: string, nextDescription: string) => {
      const nextRequirementDraft = requirementsToDraft(record.requirements.requirements);
      setAssignment(record.assignment);
      setAssignmentPdf(record.assignmentPdf);
      setRequirementDraft(nextRequirementDraft);
      setRequirementsUpload(record.requirementsUpload);
      setManagementRevision(value => value + 1);
      savedSnapshotRef.current = serializeSnapshot({
        assignment: record.assignment,
        description: nextDescription,
        requirementDraft: nextRequirementDraft,
        title: nextTitle
      });
    },
    []
  );

  useEffect(() => {
    setTitle(activity.title);
    setDescription(activity.description);
  }, [activity.description, activity.id, activity.title]);

  const applyChallengeQuestions = useCallback((questions: CodingHomeworkStudentChallengeQuestionRecord[]) => {
    setChallengeQuestions(questions);
    setChallengeAnswers(
      Object.fromEntries(questions.map((question) => [question.id, question.studentAnswer ?? ""]))
    );
  }, []);

  useEffect(() => {
    let cancelled = false;
    const activity = activityForLoad.current;
    if (!canManage || !authoringClient) {
      const initial = defaultAuthoring(activity);
      applyAuthoring(initial, activity.title, activity.description);
      setLoading(false);
      return;
    }

    setAuthoringLoadError(false); setLoading(loadedAuthoringId.current !== activity.id);
    authoringClient
      .get(activity.id)
      .then((record) => {
        if (!cancelled) {
          loadedAuthoringId.current = activity.id;
          applyAuthoring(record, activity.title, activity.description);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setAuthoringLoadError(true);
          notifications.error(error instanceof Error ? error.message : copy.saveError);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activity.id, applyAuthoring, authoringClient, canManage, copy.saveError, notifications, authoringReload]);

  useEffect(() => {
    let cancelled = false;
    if (canManage || !submissionClient) {
      setStudentAssignment(null);
      setLatestSubmission(null);
      applyChallengeQuestions([]);
      setLoadingStudentAssignment(false);
      return;
    }

    setLoadingStudentAssignment(true);
    submissionClient
      .getAssignment(activity.id)
      .then((record) => {
        if (!cancelled) {
          setStudentAssignment(record);
          setLatestSubmission(record.latestSubmission);
          applyChallengeQuestions(record.latestSubmission?.questions ?? []);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          notifications.error(error instanceof Error ? error.message : copy.saveError);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingStudentAssignment(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activity.id, applyChallengeQuestions, canManage, copy.saveError, notifications, submissionClient]);

  const latestSubmissionId = latestSubmission?.submission.id ?? null;
  const latestSubmissionStatus = latestSubmission?.submission.status ?? null;

  useEffect(() => {
    if (canManage || !submissionClient || !latestSubmissionId || !isSubmissionProcessing(latestSubmissionStatus) || challengeQuestions.length) {
      return;
    }

    let cancelled = false;
    const refresh = async () => {
      try {
        const next = await submissionClient.getLatestSubmission(activity.id);
        if (cancelled || !next) {
          return;
        }
        setLatestSubmission(next);
        applyChallengeQuestions(next.questions);
      } catch {
        // Keep polling; transient job/status checks should not interrupt the student.
      }
    };
    const interval = window.setInterval(() => {
      void refresh();
    }, processingPollIntervalMs);
    void refresh();
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [activity.id, applyChallengeQuestions, canManage, challengeQuestions.length, latestSubmissionId, latestSubmissionStatus, submissionClient]);

  const currentSnapshot = useMemo(
    () =>
      serializeSnapshot({
        assignment,
        description,
        requirementDraft,
        title
      }),
    [assignment, description, requirementDraft, title]
  );
  const assignmentDirty = savedSnapshotRef.current !== "" && currentSnapshot !== savedSnapshotRef.current;
  const hasUnsavedChanges = assignmentDirty || workflow.dirty;

  const discardChanges = useCallback(() => {
    discardWorkflow();
    if (!savedSnapshotRef.current) {
      return;
    }
    const snapshot = JSON.parse(savedSnapshotRef.current) as {
      assignment: CodingHomeworkAssignmentRecord;
      description: string;
      requirementDraft: RequirementDraft;
      title: string;
    };
    setAssignment(snapshot.assignment);
    setDescription(snapshot.description);
    setRequirementDraft(snapshot.requirementDraft);
    setTitle(snapshot.title);
  }, [discardWorkflow]);

  function reconcileSolution(previous: TeacherSolutionSelection, next: TeacherSolutionSelection, bodyEdit = false) {
    setSolutionRevision(revision => revision + 1);
    if (bodyEdit) return;
    const reconcileDraft = (draft: RequirementDraft, languageKey: string) => requirementsToDraft(
      reconcileTeacherSolutionRequirements(draftToRequirements(draft, languageKey), previous, next)
    );
    setRequirementDraft(current => reconcileDraft(current, assignment.languageKey));
    if (savedSnapshotRef.current) {
      const saved = JSON.parse(savedSnapshotRef.current) as { assignment: CodingHomeworkAssignmentRecord; description: string; requirementDraft: RequirementDraft; title: string };
      savedSnapshotRef.current = serializeSnapshot({ ...saved, requirementDraft: reconcileDraft(saved.requirementDraft, saved.assignment.languageKey) });
    }
  }

  const saveHomework = useCallback(
    async (options?: { rethrow?: boolean }) => {
      if (!authoringClient || !onSave) {
        return;
      }

      setSaving(true);
      try {
        if (gradingError) throw new Error(gradingError);
        const requirements = draftToRequirements(requirementDraft, assignment.languageKey);
        const saved = savedSnapshotRef.current ? JSON.parse(savedSnapshotRef.current) as { assignment: CodingHomeworkAssignmentRecord } : null;
        const workflowInput = workflowChanges(saved ? homeworkQuestionsEnabled(saved.assignment.settings) !== questionsEnabled : false);
        await onSave({
          title,
          description,
          config: {
            ...(activity.config ?? {}),
            languageKey: assignment.languageKey,
            questionCount: assignment.questionCount,
            assignmentMarkdown: assignment.promptMarkdown
          }
        });
        const record = await authoringClient.save(activity.id, {
          assignment: {
            candidateLimit: assignment.candidateLimit,
            generationInstructions: assignment.generationInstructions,
            languageKey: assignment.languageKey,
            promptMarkdown: assignment.promptMarkdown,
            promptPdfAttachmentId: assignment.promptPdfAttachmentId,
            questionCount: assignment.questionCount,
            retrievedExampleCount: assignment.retrievedExampleCount,
            settings: assignment.settings
          },
          requirements,
          ...(workflowInput ? { workflow: workflowInput } : {})
        });
        await acceptWorkflowSaved();
        applyAuthoring(record, title, description);
        notifications.success(copy.saved);
      } catch (error) {
        notifications.error(error instanceof Error ? error.message : copy.saveError);
        if (options?.rethrow) {
          throw error;
        }
      } finally {
        setSaving(false);
      }
    },
    [activity.config, activity.id, applyAuthoring, assignment, authoringClient, copy.saveError, copy.saved, description, notifications, onSave, requirementDraft, title, questionsEnabled, workflowChanges, acceptWorkflowSaved, gradingError]
  );

  useUnsavedChangesGuard(
    useMemo(
      () => ({
        isDirty: hasUnsavedChanges,
        onDiscard: discardChanges,
        onSave: () => saveHomework({ rethrow: true })
      }),
      [discardChanges, hasUnsavedChanges, saveHomework]
    )
  );

  async function saveForm(event: FormEvent) {
    event.preventDefault();
    await saveHomework();
  }

  async function uploadPdf(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !authoringClient) {
      return;
    }

    setUploadingPdf(true);
    try {
      const wasDirty = hasUnsavedChanges;
      const record = await authoringClient.uploadAssignmentPdf(activity.id, await fileToUploadInput(file));
      const nextAssignment = {
        ...assignment,
        promptPdfAttachmentId: record.assignment.promptPdfAttachmentId
      };
      setAssignment(nextAssignment);
      setAssignmentPdf(record.assignmentPdf);
      if (!wasDirty) {
        savedSnapshotRef.current = serializeSnapshot({
          assignment: nextAssignment,
          description,
          requirementDraft,
          title
        });
      }
      notifications.success(copy.pdfUploaded);
    } catch (error) {
      notifications.error(error instanceof Error ? error.message : copy.saveError);
    } finally {
      setUploadingPdf(false);
    }
  }

  async function importRequirements(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !authoringClient) {
      return;
    }

    setImportingRequirements(true);
    try {
      const wasDirty = hasUnsavedChanges;
      const record = await authoringClient.importRequirements(activity.id, await fileToUploadInput(file));
      const nextRequirementDraft = requirementsToDraft(record.requirements.requirements);
      setRequirementDraft(nextRequirementDraft);
      setRequirementsUpload(record.requirementsUpload);
      if (!wasDirty) {
        savedSnapshotRef.current = serializeSnapshot({
          assignment,
          description,
          requirementDraft: nextRequirementDraft,
          title
        });
      }
      notifications.success(copy.requirementsImported);
    } catch (error) {
      notifications.error(error instanceof Error ? error.message : copy.saveError);
    } finally {
      setImportingRequirements(false);
    }
  }

  async function runPreflight(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !preflightClient) {
      return;
    }

    if (preflightController.current) return;
    const pending = new AbortController(); preflightController.current = pending;
    setRunningPreflight(true);
    try {
      const result = await preflightClient.run(activity.id, await fileToUploadInput(file), pending.signal);
      if (pending.signal.aborted) return;
      setPreflightResult(result);
      notifications[result.summary.isValid ? "success" : "error"](result.summary.isValid ? copy.preflightReady : copy.preflightInvalid);
    } catch (error) {
      if (!pending.signal.aborted && !isActivityContentClosedError(error)) notifications.error(error instanceof Error ? error.message : copy.preflightError);
    } finally {
      preflightController.current = null; setRunningPreflight(false);
    }
  }

  async function submitFinalSubmission(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !submissionClient) {
      return;
    }

    setSubmitting(true);
    try {
      const result = await submissionClient.submit(activity.id, {
        ...(await fileToUploadInput(file)),
        idempotencyKey: uploadIdempotencyKey(activity.id, file),
        locale
      });
      setSubmissionResult(result);
      const questions = result.questions ?? [];
      setLatestSubmission({ files: result.files, questions, submission: result.submission });
      applyChallengeQuestions(questions);
      notifications[result.summary.isValid ? "success" : "error"](result.summary.isValid ? (questions.length ? copy.challengesReady : copy.submissionProcessing) : copy.submissionInvalid);
    } catch (error) {
      if (!isActivityContentClosedError(error)) notifications.error(error instanceof Error ? error.message : copy.submissionError);
    } finally {
      setSubmitting(false);
    }
  }

  async function saveChallengeAnswers() {
    if (!submissionClient || !latestSubmission) {
      return;
    }

    setSavingAnswers(true);
    try {
      const result = await submissionClient.saveAnswers(activity.id, {
        answers: challengeQuestions.map((question) => ({ questionId: question.id, answer: challengeAnswers[question.id] ?? "" })),
        submissionId: latestSubmission.submission.id
      });
      setLatestSubmission((current) => (current ? { ...current, questions: result.questions, submission: result.submission } : current));
      applyChallengeQuestions(result.questions);
      notifications.success(copy.answersSaved);
    } catch (error) {
      if (!isActivityContentClosedError(error)) notifications.error(error instanceof Error ? error.message : copy.answersError);
    } finally {
      setSavingAnswers(false);
    }
  }

  async function submitChallengeAnswers(): Promise<boolean> {
    if (!submissionClient || !latestSubmission) {
      return false;
    }

    setSubmittingAnswers(true);
    try {
      const result = await submissionClient.submitAnswers(activity.id, {
        answers: challengeQuestions.map((question) => ({ questionId: question.id, answer: challengeAnswers[question.id] ?? "" })),
        submissionId: latestSubmission.submission.id
      });
      setLatestSubmission((current) => (current ? { ...current, questions: result.questions, submission: result.submission } : current));
      applyChallengeQuestions(result.questions);
      notifications.success(copy.answersSubmitted);
      onSubmitted?.();
      return true;
    } catch (error) {
      if (!isActivityContentClosedError(error)) notifications.error(error instanceof Error ? error.message : copy.answersError);
      return false;
    } finally {
      setSubmittingAnswers(false);
    }
  }

  useEffect(() => {
    const requestId = timedAutoSubmit?.requestId ?? 0;
    if (!requestId || requestId === lastTimedAutoSubmitRequestRef.current || canManage) return;
    lastTimedAutoSubmitRequestRef.current = requestId;
    const alreadySubmitted = latestSubmission?.submission.status === "ready_for_grading" || latestSubmission?.submission.status === "graded";
    if (alreadySubmitted) {
      timedAutoSubmit?.onSettled(true);
      return;
    }
    if (!challengeQuestions.length) {
      timedAutoSubmit?.onSettled(false);
      return;
    }
    void submitChallengeAnswers()
      .then((didSubmit) => timedAutoSubmit?.onSettled(didSubmit))
      .catch(() => timedAutoSubmit?.onSettled(false));
  }, [canManage, challengeQuestions.length, latestSubmission?.submission.status, timedAutoSubmit]);

  if (!canManage) {
    const submissionStatus = latestSubmission?.submission.status ?? null;
    const processingSubmission = isSubmissionProcessing(submissionStatus) && !challengeQuestions.length;
    const studentLongRunningTitle = runningPreflight
      ? copy.preflight
      : submitting
        ? copy.submission
        : processingSubmission
          ? copy.submissionProcessing
          : null;
    return (
      <>
        <section className="section stack" aria-busy={processingSubmission}>
          <h2>{activity.title}</h2>
          {loadingStudentAssignment ? <p>{copy.loading}</p> : <MarkdownRenderer markdown={studentAssignment?.assignment.promptMarkdown || activity.description} />}
          <HomeworkDownloads promptPdfId={studentAssignment?.assignment.promptPdf?.id} hasProvidedFiles={Boolean(studentAssignment?.assignment.providedFiles.length)}
            activityFileUrl={activityFileUrl} providedFilesUrl={providedFilesUrl} locale={locale} />
          <PreflightPanel copy={copy} disabled={processingSubmission} preflightResult={preflightResult} runningPreflight={runningPreflight} onUpload={runPreflight} />
          {submissionClient ? (
            <>
              <SubmissionPanel
                copy={copy}
                disabled={processingSubmission}
                latestSubmission={latestSubmission}
                onUpload={submitFinalSubmission}
                submissionResult={submissionResult}
                submitting={submitting}
              />
              <ChallengeQuestionsPanel
                locale={locale}
                answers={challengeAnswers}
                copy={copy}
                questions={challengeQuestions}
                saving={savingAnswers}
                status={latestSubmission?.submission.status ?? null}
                submitting={submittingAnswers}
                timedOut={Boolean(timedAutoSubmit)}
                onAnswerChange={(questionId, answer) => setChallengeAnswers((current) => ({ ...current, [questionId]: answer }))}
                onSave={() => void saveChallengeAnswers()}
                onSubmit={() => void submitChallengeAnswers()}
              />
              {processingSubmission ? <ProcessingWaitPanel copy={copy} startedAt={latestSubmission?.submission.createdAt ?? null} /> : null}
            </>
          ) : null}
        </section>
        <ProgressDialog
          open={studentLongRunningTitle !== null}
          title={studentLongRunningTitle ?? copy.submission}
          progressLabel={studentLongRunningTitle ?? copy.submission}
          eyebrow={activity.title}
          message={processingSubmission ? copy.submissionProcessingDetail : undefined}
        />
      </>
    );
  }

  const generationInstructionsField = <div className="field">
    <HelpLabel help={<>{copy.generationInstructionsHelp}</>}><label htmlFor="coding-homework-generation-instructions">{copy.generationInstructions}</label></HelpLabel>
    <textarea id="coding-homework-generation-instructions" rows={5} maxLength={12000} disabled={loading || saving} value={assignment.generationInstructions}
      onChange={event => { const generationInstructions = event.currentTarget.value; setAssignment(current => ({ ...current, generationInstructions })); }} />

  </div>;
  const teamQuestionField = (locked: boolean) => <div className="stack">
    <ToggleSwitch locale={locale} label={teamCopy.separateTeamQuestions} help={locked ? teamCopy.questionPolicyLocked : teamCopy.sharedQuestionsHelp} checked={assignment.settings.separateTeamQuestions === true} disabled={loading || saving || locked} onChange={separateTeamQuestions => setAssignment(current => ({ ...current, settings: { ...current.settings, separateTeamQuestions } }))} />
  </div>;
  const generationSettings = (locked: boolean) => <section className="stack">
    {generationInstructionsField}
    {teamQuestionField(locked)}

  </section>;
  const workflowSettings = workflowRequest ? <HomeworkTeacherWorkflow schedulingUrl={course?.id ? `/courses/${course.id}/gradebook/activities/${activity.id}?settings=1` : undefined} workflow={workflow} locale={locale} busy={saving} questionPortalTarget={questionPortalTarget} submissionPortalTarget={submissionPortalTarget} questionsEnabled={questionsEnabled} generationSettings={loading ? null : generationSettings} /> : null;

  if (loading || (canManage && authoringClient && loadedAuthoringId.current !== activity.id)) {
    return (
      <><section className="section stack">
        <p role="status">{authoringLoadError ? editor.loadError : copy.loading}</p>
        {authoringLoadError && <button type="button" onClick={() => setAuthoringReload(value => value + 1)}><ActionIcon name="refresh" />{teamCopy.refresh}</button>}
      </section>{workflowSettings}</>
    );
  }

  const teacherLongRunningTitle = uploadingPdf ? copy.uploadPdf : importingRequirements ? copy.importRequirements
    : runningPreflight ? copy.preflight : saving ? copy.save : null;

  const teacherProgress = <ProgressDialog
        cancelLabel={actionCopy.cancel} onCancel={runningPreflight ? () => preflightController.current?.abort() : undefined}
        open={teacherLongRunningTitle !== null}
        title={teacherLongRunningTitle ?? copy.save}
        progressLabel={teacherLongRunningTitle ?? copy.save}
        eyebrow={activity.title}

      />;

  const editActions = <EditActionBar
        isDirty={hasUnsavedChanges}
        isSaving={saving}
        savedLabel={actionCopy.saved}
        unsavedLabel={actionCopy.unsaved}
        saveLabel={copy.save}
        savingLabel={actionCopy.saving}
        cancelLabel={actionCopy.cancel}
        onCancel={discardChanges}
        onSave={() => saveHomework()}
        saveDisabled={Boolean(gradingError) || !authoringClient || !onSave || Boolean(workflowRequest && !workflow.draft)}
      />;
  const gradingEditor = !loading && <div className="stack"><HomeworkRubricEditor key={activity.id} policy={gradingPolicy} gradingError={gradingError} solutionRevision={solutionRevision} exclusions={requirementDraft} required={draftToRequirements(requirementDraft, assignment.languageKey).requiredFunctions} language={assignment.languageKey} locale={locale} questionsEnabled={questionsEnabled}
    disabled={saving} title={title} prompt={assignment.promptMarkdown} request={solutionRequest ?? workflowRequest}
    guidance={objectRecord(assignment.settings.gradingRubricGuidance)}
    onChange={grading => setAssignment(current => ({ ...current, settings: { ...current.settings, grading } }))}
    onGuidanceSaved={(kind, guidance) => {
      setAssignment(current => ({ ...current, settings: { ...current.settings, gradingRubricGuidance: { ...objectRecord(current.settings.gradingRubricGuidance), [kind]: guidance } } }));
      if (savedSnapshotRef.current) {
        const saved = JSON.parse(savedSnapshotRef.current);
        saved.assignment.settings.gradingRubricGuidance = { ...objectRecord(saved.assignment.settings.gradingRubricGuidance), [kind]: guidance };
        savedSnapshotRef.current = serializeSnapshot(saved);
      }
    }} />{editActions}</div>;
  return <>
    {authoringGradingPortalTarget ? createPortal(gradingEditor, authoringGradingPortalTarget) : authoringGradingPortalTarget === undefined ? gradingEditor : null}
    <div className="settings-layout homework-authoring-layout">
      <SideNavigation ariaLabel={editor.navigation} items={authoringTabs.map(id => ({ id, label: editor[id], isActive: authoringTab === id }))}
        tabs={{ idPrefix: "homework-editor", panelId: "homework-authoring-panel", onSelect: id => setAuthoringTab(id as typeof authoringTab) }} />
      <div id="homework-authoring-panel" role="tabpanel" aria-labelledby={sideNavigationItemId("homework-editor", authoringTab)} className="settings-content homework-authoring-panel">
        <form className="section stack activity-authoring-form" onSubmit={saveForm}>
          <section className="stack" hidden={authoringTab !== "activity"}><h2>{editor.activity}</h2>
          <AuthoringSection title={getAuthoringCopy(locale).details} icon="settings">
          <div className="field">
            <label htmlFor="coding-homework-title">{copy.title}</label>
            <input id="coding-homework-title" value={title} onChange={(event) => setTitle(event.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="coding-homework-description">{copy.description}</label>
            <textarea
              id="coding-homework-description"
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder={copy.activityDescription}
            />
          </div>
            <div className="field">
              <label htmlFor="coding-homework-language">{editor.language}</label>
              <select
                id="coding-homework-language"
                value={assignment.languageKey}
                onChange={(event) => {
                  const languageKey = event.target.value;
                  setAssignment((current) => ({ ...current, languageKey }));
                  setRequirementDraft(current => ({ ...current, allowedExtensionsText: current.allowedExtensionsText === ".c, .h" || current.allowedExtensionsText === ".py" ? (languageKey === "python" ? ".py" : ".c, .h") : current.allowedExtensionsText }));
                }}
              >
                <option value="c">C</option>
                <option value="python">Python</option>
              </select>
            </div>
          </AuthoringSection>
          <AuthoringSection title={copy.prompt} icon="edit">
          <div className="field">
            <label className="sr-only" htmlFor="coding-homework-prompt">{copy.prompt}</label>
            <RichTextEditor id="coding-homework-prompt" ariaLabel={copy.prompt} locale={locale} value={assignment.promptMarkdown} minHeight={260} disabled={saving} onChange={promptMarkdown => setAssignment(current => ({ ...current, promptMarkdown }))} />
          </div>
          </AuthoringSection>
          <AuthoringSection title={copy.assignmentPdf} icon="extract">
          <div className="field">
            <div className="inline-actions">
              <label className="button secondary">
                {uploadingPdf ? "..." : copy.uploadPdf}
                <input accept="application/pdf,.pdf" hidden type="file" onChange={uploadPdf} />
              </label>
              <span className="muted">{assignmentPdf?.originalName ?? copy.noPdf}</span>
              {assignmentPdf && activityFileUrl ? (
                <a className="button secondary" href={activityFileUrl(assignmentPdf.id)} target="_blank" rel="noreferrer"><ActionIcon name="open" /> {copy.viewPdf}</a>
              ) : null}
            </div>
            {assignmentPdf && activityFileUrl ? (
              <details className="homework-pdf-disclosure"><summary>{editor.pdfPreview}</summary><figure className="homework-pdf-preview">
                <iframe loading="lazy" src={activityFileUrl(assignmentPdf.id)} title={`${copy.assignmentPdf}: ${assignmentPdf.originalName}`} />
              </figure></details>
            ) : null}
          </div>
          </AuthoringSection>
          {(solutionRequest ?? workflowRequest) && <HomeworkProvidedFiles key={activity.id} request={(solutionRequest ?? workflowRequest)!} locale={locale} disabled={saving} />}
          </section>
          <section className="stack" hidden={authoringTab !== "solution"}><h2>{editor.solution}</h2>
          {(solutionRequest ?? workflowRequest) && <HomeworkSolutionSelector request={(solutionRequest ?? workflowRequest)!} locale={locale} onSolutionChanged={reconcileSolution} requirements={draftToRequirements(requirementDraft, assignment.languageKey)} onChange={requirements => setRequirementDraft(requirementsToDraft(requirements))} />}
          </section>
          <section className="stack" hidden={authoringTab !== "requirements"}>
          <AuthoringSection title={editor.requirements} headingLevel={2} icon="assign" tone="violet" actions={
            <label className="button secondary">
              {importingRequirements ? "..." : copy.importRequirements}
              <input accept="application/json,.json" hidden type="file" onChange={importRequirements} />
            </label>
          }>
          {requirementsUpload ? <p className="muted">{requirementsUpload.originalName}</p> : null}
          <div className="authoring-two-columns">
          <TextAreaField
            id="coding-homework-required-files"
            label={copy.requiredFiles}
            value={requirementDraft.requiredFilesText}
            onChange={(requiredFilesText) => setRequirementDraft((current) => ({ ...current, requiredFilesText }))}
          />
          <TextAreaField
            id="coding-homework-required-folders"
            label={copy.requiredFolders}
            value={requirementDraft.requiredFoldersText}
            onChange={(requiredFoldersText) => setRequirementDraft((current) => ({ ...current, requiredFoldersText }))}
          />
          <TextAreaField
            id="coding-homework-required-functions"
            label={copy.requiredFunctions}
            value={requirementDraft.requiredFunctionsText}
            onChange={(requiredFunctionsText) => setRequirementDraft((current) => ({ ...current, requiredFunctionsText }))}
          />
          <TextAreaField
            id="coding-homework-ignored-paths"
            label={copy.ignoredPaths}
            value={requirementDraft.ignoredPathsText}
            onChange={(ignoredPathsText) => setRequirementDraft((current) => ({ ...current, ignoredPathsText }))}
          />
          </div>
          <div className="field">
            <label htmlFor="coding-homework-allowed-extensions">{copy.allowedExtensions}</label>
            <input
              id="coding-homework-allowed-extensions"
              value={requirementDraft.allowedExtensionsText}
              onChange={(event) => setRequirementDraft((current) => ({ ...current, allowedExtensionsText: event.target.value }))}
            />
          </div>
          </AuthoringSection>
          </section>
          <section className="stack" hidden={authoringTab !== "questions"}><AuthoringSection title={editor.questions} headingLevel={2} icon="generate" tone="violet" help={questionPolicyLocked ? editor.locked : questionsEnabled ? editor.modeChange : editor.disabledHelp}>
            <ToggleSwitch locale={locale} label={editor.enabled} checked={questionsEnabled} disabled={loading || saving || questionPolicyLocked} onChange={questionGenerationEnabled => { setAssignment(current => ({ ...current, settings: { ...current.settings, questionGenerationEnabled,
              ...(!questionGenerationEnabled && current.settings.grading ? { grading: { ...toggleHomeworkComponent(gradingPolicy, "questions", false, questionsEnabled), questionWarning: { ...objectRecord(objectRecord(current.settings.grading).questionWarning), enabled: false } } } : {}) } })); }} />

            <div className="stack" hidden={!questionsEnabled}>
              <div className="settings-grid">
            <NumberField
              id="coding-homework-question-count"
              label={copy.questionCount}
              max={20}
              min={1}
              value={assignment.questionCount}
              onChange={(questionCount) => setAssignment((current) => ({ ...current, questionCount }))}
            />
            <NumberField
              id="coding-homework-candidate-limit"
              label={copy.candidateLimit}
              max={50}
              min={1}
              value={assignment.candidateLimit}
              onChange={(candidateLimit) => setAssignment((current) => ({ ...current, candidateLimit }))}
            />
            <NumberField
              id="coding-homework-retrieved-examples"
              label={copy.retrievedExamples}
              max={20}
              min={1}
              value={assignment.retrievedExampleCount}
              onChange={(retrievedExampleCount) => setAssignment((current) => ({ ...current, retrievedExampleCount }))}
            />
              </div>
              {!workflowRequest && generationSettings(false)}
              <div ref={setQuestionPortalTarget} />
            </div>
          </AuthoringSection>
          </section>
          <section className="stack" hidden={authoringTab !== "submission"}><AuthoringSection title={editor.submission} headingLevel={2} icon="upload">
          <div className="settings-grid">
            <div className="field">
              <label htmlFor="coding-homework-max-file-count">{copy.maxFileCount}</label>
              <input
                id="coding-homework-max-file-count"
                min={1}
                type="number"
                value={requirementDraft.maxFileCount}
                onChange={(event) => setRequirementDraft((current) => ({ ...current, maxFileCount: readNumber(event.target.value, 1) }))}
              />
            </div>
            <div className="field">
              <label htmlFor="coding-homework-max-archive">{copy.maxArchiveMb}</label>
              <input
                id="coding-homework-max-archive"
                min={1}
                type="number"
                value={requirementDraft.maxArchiveMb}
                onChange={(event) => setRequirementDraft((current) => ({ ...current, maxArchiveMb: readNumber(event.target.value, 1) }))}
              />
            </div>
          </div>

            {!workflowRequest && <p className="muted">{editor.courseOnly}</p>}
            <div ref={setSubmissionPortalTarget} />
          </AuthoringSection>
          </section>
          {workflowRequest && preflightClient && <section hidden={authoringTab !== "simulation"}>
            <HomeworkSimulation key={activity.id} request={workflowRequest} locale={locale} questionsEnabled={questionsEnabled} hasUnsavedChanges={hasUnsavedChanges} preflightResult={preflightResult}
              preflight={<PreflightPanel copy={copy} disabled={hasUnsavedChanges} preflightResult={preflightResult} runningPreflight={runningPreflight} onUpload={runPreflight} />} />
          </section>}
          <div hidden={authoringTab === "simulation"}>
      {editActions}
          </div>
        </form>
      </div>
    </div>
    {workflowSettings}
    {teacherLongRunningTitle && createPortal(teacherProgress, document.body)}
  </>;
}

function PreflightPanel({
  copy,
  disabled = false,
  onUpload,
  preflightResult,
  runningPreflight
}: {
  copy: CodingHomeworkCopy;
  disabled?: boolean;
  onUpload: (event: ChangeEvent<HTMLInputElement>) => void;
  preflightResult: CodingHomeworkPreflightResult | null;
  runningPreflight: boolean;
}) {
  return (
    <div className="stack">
      <div className="inline-actions">
        <label className={`button secondary${disabled ? " is-disabled" : ""}`}>
          {runningPreflight ? "..." : copy.preflightUpload}
          <input accept="application/zip,.zip" disabled={disabled || runningPreflight} hidden type="file" onChange={onUpload} />
        </label>
        {preflightResult?.preflight.originalName && <span className="muted">{preflightResult.preflight.originalName}</span>}
        {preflightResult ? (
          <span className={preflightResult.summary.isValid ? "status-pill is-enabled" : "status-pill is-disabled"}>
            {preflightResult.summary.isValid ? copy.preflightReady : copy.preflightInvalid}
          </span>
        ) : null}
      </div>
      {preflightResult ? (
        <div className="preflight-summary">
          <div>
            <strong>{preflightResult.summary.fileCount}</strong>
            <span className="muted"> {copy.preflightFiles}</span>
          </div>
          <div>
            <strong>{preflightResult.summary.validFunctions.length}</strong>
            <span className="muted"> {copy.preflightFunctions}</span>
          </div>
          <div>
            <strong>{preflightResult.summary.issues.length}</strong>
            <span className="muted"> {copy.preflightIssues}</span>
          </div>
        </div>
      ) : null}
      {preflightResult?.summary.issues.length ? (
        <ul className="preflight-issue-list">
          {preflightResult.summary.issues.map((issue, index) => (
            <li key={`${issue.code}-${issue.path ?? ""}-${issue.functionName ?? ""}-${index}`}>
              <span>{issue.message}</span>
              {issue.path ? <span className="muted">{issue.path}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function SubmissionPanel({
  copy,
  disabled = false,
  latestSubmission,
  onUpload,
  submissionResult,
  submitting
}: {
  copy: CodingHomeworkCopy;
  disabled?: boolean;
  latestSubmission: CodingHomeworkLatestSubmissionResult;
  onUpload: (event: ChangeEvent<HTMLInputElement>) => void;
  submissionResult: CodingHomeworkSubmissionResult | null;
  submitting: boolean;
}) {
  const { timeZone } = useApplicationTime();
  const currentSubmissionStatus = latestSubmission?.submission.status ?? submissionResult?.submission.status ?? null;
  const status = submissionResult && !submissionResult.summary.isValid
      ? copy.submissionInvalid
      : currentSubmissionStatus === "ready_for_grading"
        ? copy.submissionComplete
        : currentSubmissionStatus === "challenge_ready"
          ? copy.challengesReady
          : currentSubmissionStatus === "structure_valid" || currentSubmissionStatus === "validating" || currentSubmissionStatus === "processing"
            ? copy.submissionProcessing
            : currentSubmissionStatus === "invalid_structure"
              ? copy.submissionInvalid
              : currentSubmissionStatus === "failed"
                ? copy.submissionFailed
              : null;
  const isValid = submissionResult
    ? submissionResult.summary.isValid
    : currentSubmissionStatus === "structure_valid" || currentSubmissionStatus === "validating" || currentSubmissionStatus === "processing" || currentSubmissionStatus === "challenge_ready" || currentSubmissionStatus === "ready_for_grading";
  const fileCount = submissionResult?.files.length ?? latestSubmission?.files.length ?? 0;
  const uploadLocked =
    disabled ||
    currentSubmissionStatus === "validating" ||
    currentSubmissionStatus === "structure_valid" ||
    currentSubmissionStatus === "processing" ||
    currentSubmissionStatus === "challenge_ready" ||
    currentSubmissionStatus === "ready_for_grading";

  return (
    <div className="stack">
      <h3>{copy.submission}</h3>
      <div className="inline-actions">
        <label className={`button primary${uploadLocked ? " is-disabled" : ""}`}>
          {submitting ? "..." : copy.submissionUpload}
          <input accept="application/zip,.zip" disabled={uploadLocked || submitting} hidden type="file" onChange={onUpload} />
        </label>
        {status ? <span className={isValid ? "status-pill is-enabled" : "status-pill is-disabled"}>{status}</span> : null}
      </div>
      {uploadLocked && !isSubmissionProcessing(currentSubmissionStatus) ? <p className="muted">{copy.submissionLocked}</p> : null}
      {isSubmissionProcessing(currentSubmissionStatus) ? <p className="muted">{copy.submissionProcessingDetail}</p> : null}
      {currentSubmissionStatus === "failed" && latestSubmission?.submission.processingError ? <p className="muted">{latestSubmission.submission.processingError}</p> : null}
      {latestSubmission ? (
        <p className="muted">
          {copy.latestSubmission}: {formatZonedDateTime(new Date(latestSubmission.submission.createdAt), timeZone, undefined, { dateStyle: "medium", timeStyle: "medium" })}
        </p>
      ) : null}
      {fileCount ? (
        <div className="preflight-summary">
          <div>
            <strong>{fileCount}</strong>
            <span className="muted"> {copy.submissionFiles}</span>
          </div>
          <div>
            <strong>{submissionResult?.summary.validFunctions.length ?? 0}</strong>
            <span className="muted"> {copy.preflightFunctions}</span>
          </div>
          <div>
            <strong>{submissionResult?.summary.issues.length ?? 0}</strong>
            <span className="muted"> {copy.preflightIssues}</span>
          </div>
        </div>
      ) : null}
      {submissionResult?.summary.issues.length ? (
        <ul className="preflight-issue-list">
          {submissionResult.summary.issues.map((issue, index) => (
            <li key={`${issue.code}-${issue.path ?? ""}-${issue.functionName ?? ""}-${index}`}>
              <span>{issue.message}</span>
              {issue.path ? <span className="muted">{issue.path}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function isSubmissionProcessing(status: string | null) {
  return status === "validating" || status === "structure_valid" || status === "processing";
}

function ProcessingWaitPanel({ copy, startedAt }: { copy: CodingHomeworkCopy; startedAt: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);
  const elapsedSeconds = startedAt ? Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000)) : 0;

  return (
    <section className="stack">
      <style>{`@keyframes coding-homework-spin { to { transform: rotate(360deg); } }`}</style>
      <div className="section-subheading">
        <div>
          <h3>{copy.challengeQuestions}</h3>
          <p className="muted">{copy.submissionProcessingDetail}</p>
          <p className="muted">
            {formatMessage(copy.submissionProcessingElapsed, { seconds: elapsedSeconds })} · {copy.submissionProcessingPoll}
          </p>
        </div>
        <span className="status-pill is-enabled" style={{ alignItems: "center", display: "inline-flex", gap: "0.45rem" }}>
          <span aria-hidden="true" style={spinnerStyle} />
          {copy.submissionProcessing}
        </span>
      </div>
    </section>
  );
}

const spinnerStyle = {
  animation: "coding-homework-spin 0.9s linear infinite",
  border: "2px solid rgba(13, 27, 71, 0.2)",
  borderTopColor: "#0d1b47",
  borderRadius: "999px",
  display: "inline-block",
  height: "0.85rem",
  width: "0.85rem"
} as const;

function ChallengeQuestionsPanel({
  locale,
  answers,
  copy,
  onAnswerChange,
  onSave,
  onSubmit,
  questions,
  saving,
  status,
  submitting,
  timedOut
}: {
  locale: CodingHomeworkLocale;
  answers: Record<string, string>;
  copy: CodingHomeworkCopy;
  onAnswerChange: (questionId: string, answer: string) => void;
  onSave: () => void;
  onSubmit: () => void;
  questions: CodingHomeworkStudentChallengeQuestionRecord[];
  saving: boolean;
  status: string | null;
  submitting: boolean;
  timedOut: boolean;
}) {
  const [confirmingAnswers, setConfirmingAnswers] = useState(false);
  if (!questions.length) {
    return null;
  }

  const complete = status === "ready_for_grading" || status === "graded";

  return (
    <section className="stack">
      <div className="section-subheading">
        <div>
          <h3>{copy.challengeQuestions}</h3>
          <p className="muted">{complete ? copy.answersComplete : copy.challengeQuestionsReady}</p>
        </div>
        <span className={complete ? "status-pill is-enabled" : "status-pill"}>{complete ? copy.submissionComplete : copy.challengesReady}</span>
      </div>
      <div className="homework-challenge-list">
        {questions.map((question, index) => <HomeworkChallengeQuestion key={question.id}
          question={question} number={index + 1} total={questions.length} locale={locale}
          disabled={complete || timedOut} value={answers[question.id] ?? ""}
          onChange={value => onAnswerChange(question.id, value)} />)}
      </div>
      {complete ? null : (
        <div className="inline-actions">
          <button className="button secondary" disabled={saving || submitting || timedOut} type="button" onClick={onSave}>
            <ActionIcon name="save" />
            {saving ? "..." : copy.saveDraft}
          </button>
          <button className="button primary" disabled={saving || submitting || timedOut} type="button" onClick={() => setConfirmingAnswers(true)}>
            <ActionIcon name="submit" />
            {submitting ? "..." : copy.submitAnswers}
          </button>
        </div>
      )}
      <HomeworkAnswerConfirmation open={confirmingAnswers && !complete && !timedOut && !submitting} questions={questions} answers={answers} locale={locale}
        onCancel={() => setConfirmingAnswers(false)} onConfirm={() => { setConfirmingAnswers(false); onSubmit(); }} />
    </section>
  );
}

function NumberField({
  id,
  label,
  max,
  min,
  onChange,
  value
}: {
  id: string;
  label: string;
  max: number;
  min: number;
  onChange: (value: number) => void;
  value: number;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} max={max} min={min} type="number" value={value} onChange={(event) => onChange(readNumber(event.target.value, min))} />
    </div>
  );
}

function TextAreaField({
  id,
  label,
  onChange,
  value
}: {
  id: string;
  label: string;
  onChange: (value: string) => void;
  value: string;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <textarea id={id} rows={3} value={value} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

async function fileToUploadInput(file: File) {
  return {
    base64: bufferToBase64(await file.arrayBuffer()),
    fileName: file.name,
    mimeType: file.type || undefined
  };
}

function bufferToBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

function uploadIdempotencyKey(activityId: string, file: File) {
  return `submission:${activityId}:${file.name}:${file.size}:${file.lastModified}`.replace(/[^a-zA-Z0-9._:-]/g, "_").slice(0, 120);
}

function requirementsToDraft(requirements: CodingHomeworkAuthoringSubmissionRequirements): RequirementDraft {
  return {
    providedFunctions: requirements.providedFunctions, providedFiles: requirements.providedFiles,
    signatureRequirements: requirements.requiredFunctions,
    allowedExtensionsText: requirements.allowedExtensions.join(", "),
    ignoredPathsText: requirements.ignoredPaths.join("\n"),
    maxArchiveMb: Math.max(1, Math.round(requirements.maxArchiveBytes / (1024 * 1024))),
    maxFileCount: requirements.maxFileCount,
    requiredFilesText: requirements.requiredFiles.map((item) => item.path).join("\n"),
    requiredFoldersText: requirements.requiredFolders.map((item) => item.path).join("\n"),
    requiredFunctionsText: requirements.requiredFunctions.map((item) => (item.filePath ? `${item.filePath}:${item.name}` : item.name)).join("\n")
  };
}

function draftToRequirements(draft: RequirementDraft, languageKey: string): CodingHomeworkAuthoringSubmissionRequirements {
  return {
    providedFunctions: draft.providedFunctions, providedFiles: draft.providedFiles,
    allowedExtensions: splitCommaList(draft.allowedExtensionsText),
    ignoredPaths: splitLineList(draft.ignoredPathsText),
    languageKey,
    maxArchiveBytes: Math.max(1, draft.maxArchiveMb) * 1024 * 1024,
    maxFileCount: Math.max(1, draft.maxFileCount),
    requiredFiles: splitLineList(draft.requiredFilesText).map((path) => ({ path })),
    requiredFolders: splitLineList(draft.requiredFoldersText).map((path) => ({ path })),
    requiredFunctions: splitLineList(draft.requiredFunctionsText).map((line) => {
      const separatorIndex = line.lastIndexOf(":");
      const filePath = separatorIndex > 0 ? line.slice(0, separatorIndex).trim() : undefined;
      const name = separatorIndex > 0 ? line.slice(separatorIndex + 1).trim() : line;
      const signature = draft.signatureRequirements.find(fn => fn.name === name && fn.filePath === filePath);
      return { ...signature, filePath, name, required: true };
    })
  };
}

function splitLineList(value: string) {
  return value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function splitCommaList(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function serializeSnapshot(input: {
  assignment: CodingHomeworkAssignmentRecord;
  description: string;
  requirementDraft: RequirementDraft;
  title: string;
}) {
  return JSON.stringify({
    assignment: input.assignment,
    description: input.description,
    requirementDraft: input.requirementDraft,
    title: input.title
  });
}

function readNumber(value: unknown, fallback: number) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function readString(value: unknown, fallback: string) {
  return typeof value === "string" ? value : fallback;
}

function formatMessage(template: string, params: Record<string, string | number>) {
  return Object.entries(params).reduce((current, [key, value]) => current.replaceAll(`{${key}}`, String(value)), template);
}
