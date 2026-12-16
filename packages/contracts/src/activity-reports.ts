export type ActivityLogCursor = { at: string; id: string };
export type ActivityAccessEventType = "activity_opened" | "activity_access_blocked" | "seb_activated";
export type ActivityAccessDenialReason = "unavailable" | "hidden" | "closed" | "seb_required" | "seb_rejected" | "denied";
export type ActivityLogType = ActivityAccessEventType | "attempt_started" | "submitted" | "files_submitted" | "automatic_hand_in" | "submission_cancelled" | "challenges_reset" | "questions_ready" | "processing_failed"
  | "auto_graded" | "manual_graded" | "overridden" | "regraded" | "released" | "hidden" | "submission_deleted" | "submission_reopened" | "ai_feedback_recorded" | "assessment_mode_changed";
export type ActivityLogEvidence = {
  id: string; at: string; type: ActivityLogType; groupId: string; participantId: string;
  actorUserId?: string | null; attemptNumber?: number | null; reason?: string | null; accessDenialReason?: ActivityAccessDenialReason | null;
};
export type ActivityLogEntry = Omit<ActivityLogEvidence, "actorUserId"> & { student: string; group: string; actor: string | null };
export type ActivityLogPage = { entries: ActivityLogEntry[]; nextCursor: ActivityLogCursor | null };
export type ActivityStudentAction = {
  id: string; participantId: string; groupId: string; targetId: string;
  labels: Record<string, string>; messages: Record<string, string>; reasonLabels: Record<string, string>;
  icon: "cancel" | "reset";
};
export type ActivityStudentActionList = { actions: ActivityStudentAction[]; issues: string[] };
export type ActivityBatchAction = {
  id: string; icon: "cancel" | "reset"; revision: string; participantIds: string[];
  labels: Record<string, string>; messages: Record<string, string>; reasonLabels: Record<string, string>;
};
export type ActivityBatchActionList = { actions: ActivityBatchAction[] };
export type ActivityClassAssessmentOverview = {
  handIns: number;
  tests: Array<{
    id: string;
    title: string;
    functionName: string;
    filePath: string;
    scored: boolean;
    passed: number;
    failed: number;
    skipped: number;
    notRun: number;
  }>;
  rubrics: Array<{
    kind: "code" | "answers";
    criteria: Array<{
      id: string;
      title: string;
      weightPercent: number;
      count: number;
      average: number | null;
      bands: number[];
    }>;
  }>;
};
