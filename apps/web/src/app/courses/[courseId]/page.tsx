"use client";
import { HelpLabel } from "@cognelo/activity-ui";

import { DialogHeader, useNotifications } from "@cognelo/activity-ui";

import { useApplicationTime, isZonedMidnight } from "@cognelo/activity-ui";

import { ContextMenu, ProgressDialog, useBodyScrollLock, useDialogs } from "@cognelo/activity-ui";
import { resolveLocalizedText, type ContentTypeDefinition } from "@cognelo/content-type-sdk";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  CSSProperties,
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import { AppShell } from "@/components/app-shell";
import { ActivityPickerDialog } from "@/components/activity-picker-dialog";
import { ActivitySettingsModal } from "@/components/activity-settings-dialog";
import { canManageSebPasswords, useSebPasswordDownload } from "@/components/seb-passwords";
import { ActivityTypeIcon, AppIcon, FolderContentIcon as SharedFolderContentIcon } from "@/components/app-icon";
import { useAuth } from "@/components/auth-provider";
import { CourseSettingsPanel, type CourseSettingsSection } from "@/components/course-settings-panel";
import { CourseParticipantsPanel } from "@/components/course-participants-panel";
import { CourseStudentGroupingsPanel } from "@/components/student-groupings-panel";
import { CourseStaffPanel } from "@/components/course-staff-panel";
import { CourseGradeChallengesPanel } from "@/components/course-grade-challenges-panel";
import { GradebookSummaryRow } from "@/components/gradebook-summary-row";
import { GradebookExportDialog, type GradebookExportTarget } from "@/components/gradebook-export-dialog";
import { WorkspaceTabs } from "@/components/workspace-tabs";
import {
  api,
  ActivityBank,
  ActivityBankSyncStatus,
  ActivityDefinition,
  ActivityType,
  AiAgentConnection,
  Course,
  CourseGroup,
  CourseContentItem,
  CourseContentResource,
  CourseGradebookSummary,
  CourseMaterial,
  GradebookStatus,
  SubjectOption
} from "@/lib/api";
import { ContentTypeIcon as MaterialTypeIcon, contentResourceEditorHref, resolveContentResourcePresentation, resolveContentTypeSettingsRenderer } from "@/lib/content-type-renderers";
import { defaultDuplicateActivityTitle } from "@/lib/activity-bank-titles";
import { activityCreationConfig } from "@/lib/activity-creation-defaults";
import { useI18n } from "@/lib/i18n";
import { resolveCourseWorkspaceTab } from "@/lib/navigation";
import { useCourseContentFolders } from "@/lib/use-course-content-folders";

type ContentDropPlacement = "after" | "before" | "inside";
type ContentDropTarget = { id: string; type: "root" } | { id: string; placement: ContentDropPlacement; type: "content" };
type ContentContextMenu = {
  itemId: string;
  point?: { x: number; y: number };
};
type BankSyncAction = "retrieve_original" | "retrieve_latest" | "publish_to_bank";
const contentDragActivationDistance = 8;

export default function CourseDetailPage() {
  const { timeZone } = useApplicationTime();
  const params = useParams<{ courseId: string }>();
  const courseId = params.courseId;
  const sebPasswords = useSebPasswordDownload(courseId);
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeCourseTab = resolveCourseWorkspaceTab(searchParams.get("tab"));
  const { user, loading: authLoading } = useAuth();
  const { locale, t } = useI18n();
  const dialogs = useDialogs();
  const [course, setCourse] = useState<Course | null>(null);
  const [contentGroup, setContentGroup] = useState<CourseGroup | null>(null);
  const [contentViewSelectorMode, setContentViewSelectorMode] = useState<"course" | "group">(
    () => searchParams.get("view") === "group" ? "group" : "course"
  );
  const [lastSelectedContentGroupId, setLastSelectedContentGroupId] = useState<string | null>(null);
  const [activityTypes, setActivityTypes] = useState<ActivityType[]>([]);
  const [activityDefinitions, setActivityDefinitions] = useState<ActivityDefinition[]>([]);
  const [contentTypeDefinitions, setContentTypeDefinitions] = useState<ContentTypeDefinition[]>([]);
  const [activeContentTypeDefinitions, setActiveContentTypeDefinitions] = useState<ContentTypeDefinition[]>([]);
  const [contentResources, setContentResources] = useState<CourseContentResource[]>([]);
  const [activityBanks, setActivityBanks] = useState<ActivityBank[]>([]);
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [aiAgentConnections, setAiAgentConnections] = useState<AiAgentConnection[]>([]);
  const [gradebook, setGradebook] = useState<CourseGradebookSummary | null>(null);
  const [contentItems, setContentItems] = useState<CourseContentItem[]>([]);
  const [contentLoading, setContentLoading] = useState(true);
  const [gradebookLoading, setGradebookLoading] = useState(activeCourseTab === "gradebook");
  const [gradebookGroupId, setGradebookGroupId] = useState(() => searchParams.get("tab") === "gradebook" ? searchParams.get("groupId") ?? "" : "");
  const [gradebookActivityId, setGradebookActivityId] = useState("");
  const [gradebookStatus, setGradebookStatus] = useState<GradebookStatus>("all");
  const [gradebookSearch, setGradebookSearch] = useState("");
  const [gradebookQuery, setGradebookQuery] = useState("");
  const [gradebookConcept, setGradebookConcept] = useState<{ id: string; title: string } | null>(null);
  const gradebookConceptId = gradebookConcept?.id ?? "";
  const [savingReleaseItemId, setSavingReleaseItemId] = useState<string | null>(null);
  const [gradeReleaseProgress, setGradeReleaseProgress] = useState<{ completed: number; total: number; released: boolean } | null>(null);
  const [expandedGradebookActivityIds, setExpandedGradebookActivityIds] = useState<Set<string>>(new Set());
  const [showActivityPicker, setShowActivityPicker] = useState(false);
  const [pickerParentId, setPickerParentId] = useState("");
  const [pickerIsVisible, setPickerIsVisible] = useState(true);
  const [isAddingActivity, setIsAddingActivity] = useState(false);
  const [attachingBankActivityTitle, setAttachingBankActivityTitle] = useState<string | null>(null);
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editingFolderTitle, setEditingFolderTitle] = useState("");
  const [editingFolderSelectAll, setEditingFolderSelectAll] = useState(false);
  const [settingsContentItemId, setSettingsContentItemId] = useState<string | null>(null);
  const [settingsMaterialTitle, setSettingsMaterialTitle] = useState("");
  const [settingsMaterialUrl, setSettingsMaterialUrl] = useState("");
  const [settingsMaterialVisible, setSettingsMaterialVisible] = useState(true);
  const [settingsMaterialBody, setSettingsMaterialBody] = useState("");
  const [settingsMaterialMetadata, setSettingsMaterialMetadata] = useState<Record<string, unknown> | null>(null);
  const [settingsMaterialFile, setSettingsMaterialFile] = useState<File | null>(null);
  const [settingsError, setSettingsError] = useState("");
  const [draggingContentItemId, setDraggingContentItemId] = useState<string | null>(null);
  const [dragPreview, setDragPreview] = useState<{ title: string; x: number; y: number } | null>(null);
  const [contentDropTarget, setContentDropTarget] = useState<ContentDropTarget | null>(null);
  const [error, setError] = useState("");
  const [materialActionError, setMaterialActionError] = useState("");
  const [contentContextMenu, setContentContextMenu] = useState<ContentContextMenu | null>(null);
  const [contentContextMenuAnchor, setContentContextMenuAnchor] = useState<HTMLButtonElement | null>(null);
  const [gradebookExportTarget, setGradebookExportTarget] = useState<GradebookExportTarget | null>(null);
  const [pickerFolderMenuOpen, setPickerFolderMenuOpen] = useState(false);
  const [contentHeaderMenuOpen, setContentHeaderMenuOpen] = useState(false);
  const [contentHeaderMenuAnchor, setContentHeaderMenuAnchor] = useState<HTMLButtonElement | null>(null);
  const [duplicatingCourseActivity, setDuplicatingCourseActivity] = useState<
    { kind: "activity"; activityId: string; contentItemId: string; isTest: boolean } | { kind: "content"; contentItemId: string } | null
  >(null);
  const [duplicateCourseActivityTitle, setDuplicateCourseActivityTitle] = useState("");
  const [isDuplicatingCourseActivity, setIsDuplicatingCourseActivity] = useState(false);
  const notifications = useNotifications();
  const [publishTarget, setPublishTarget] = useState<{ activityId: string; title: string; bankId: string } | null>(null);
  const [bankSyncDialog, setBankSyncDialog] = useState<{ activityId: string; title: string; sync: ActivityBankSyncStatus } | null>(null);
  const [bankSyncLoading, setBankSyncLoading] = useState(false);
  const [performingBankSync, setPerformingBankSync] = useState(false);
  const [bankSyncError, setBankSyncError] = useState("");
  const [bankSyncConfirmation, setBankSyncConfirmation] = useState<BankSyncAction | null>(null);
  const folderTitleInputRef = useRef<HTMLInputElement | null>(null);
  const cancelFolderEditRef = useRef(false);
  const skipFolderBlurRef = useRef(false);
  const initializedGroupSelectionCourseIdRef = useRef<string | null>(null);
  const refreshRequestIdRef = useRef(0);
  const requestedContentGroupId = searchParams.get("view") === "group" ? searchParams.get("groupId") : null;
  const {
    collapsedFolderIds: collapsedContentFolderIds,
    toggleFolder: toggleContentFolder,
    openFolder: openContentFolder,
    expandAllFolders,
    collapseAllFolders
  } = useCourseContentFolders({
    courseId, groupId: requestedContentGroupId, userId: user?.id, scope: "teacher", contentItems,
    active: activeCourseTab === "content"
  });
  const canViewSubjectCatalog = Boolean(user?.roles.some((userRole) =>
    userRole === "admin" || userRole === "course_manager" || userRole === "teacher"
  ));

  useEffect(() => {
    setContentViewSelectorMode(requestedContentGroupId ? "group" : "course");
    if (requestedContentGroupId) {
      setLastSelectedContentGroupId(requestedContentGroupId);
    }
  }, [requestedContentGroupId]);

  useEffect(() => {
    const timeout = window.setTimeout(() => setGradebookQuery(gradebookSearch.trim()), 250);
    return () => window.clearTimeout(timeout);
  }, [gradebookSearch]);

  const refresh = useCallback(async ({ showContentLoading = false }: { showContentLoading?: boolean } = {}) => {
    const requestId = ++refreshRequestIdRef.current;
    const isCurrentRequest = () => refreshRequestIdRef.current === requestId;
    // Keep the mounted tree and its height during mutation refreshes so the
    // browser does not clamp the teacher's scroll position to a loading message.
    if (showContentLoading) setContentLoading(activeCourseTab === "content");
    setGradebookLoading(activeCourseTab === "gradebook");

    try {
      const [courseResult, typeResult] = await Promise.all([api.course(courseId), api.activityTypes()]);
      if (!isCurrentRequest()) return;
      setCourse(courseResult.course);
      setActivityTypes(typeResult.activityTypes);
      setActivityDefinitions(typeResult.registeredDefinitions);
      const userCanManage = Boolean(courseResult.course.permissions?.canManageCourse);
      if (!userCanManage) {
        setGradebook(null);
        setContentItems([]);
        setContentTypeDefinitions([]);
        setActiveContentTypeDefinitions([]);
        setContentResources([]);
        setSubjects([]);
        setContentGroup(null);
        setActivityBanks([]);
        setContentLoading(false);
        setGradebookLoading(false);
        return;
      }

      const validContentGroupId = requestedContentGroupId && courseResult.course.groups?.some((group) => group.id === requestedContentGroupId)
        ? requestedContentGroupId
        : null;
      const contentRequest = activeCourseTab === "content"
        ? Promise.all([
            validContentGroupId ? api.groupContent(courseId, validContentGroupId) : api.courseContent(courseId),
            api.courseContentTypes(courseId),
            validContentGroupId ? api.groupContentResources(courseId, validContentGroupId) : api.courseContentResources(courseId),
            validContentGroupId ? api.group(courseId, validContentGroupId) : Promise.resolve(null)
          ]).then(([contentResult, contentTypesResult, contentResourcesResult, contentGroupResult]) => {
            if (!isCurrentRequest()) return;
            setContentItems(contentResult.contentItems);
            setContentTypeDefinitions(contentTypesResult.contentTypes);
            setActiveContentTypeDefinitions(contentTypesResult.activeContentTypes ?? contentTypesResult.contentTypes);
            setContentResources(contentResourcesResult.resources);
            setContentGroup(contentGroupResult?.group ?? null);
          }).finally(() => {
            if (isCurrentRequest()) setContentLoading(false);
          })
        : Promise.resolve();
      const subjectsRequest = (canViewSubjectCatalog
        ? api.subjectOptions()
        : Promise.resolve({ subjects: courseResult.course.subject ? [courseResult.course.subject] : [] })
      ).then((subjectsResult) => {
        if (isCurrentRequest()) setSubjects(subjectsResult.subjects);
      });
      const gradebookRequest = activeCourseTab === "gradebook" && courseResult.course.permissions?.canViewGradebook
        ? api.courseGradebookSummary(courseId, {
            groupId: gradebookGroupId || undefined,
            activityId: gradebookActivityId || undefined,
            status: gradebookStatus,
            query: gradebookQuery || undefined,
            conceptId: gradebookConceptId || undefined
          }).then((gradebookResult) => {
            if (isCurrentRequest()) setGradebook(gradebookResult.gradebook);
          }).finally(() => {
            if (isCurrentRequest()) setGradebookLoading(false);
          })
        : Promise.resolve();
      const aiConnectionsRequest = api
        .aiAgentConnections()
        .then((aiAgentResult) => {
          if (isCurrentRequest()) {
            setAiAgentConnections(aiAgentResult.connections.filter((connection) => connection.isEnabled));
          }
        })
        .catch(() => {
          if (isCurrentRequest()) setAiAgentConnections([]);
        });
      const banksRequest = canViewSubjectCatalog && courseResult.course.subjectId
        ? api.activityBanks(courseResult.course.subjectId).then((banksResult) => {
            if (isCurrentRequest()) setActivityBanks(banksResult.activityBanks);
          })
        : Promise.resolve().then(() => {
            if (isCurrentRequest()) setActivityBanks([]);
          });

      await Promise.all([contentRequest, subjectsRequest, gradebookRequest, aiConnectionsRequest, banksRequest]);
    } catch (err) {
      if (!isCurrentRequest()) return;
      setContentLoading(false);
      setGradebookLoading(false);
      throw err;
    }
  }, [activeCourseTab, canViewSubjectCatalog, courseId, gradebookActivityId, gradebookGroupId, gradebookStatus, gradebookQuery, gradebookConceptId, requestedContentGroupId]);

  useEffect(() => {
    refresh({ showContentLoading: true }).catch((err) => setError(err instanceof Error ? err.message : t("courseDetail.loadError")));
  }, [refresh, t]);

  useEffect(() => {
    if (!editingFolderId) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const input = folderTitleInputRef.current;
      if (!input || input.dataset.folderId !== editingFolderId) {
        return;
      }
      input.focus();
      if (editingFolderSelectAll) {
        input.select();
      } else {
        const end = input.value.length;
        input.setSelectionRange(end, end);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editingFolderId, editingFolderSelectAll, contentItems]);

  async function setGradebookRelease(gradebookItemId: string, released: boolean, activityTitle: string) {
    const confirmed = await dialogs.confirm({
      message: t(released ? "courseDetail.releaseGradesConfirm" : "courseDetail.hideGradesConfirm", { title: activityTitle })
    });
    if (!confirmed) {
      return;
    }

    setSavingReleaseItemId(gradebookItemId);
    setError("");
    try {
      await api.setGradebookItemRelease(courseId, gradebookItemId, { released });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("courseDetail.gradeReleaseError"));
    } finally {
      setSavingReleaseItemId(null);
    }
  }

  async function setGradebookItemsRelease(gradebookItemIds: string[], released: boolean, activityTitle: string) {
    const uniqueItemIds = [...new Set(gradebookItemIds)];
    if (!uniqueItemIds.length) {
      return;
    }

    const confirmed = await dialogs.confirm({
      message: t(released ? "courseDetail.releaseGradesConfirm" : "courseDetail.hideGradesConfirm", { title: activityTitle })
    });
    if (!confirmed) {
      return;
    }

    setSavingReleaseItemId(uniqueItemIds.join(":"));
    setGradeReleaseProgress({ completed: 0, total: uniqueItemIds.length, released });
    setError("");
    try {
      const results = await Promise.allSettled(uniqueItemIds.map(async (itemId) => {
        try {
          await api.setGradebookItemRelease(courseId, itemId, { released });
        } finally {
          setGradeReleaseProgress((current) => current
            ? { ...current, completed: current.completed + 1 }
            : current);
        }
      }));
      const failure = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
      if (failure) throw failure.reason;
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("courseDetail.gradeReleaseError"));
    } finally {
      setSavingReleaseItemId(null);
      setGradeReleaseProgress(null);
    }
  }

  function toggleGradebookActivity(activityId: string) {
    setExpandedGradebookActivityIds((current) => {
      const next = new Set(current);
      if (next.has(activityId)) {
        next.delete(activityId);
      } else {
        next.add(activityId);
      }
      return next;
    });
  }

  const canManage = Boolean(course?.permissions?.canManageCourse);
  const sortedCourseGroups = useMemo(
    () => [...(course?.groups ?? [])].sort((left, right) => compareGroupTitles(left.title, right.title, locale)),
    [course?.groups, locale]
  );
  const sortedGradebookGroups = useMemo(
    () => [...(gradebook?.groups ?? [])].sort((left, right) => compareGroupTitles(left.title, right.title, locale)),
    [gradebook?.groups, locale]
  );
  const studentRedirectGroupId = course && !canManage ? sortedCourseGroups[0]?.id : null;
  const gradebookActivities = gradebook?.activitySummaries ?? [];
  const gradebookConcepts = useMemo(
    () => [
      ...(gradebook?.concepts ?? []),
      ...(gradebookConcept && !gradebook?.concepts?.some((concept) => concept.id === gradebookConcept.id) ? [gradebookConcept] : [])
    ].sort((left, right) => left.title.localeCompare(right.title, locale, { numeric: true, sensitivity: "base" })),
    [gradebook?.concepts, gradebookConcept, locale]
  );
  const gradebookOverview = gradebook?.overview ?? {
    activityCount: 0,
    submissionCount: 0,
    gradedCount: 0,
    meanScore: null,
    meanMaxScore: null
  };

  useEffect(() => {
    if (!course || course.id !== courseId || initializedGroupSelectionCourseIdRef.current === courseId) {
      return;
    }
    initializedGroupSelectionCourseIdRef.current = courseId;
    setLastSelectedContentGroupId(null);
    if (!requestedContentGroupId || !sortedCourseGroups.length) {
      return;
    }

    const firstGroupId = sortedCourseGroups[0].id;
    const requestedGroupExists = sortedCourseGroups.some((group) => group.id === requestedContentGroupId);
    const navigationEntry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const initialGroupId = navigationEntry?.type === "reload"
      ? firstGroupId
      : requestedGroupExists ? requestedContentGroupId : firstGroupId;
    setContentViewSelectorMode("group");
    setLastSelectedContentGroupId(initialGroupId);
    if (initialGroupId !== requestedContentGroupId) {
      router.replace(`/courses/${courseId}?tab=content&view=group&groupId=${encodeURIComponent(initialGroupId)}`);
    }
  }, [course, courseId, requestedContentGroupId, router, sortedCourseGroups]);

  function openGroupContentView() {
    const rememberedGroupId = lastSelectedContentGroupId && sortedCourseGroups.some((group) => group.id === lastSelectedContentGroupId)
      ? lastSelectedContentGroupId
      : null;
    const groupId = rememberedGroupId ?? sortedCourseGroups[0]?.id;
    if (!groupId) {
      return;
    }
    setContentViewSelectorMode("group");
    setLastSelectedContentGroupId(groupId);
    router.push(`/courses/${courseId}?tab=content&view=group&groupId=${encodeURIComponent(groupId)}`);
  }

  useEffect(() => {
    if (studentRedirectGroupId) {
      router.replace(`/courses/${courseId}/groups/${studentRedirectGroupId}`);
    }
  }, [courseId, router, studentRedirectGroupId]);

  useBodyScrollLock(showActivityPicker || Boolean(publishTarget));

  useEffect(() => {
    if (!showActivityPicker) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setShowActivityPicker(false);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [showActivityPicker]);

  useEffect(() => {
    if (!pickerFolderMenuOpen) {
      return;
    }

    function closeMenu() {
      setPickerFolderMenuOpen(false);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setPickerFolderMenuOpen(false);
      }
    }

    window.addEventListener("click", closeMenu);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("click", closeMenu);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [pickerFolderMenuOpen]);

  async function createLocalActivity(selectedActivityTypeKey: string) {
    setError("");
    setIsAddingActivity(true);
    try {
      const selectedActivityCopy = activityCopy(selectedActivityTypeKey);
      const definition = activityDefinitions.find((candidate) => candidate.key === selectedActivityTypeKey);
      const result = await api.createActivity(courseId, {
        title: selectedActivityCopy.defaultTitle || t("courseDetail.defaultActivityTitle"),
        activityTypeKey: selectedActivityTypeKey,
        lifecycle: "draft",
        description: "",
        config: activityCreationConfig(selectedActivityTypeKey, definition, course?.subject?.programmingLanguage),
        metadata: { researchTags: [] },
        position: course?.activities?.length ?? 0,
        contentPlacement: buildPickerContentPlacement(selectedActivityCopy.defaultTitle || t("courseDetail.defaultActivityTitle"))
      });
      setShowActivityPicker(false);
      await refresh();
      router.push(`/courses/${courseId}/activities/${result.activity.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("courseDetail.createActivityError"));
    } finally {
      setIsAddingActivity(false);
    }
  }

  async function createLocalTest() {
    setError("");
    setIsAddingActivity(true);
    try {
      const definition = activityDefinitions.find((candidate) => candidate.key === "test");
      const localized = definition?.i18n?.[locale];
      const title = localized?.defaultTitle ?? "New test";
      const result = await api.createTest(courseId, {
        title,
        description: "",
        lifecycle: "draft",
        position: course?.activities?.length ?? 0,
        contentPlacement: buildPickerContentPlacement(title)
      });
      setShowActivityPicker(false);
      await refresh();
      router.push(`/courses/${courseId}/activities/${result.test.activityId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("courseDetail.createActivityError"));
    } finally {
      setIsAddingActivity(false);
    }
  }

  async function attachBankActivity(bankActivity: NonNullable<ActivityBank["activities"]>[number]) {
    setError("");
    setIsAddingActivity(true);
    setAttachingBankActivityTitle(bankActivity.title);
    try {
      if (bankActivity.activityType.key === "test") {
        await api.createTestFromBank(courseId, {
          bankActivityId: bankActivity.id,
          activityVersionId: bankActivity.currentVersionId ?? undefined,
          lifecycle: "draft",
          position: course?.activities?.length ?? 0,
          contentPlacement: buildPickerContentPlacement(bankActivity.title)
        });
      } else {
        await api.createActivity(courseId, {
          title: bankActivity.title,
          activityTypeKey: bankActivity.activityType.key,
          bankActivityId: bankActivity.id,
          activityVersionId: bankActivity.currentVersionId ?? undefined,
          lifecycle: "draft",
          description: bankActivity.description,
          config: {},
          metadata: { researchTags: [] },
          position: course?.activities?.length ?? 0,
          contentPlacement: buildPickerContentPlacement(bankActivity.title)
        });
      }
      setShowActivityPicker(false);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("courseDetail.createActivityError"));
    } finally {
      setIsAddingActivity(false);
      setAttachingBankActivityTitle(null);
    }
  }

  async function createInlineFolder(parentId: string | null) {
    setMaterialActionError("");
    setIsAddingActivity(true);
    try {
      const title = t("courseDetail.defaultFolderTitle");
      const result = await api.createContentFolder(courseId, {
        title,
        parentId,
        isVisible: true,
        position: 0
      });
      const siblings = contentItems.filter((item) => item.id !== result.contentItem.id && (item.parentId ?? null) === parentId && !item.groupId).sort(compareContentItems);
      await Promise.all([
        api.updateContentItem(courseId, result.contentItem.id, { position: 0 }),
        ...siblings.map((item, index) => api.updateContentItem(courseId, item.id, { position: index + 1 }))
      ]);
      if (parentId) {
        openContentFolder(parentId);
      }
      startEditingFolder({ ...result.contentItem, titleSnapshot: title }, true);
      await refresh();
    } catch (err) {
      setMaterialActionError(err instanceof Error ? err.message : t("courseDetail.createMaterialError"));
    } finally {
      setIsAddingActivity(false);
    }
  }

  async function createPickerContentResource(definition: ContentTypeDefinition) {
    setError("");
    setIsAddingActivity(true);
    try {
      const title = resolveLocalizedText(definition.defaultTitle, locale);
      const result = await api.createCourseContentResource(courseId, {
        contentTypeKey: definition.key,
        payload: { title },
        parentId: pickerParentId || null,
        isVisible: pickerIsVisible
      });
      if (definition.editorRendererKey) {
        setShowActivityPicker(false);
        router.push(contentResourceEditorHref(result.resource));
        return;
      }
      setSettingsContentItemId(result.contentItem.id);
      setSettingsMaterialTitle(title);
      setSettingsMaterialMetadata(null);
      setSettingsMaterialUrl("");
      setSettingsMaterialBody("");
      setSettingsMaterialFile(null);
      setShowActivityPicker(false);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("courseDetail.createMaterialError"));
    } finally {
      setIsAddingActivity(false);
    }
  }

  function materialHref(material: CourseMaterial) {
    if (legacyMaterialHasStoredFile(material)) {
      return withMaterialDownloadVersion(api.materialDownloadUrl(courseId, material.id), material);
    }
    return material.url ?? undefined;
  }

  function contentResourceDetail(resource: CourseContentResource) {
    const originalName = typeof resource.metadata?.originalName === "string" ? resource.metadata.originalName : undefined;
    const size = typeof resource.metadata?.size === "number" ? formatBytes(resource.metadata.size) : undefined;
    if (originalName && size) {
      return `${originalName} · ${size}`;
    }
    return originalName || (typeof resource.metadata?.url === "string" ? resource.metadata.url : undefined) || t("courseDetail.metadataOnly");
  }

  function activityCopy(activityTypeKey: string) {
    const definition = activityDefinitions.find((candidate) => candidate.key === activityTypeKey);
    const localized = definition?.i18n?.[locale];

    return {
      name: localized?.name ?? definition?.name ?? activityTypes.find((type) => type.key === activityTypeKey)?.name ?? activityTypeKey,
      description:
        localized?.description ??
        definition?.description ??
        activityTypes.find((type) => type.key === activityTypeKey)?.description ??
        "",
      defaultTitle: localized?.defaultTitle ?? definition?.name ?? activityTypeKey
    };
  }

  if (((authLoading || !course) && !canManage) || studentRedirectGroupId) {
    return (
      <AppShell>
        <main className="page stack">
          <p>{t("common.loading")}</p>
        </main>
      </AppShell>
    );
  }

  if (course && !canManage) {
    return (
      <AppShell>
        <main className="page stack">
          <section className="section stack">
            <div className="stack">
              <p className="eyebrow">{t("courseDetail.groupsEyebrow")}</p>
              <h1>{course.title}</h1>
              <p className="muted">{t("courseDetail.noAvailableGroups")}</p>
            </div>
            <div className="section-actions">
              <Link className="button secondary" href="/courses">
                <AppIcon name="back" />
                {t("courseDetail.backToCourses")}
              </Link>
            </div>
          </section>
        </main>
      </AppShell>
    );
  }

  const materials = course?.materials ?? [];
  const contentFolderOptions = flattenContentItems(contentItems, new Set())
    .filter(({ item }) => item.kind === "folder")
    .map(({ item, depth }) => ({ item, depth }));
  const selectedPickerFolder = pickerParentId ? contentFolderOptions.find(({ item }) => item.id === pickerParentId) ?? null : null;
  const attachedBankActivityIds = new Set(
    (course?.activities ?? [])
      .map((activity) => activity.bankActivityId)
      .filter((bankActivityId): bankActivityId is string => Boolean(bankActivityId))
  );
  const pickerContentTypes = contentTypeDefinitions;
  const visibleContentItems = flattenContentItems(contentItems, collapsedContentFolderIds);
  const courseMaterialById = new Map(materials.map((material) => [material.id, material]));
  const groupMaterialById = new Map((contentGroup?.materials ?? []).map((material) => [material.id, material]));
  const contentResourceById = new Map(contentResources.map((resource) => [resource.id, resource]));
  const contentTypeByKey = new Map(activeContentTypeDefinitions.map((definition) => [definition.key, definition]));
  const courseActivityById = new Map((course?.activities ?? []).map((activity) => [activity.id, activity]));
  const groupAssignmentById = new Map((contentGroup?.activities ?? []).map((assignment) => [assignment.id, assignment]));
  const settingsContentItem = settingsContentItemId ? contentItems.find((item) => item.id === settingsContentItemId) ?? null : null;
  const settingsActivity = settingsContentItem?.activityId ? courseActivityById.get(settingsContentItem.activityId) ?? null : null;
  const settingsContentResource = settingsContentItem?.contentResourceId ? contentResourceById.get(settingsContentItem.contentResourceId) ?? null : null;
  const settingsContentType = settingsContentResource ? contentTypeByKey.get(settingsContentResource.contentTypeKey) ?? null : null;
  const SettingsContentTypeRenderer = resolveContentTypeSettingsRenderer(settingsContentType?.settingsRendererKey);
  const activeCourseSettingsSection: CourseSettingsSection = searchParams.get("section") === "ai" ? "ai" : "general";
  const pickerPlacementPanel = (
    <div className="grid compact-form-grid activity-picker-placement">
      <div className="field">
        <span className="field-label" id="course-content-folder-label">{t("courseDetail.contentFolderLabel")}</span>
        <div className="folder-picker">
          <button
            aria-expanded={pickerFolderMenuOpen}
            aria-haspopup="listbox"
            aria-labelledby="course-content-folder-label course-content-folder-current"
            className="folder-picker-trigger"
            id="courseContentFolder"
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setPickerFolderMenuOpen((current) => !current);
            }}
          >
            <span className="folder-picker-current" id="course-content-folder-current">
              {selectedPickerFolder ? selectedPickerFolder.item.titleSnapshot ?? t("courseDetail.untitledFolder") : t("courseDetail.contentFolderRoot")}
            </span>
            <MaterialActionIcon name="down" />
          </button>
          {pickerFolderMenuOpen ? (
            <div className="folder-picker-menu" role="listbox" aria-labelledby="course-content-folder-label" onClick={(event) => event.stopPropagation()}>
              <button
                aria-selected={!pickerParentId}
                className={!pickerParentId ? "folder-picker-option is-selected" : "folder-picker-option"}
                role="option"
                style={{ "--folder-picker-depth": 0 } as CSSProperties}
                type="button"
                onClick={() => {
                  setPickerParentId("");
                  setPickerFolderMenuOpen(false);
                }}
              >
                <span className="folder-picker-tree-rails" aria-hidden="true" />
                <span className="folder-picker-folder-icon"><MaterialActionIcon name="folder" /></span>
                <span className="folder-picker-option-label">{t("courseDetail.contentFolderRoot")}</span>
              </button>
              {contentFolderOptions.map(({ item: folder, depth }) => (
                <button
                  key={folder.id}
                  aria-selected={pickerParentId === folder.id}
                  className={pickerParentId === folder.id ? "folder-picker-option is-selected" : "folder-picker-option"}
                  role="option"
                  style={{ "--folder-picker-depth": depth } as CSSProperties}
                  type="button"
                  onClick={() => {
                    setPickerParentId(folder.id);
                    setPickerFolderMenuOpen(false);
                  }}
                >
                  <span className="folder-picker-tree-rails" aria-hidden="true" />
                  <span className="folder-picker-folder-icon"><MaterialActionIcon name="folder" /></span>
                  <span className="folder-picker-option-label">{folder.titleSnapshot ?? t("courseDetail.untitledFolder")}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <label className="checkbox-row" htmlFor="courseContentVisible">
        <input id="courseContentVisible" type="checkbox" checked={pickerIsVisible} onChange={(event) => setPickerIsVisible(event.target.checked)} />
        <span>{t("courseDetail.contentVisibleLabel")}</span>
      </label>
    </div>
  );
  const pickerMaterialPanel = (
    <div className="activity-type-picker-grid">
      {pickerContentTypes.map((contentType) => (
        <button key={contentType.key} className="activity-type-option" disabled={isAddingActivity} onClick={() => createPickerContentResource(contentType)} type="button">
          <MaterialTypeIcon iconName={contentType.icon} />
          <span>
            <strong>{resolveLocalizedText(contentType.label, locale)}</strong>
            <small>{resolveLocalizedText(contentType.description, locale)}</small>
          </span>
        </button>
      ))}
    </div>
  );

  function buildPickerContentPlacement(titleSnapshot?: string) {
    return {
      parentId: pickerParentId || null,
      isVisible: pickerIsVisible,
      metadata: {},
      ...(titleSnapshot ? { titleSnapshot } : {})
    };
  }

  function openActivityPicker(parentId: string | null = null) {
    setPickerParentId(parentId ?? "");
    setPickerIsVisible(true);
    setShowActivityPicker(true);
    setContentContextMenu(null);
    setContentHeaderMenuOpen(false);
    setPickerFolderMenuOpen(false);
  }

  function expandAllContentFolders() {
    expandAllFolders();
    setContentHeaderMenuOpen(false);
  }

  function collapseAllContentFolders() {
    collapseAllFolders();
    setContentHeaderMenuOpen(false);
  }

  function openContentContextMenu(item: CourseContentItem, event: ReactMouseEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    setContentContextMenuAnchor(null);
    setContentContextMenu({
      itemId: item.id,
      point: { x: event.clientX, y: event.clientY }
    });
  }

  function openContentContextMenuFromButton(item: CourseContentItem, event: ReactMouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (contentContextMenu?.itemId === item.id) {
      setContentContextMenu(null);
      setContentContextMenuAnchor(null);
      return;
    }
    setContentContextMenuAnchor(event.currentTarget);
    setContentContextMenu({ itemId: item.id });
  }

  function startEditingFolder(item: CourseContentItem, selectAll: boolean) {
    cancelFolderEditRef.current = false;
    skipFolderBlurRef.current = false;
    setEditingFolderId(item.id);
    setEditingFolderTitle(item.titleSnapshot ?? t("courseDetail.defaultFolderTitle"));
    setEditingFolderSelectAll(selectAll);
  }

  function cancelFolderEdit() {
    cancelFolderEditRef.current = true;
    setEditingFolderId(null);
    setEditingFolderTitle("");
    setEditingFolderSelectAll(false);
  }

  async function commitFolderEdit(item: CourseContentItem) {
    if (cancelFolderEditRef.current) {
      cancelFolderEditRef.current = false;
      return;
    }
    if (editingFolderId !== item.id) {
      return;
    }
    const nextTitle = editingFolderTitle.trim() || t("courseDetail.defaultFolderTitle");
    setEditingFolderId(null);
    setEditingFolderTitle("");
    setEditingFolderSelectAll(false);
    if (nextTitle === (item.titleSnapshot ?? "")) {
      return;
    }
    setMaterialActionError("");
    try {
      await updateContentInScope(item, { titleSnapshot: nextTitle });
      await refresh();
    } catch (err) {
      setMaterialActionError(err instanceof Error ? err.message : t("courseDetail.contentUpdateError"));
    }
  }

  function handleFolderTitleBlur(item: CourseContentItem) {
    if (skipFolderBlurRef.current) {
      skipFolderBlurRef.current = false;
      return;
    }
    void commitFolderEdit(item);
  }

  function handleFolderTitleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>, item: CourseContentItem) {
    if (event.key === "Enter") {
      event.preventDefault();
      skipFolderBlurRef.current = true;
      void commitFolderEdit(item);
    }
    if (event.key === "Escape") {
      event.preventDefault();
      cancelFolderEdit();
    }
  }

  async function toggleContentVisibility(item: CourseContentItem) {
    setMaterialActionError("");
    try {
      if (contentGroup) {
        await api.updateGroupContentItem(courseId, contentGroup.id, item.id, { isVisible: !item.isVisible });
      } else {
        await updateContentInScope(item, { isVisible: !item.isVisible });
      }
      await refresh();
    } catch (err) {
      setMaterialActionError(err instanceof Error ? err.message : t("courseDetail.contentUpdateError"));
    }
  }

  async function removeContentItem(item: CourseContentItem) {
    const title = contentItemTitle(item);
    setMaterialActionError("");
    try {
      if (item.kind === "folder") {
        const { impact } = await api.contentItemDeletionImpact(courseId, item.id);
        if (impact.blockedActivities.length) {
          await dialogs.alert({
            title: t("courseDetail.folderDeleteBlockedTitle"),
            confirmLabel: t("common.close"),
            message: (
              <div className="stack">
                <p>{t("courseDetail.folderDeleteBlockedMessage")}</p>
                <ul>
                  {impact.blockedActivities.map((activity) => (
                    <li key={activity.activityId}>
                      {activity.title} — {t("courseDetail.recordedAttemptCount", { count: activity.recordedAttemptCount })}
                    </li>
                  ))}
                </ul>
                <p>{t("courseDetail.folderDeleteBlockedHelp")}</p>
              </div>
            )
          });
          return;
        }
      }

      let confirmRecordedAttempts = false;
      if (!contentGroup && item.activityId) {
        const { impact } = await api.activityDeletionImpact(courseId, item.activityId);
        if (impact.recordedAttemptCount > 0) {
          confirmRecordedAttempts = await dialogs.confirm({
            title: t("courseDetail.activityAttemptsWarningTitle"),
            message: t("courseDetail.activityAttemptsWarningMessage", {
              count: impact.recordedAttemptCount,
              title: impact.title
            }),
            confirmLabel: t("courseDetail.continueToDeleteConfirmation"),
            confirmVariant: "danger"
          });
          if (!confirmRecordedAttempts) return;
        }
      }

      const confirmed = await dialogs.confirm({
        message: t("courseDetail.removeContentItemConfirm", { title }),
        confirmLabel: t("common.remove"),
        confirmVariant: "danger"
      });
      if (!confirmed) return;

      if (contentGroup && item.courseGroupActivityId) {
        await api.deleteGroupActivityAssignment(courseId, contentGroup.id, item.courseGroupActivityId);
      } else if (item.activityId) {
        await api.deleteActivity(courseId, item.activityId, { confirmRecordedAttempts });
      } else if (item.materialId) {
        if (contentGroup && item.groupId && groupMaterialById.has(item.materialId)) {
          await api.deleteGroupMaterial(courseId, contentGroup.id, item.materialId);
        } else {
          await api.deleteMaterial(courseId, item.materialId);
        }
      } else if (item.contentResourceId) {
        if (contentGroup && item.groupId) {
          await api.deleteGroupContentResource(courseId, contentGroup.id, item.contentResourceId);
        } else {
          await api.deleteCourseContentResource(courseId, item.contentResourceId);
        }
      } else {
        await deleteContentInScope(item);
      }
      await refresh();
    } catch (err) {
      setMaterialActionError(err instanceof Error ? err.message : t("courseDetail.contentUpdateError"));
    }
  }

  async function duplicateContentActivity(event: FormEvent) {
    event.preventDefault();
    if (!duplicatingCourseActivity) return;
    setIsDuplicatingCourseActivity(true);
    setMaterialActionError("");
    try {
      if (duplicatingCourseActivity.kind === "content") {
        await api.duplicateCourseContentItem(courseId, duplicatingCourseActivity.contentItemId, duplicateCourseActivityTitle);
      } else {
        const input = { title: duplicateCourseActivityTitle, contentItemId: duplicatingCourseActivity.contentItemId };
        if (duplicatingCourseActivity.isTest) await api.duplicateTest(courseId, duplicatingCourseActivity.activityId, input);
        else await api.duplicateCourseActivity(courseId, duplicatingCourseActivity.activityId, input);
      }
      setDuplicatingCourseActivity(null);
      setDuplicateCourseActivityTitle("");
      await refresh();
    } catch (err) {
      setMaterialActionError(err instanceof Error ? err.message : t("courseDetail.duplicateActivityError"));
    } finally {
      setIsDuplicatingCourseActivity(false);
    }
  }

  async function publishNewBankActivity() {
    if (!publishTarget || bankSyncLoading) return;
    setBankSyncLoading(true);
    try {
      await api.publishActivityToBank(courseId, publishTarget.activityId, publishTarget.bankId);
      setPublishTarget(null);
      notifications.success(t("bankAccess.published"));
      await refresh();
    } catch (err) {
      notifications.error(err instanceof Error ? err.message : t("courseDetail.bankSyncError"));
    } finally { setBankSyncLoading(false); }
  }

  async function openBankSync(activityId: string, title: string) {
    setContentContextMenu(null);
    setBankSyncLoading(true);
    setBankSyncError("");
    setBankSyncConfirmation(null);
    try {
      const result = await api.courseActivityBankSyncStatus(courseId, activityId);
      setBankSyncDialog({ activityId, title, sync: result.sync });
    } catch (err) {
      setMaterialActionError(err instanceof Error ? err.message : t("courseDetail.bankSyncError"));
    } finally {
      setBankSyncLoading(false);
    }
  }

  async function performBankSync(action: BankSyncAction) {
    if (!bankSyncDialog) return;
    setBankSyncLoading(true);
    setPerformingBankSync(true);
    setBankSyncError("");
    try {
      await api.syncCourseActivityWithBank(courseId, bankSyncDialog.activityId, action);
      setBankSyncDialog(null);
      setBankSyncConfirmation(null);
      await refresh();
    } catch (err) {
      setBankSyncError(err instanceof Error ? err.message : t("courseDetail.bankSyncError"));
    } finally {
      setBankSyncLoading(false);
      setPerformingBankSync(false);
    }
  }

  function openContentSettings(item: CourseContentItem) {
    setSettingsMaterialVisible(item.isVisible);
    setSettingsContentItemId(item.id);
    setSettingsError("");
    setSettingsMaterialMetadata(null);
    if (item.activityId) {
      return;
    }
    if (item.materialId) {
      setSettingsMaterialTitle(item.titleSnapshot ?? "");
      setSettingsMaterialUrl("");
      setSettingsMaterialBody("");
      setSettingsMaterialFile(null);
      return;
    }
    if (item.contentResourceId) {
      const resource = contentResourceById.get(item.contentResourceId);
      setSettingsMaterialTitle(resource?.title ?? item.titleSnapshot ?? "");
      setSettingsMaterialUrl(typeof resource?.metadata?.url === "string" ? resource.metadata.url : "");
      setSettingsMaterialBody(typeof resource?.metadata?.body === "string" ? resource.metadata.body : "");
      setSettingsMaterialFile(null);
    }
  }

  function closeContentSettings() {
    setSettingsContentItemId(null);
    setSettingsError("");
    setSettingsMaterialFile(null);
  }

  async function saveContentResourceSettings(event: FormEvent) {
    event.preventDefault();
    const item = settingsContentItemId ? contentItems.find((candidate) => candidate.id === settingsContentItemId) : null;
    const resource = item?.contentResourceId ? contentResourceById.get(item.contentResourceId) : null;
    if (!item || !resource) {
      return;
    }

    setSettingsError("");
    try {
      let nextTitle = settingsMaterialTitle;
      const definition = contentTypeByKey.get(resource.contentTypeKey);
      if (definition?.embeddingSource === "file_upload") {
        if (settingsMaterialFile) {
          nextTitle = settingsMaterialTitle || settingsMaterialFile.name;
          await api.uploadCourseContentResourceFile(courseId, resource.id, {
            title: nextTitle,
            file: settingsMaterialFile
          });
        } else if (typeof resource.metadata?.storedName === "string") {
          await api.updateCourseContentResource(courseId, resource.id, {
            payload: { title: settingsMaterialTitle }
          });
        } else {
          setSettingsError(t("courseDetail.chooseFile"));
          return;
        }
      } else if (definition?.embeddingSource === "text_body") {
        await api.updateCourseContentResource(courseId, resource.id, {
          payload: {
            title: settingsMaterialTitle,
            ...(settingsMaterialMetadata ?? {})
          },
          isVisible: settingsMaterialVisible
        });
      } else {
        await api.updateCourseContentResource(courseId, resource.id, {
          payload: {
            ...(settingsMaterialMetadata ?? {}),
            title: settingsMaterialTitle,
            url: settingsMaterialUrl || undefined
          }
        });
      }
      await api.updateContentItem(courseId, item.id, { titleSnapshot: nextTitle });
      await refresh();
      closeContentSettings();
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : t("courseDetail.updateError"));
    }
  }

  async function updateContentInScope(
    item: CourseContentItem,
    input: { parentId?: string | null; isVisible?: boolean; position?: number; titleSnapshot?: string | null }
  ) {
    if (item.groupId) {
      await api.updateGroupContentItem(courseId, item.groupId, item.id, input);
    } else {
      await api.updateContentItem(courseId, item.id, input);
    }
  }

  async function deleteContentInScope(item: CourseContentItem) {
    if (item.groupId) {
      await api.deleteGroupContentItem(courseId, item.groupId, item.id);
    } else {
      await api.deleteContentItem(courseId, item.id);
    }
  }

  async function moveContentItemBesideTarget(dragged: CourseContentItem, target: CourseContentItem, placement: "before" | "after") {
    if ((dragged.groupId ?? null) !== (target.groupId ?? null)) {
      return;
    }

    const nextParentId = target.parentId ?? null;
    const nextGroupId = dragged.groupId ?? null;
    const siblings = contentItems
      .filter(
        (item) =>
          item.id !== dragged.id &&
          (item.parentId ?? null) === nextParentId &&
          (item.groupId ?? null) === nextGroupId
      )
      .sort(compareContentItems);
    const targetIndex = siblings.findIndex((item) => item.id === target.id);
    if (targetIndex === -1) {
      return;
    }

    siblings.splice(placement === "before" ? targetIndex : targetIndex + 1, 0, {
      ...dragged,
      parentId: nextParentId,
      groupId: nextGroupId
    });

    await Promise.all(
      siblings.map((item, index) =>
        updateContentInScope(item, {
          parentId: nextParentId,
          position: index
        })
      )
    );
  }

  async function moveContentItemIntoFolder(dragged: CourseContentItem, folder: CourseContentItem) {
    await updateContentInScope(dragged, {
      parentId: folder.id,
      position: nextContentPosition(folder.id, dragged.groupId ?? null)
    });
  }

  async function moveContentItemToRoot(dragged: CourseContentItem) {
    await updateContentInScope(dragged, {
      parentId: null,
      position: nextContentPosition(null, dragged.groupId ?? null)
    });
  }

  async function moveContentItemSafely(action: () => Promise<void>) {
    setMaterialActionError("");
    try {
      await action();
      await refresh();
    } catch (err) {
      setMaterialActionError(err instanceof Error ? err.message : t("courseDetail.contentUpdateError"));
    }
  }

  function nextContentPosition(parentId: string | null, groupId: string | null) {
    return contentItems.filter((item) => (item.parentId ?? null) === parentId && (item.groupId ?? null) === groupId).length;
  }

  function handleContentPointerDown(item: CourseContentItem, event: PointerEvent) {
    if (event.button !== 0 || contentGroup) {
      return;
    }
    event.preventDefault();
    const title = contentItemTitle(item);
    const startX = event.clientX;
    const startY = event.clientY;
    let dragStarted = false;

    const activateDrag = (x: number, y: number) => {
      if (dragStarted) {
        return true;
      }
      const deltaX = x - startX;
      const deltaY = y - startY;
      if (deltaX * deltaX + deltaY * deltaY < contentDragActivationDistance * contentDragActivationDistance) {
        return false;
      }
      dragStarted = true;
      setDraggingContentItemId(item.id);
      setDragPreview({ title, x, y });
      return true;
    };

    const movePreview = (moveEvent: globalThis.PointerEvent) => {
      if (!activateDrag(moveEvent.clientX, moveEvent.clientY)) {
        return;
      }
      setDragPreview((current) => (current ? { ...current, x: moveEvent.clientX, y: moveEvent.clientY } : current));
      setContentDropTarget(findContentDropTarget(moveEvent.clientX, moveEvent.clientY, item.id));
    };

    const finishDrag = async (upEvent: globalThis.PointerEvent) => {
      window.removeEventListener("pointercancel", cancelDrag);
      window.removeEventListener("pointermove", movePreview);
      const targetDescriptor = findContentDropTarget(upEvent.clientX, upEvent.clientY, item.id);
      setDraggingContentItemId(null);
      setDragPreview(null);
      setContentDropTarget(null);

      if (!dragStarted) {
        return;
      }

      if (targetDescriptor?.type === "root") {
        if (!item.parentId) {
          return;
        }
        await moveContentItemSafely(() => moveContentItemToRoot(item));
        return;
      }

      if (!targetDescriptor || targetDescriptor.type !== "content") {
        return;
      }

      const target = contentItems.find((candidate) => candidate.id === targetDescriptor.id);
      if (!target || target.id === item.id) {
        return;
      }

      await moveContentItemSafely(async () => {
        if (targetDescriptor.placement === "inside" && target.kind === "folder") {
          if (isContentDescendant(contentItems, target.id, item.id)) {
            setMaterialActionError(t("courseDetail.invalidFolderMove"));
            return;
          }
          await moveContentItemIntoFolder(item, target);
        } else {
          await moveContentItemBesideTarget(item, target, targetDescriptor.placement === "before" ? "before" : "after");
        }
      });
    };

    const cancelDrag = () => {
      setDraggingContentItemId(null);
      setDragPreview(null);
      setContentDropTarget(null);
      window.removeEventListener("pointerup", finishDrag);
      window.removeEventListener("pointermove", movePreview);
    };

    window.addEventListener("pointermove", movePreview);
    window.addEventListener("pointerup", finishDrag, { once: true });
    window.addEventListener("pointercancel", cancelDrag, { once: true });
  }

  function findContentDropTarget(x: number, y: number, draggedId: string) {
    const element = document.elementFromPoint(x, y);
    if (element?.closest("[data-content-root-drop='true']")) {
      return { id: "root", type: "root" as const };
    }

    const itemElement = element?.closest("[data-content-item-id]");
    if (!(itemElement instanceof HTMLElement)) {
      return null;
    }

    const targetId = itemElement.dataset.contentItemId;
    if (!targetId || targetId === draggedId) {
      return null;
    }

    const target = contentItems.find((candidate) => candidate.id === targetId);
    const rect = itemElement.getBoundingClientRect();
    const relativeY = rect.height > 0 ? (y - rect.top) / rect.height : 0.5;
    let placement: ContentDropPlacement;
    if (target?.kind === "folder" && relativeY >= 0.25 && relativeY <= 0.75) {
      placement = "inside";
    } else {
      placement = relativeY < 0.5 ? "before" : "after";
    }

    return { id: targetId, placement, type: "content" as const };
  }

  function contentItemTitle(item: CourseContentItem) {
    if (item.contentResourceId) {
      return contentResourceById.get(item.contentResourceId)?.title ?? item.titleSnapshot ?? t("courseDetail.untitledMaterial");
    }
    if (item.materialId) {
      return courseMaterialById.get(item.materialId)?.title ?? groupMaterialById.get(item.materialId)?.title ?? item.titleSnapshot ?? t("courseDetail.untitledMaterial");
    }
    if (item.courseGroupActivityId) {
      return groupAssignmentById.get(item.courseGroupActivityId)?.activity.title ?? item.titleSnapshot ?? t("courseDetail.defaultActivityTitle");
    }
    if (item.activityId) {
      return courseActivityById.get(item.activityId)?.title ?? item.titleSnapshot ?? t("courseDetail.defaultActivityTitle");
    }
    return item.titleSnapshot ?? t("courseDetail.untitledFolder");
  }

  function contentItemHref(item: CourseContentItem) {
    if (contentGroup && item.courseGroupActivityId) {
      const assignment = groupAssignmentById.get(item.courseGroupActivityId);
      if (!assignment) return null;
      return course?.permissions?.canViewGradebook
        ? `/courses/${courseId}/gradebook/activities/${assignment.activity.id}?origin=content&report=overview&groupId=${encodeURIComponent(contentGroup.id)}`
        : `/courses/${courseId}/groups/${contentGroup.id}/activities/assigned/${assignment.activity.id}`;
    }
    if (item.activityId && courseActivityById.has(item.activityId)) {
      return course?.permissions?.canViewGradebook
        ? `/courses/${courseId}/gradebook/activities/${item.activityId}?origin=content&report=overview`
        : `/courses/${courseId}/activities/${item.activityId}`;
    }
    if (item.materialId && courseMaterialById.has(item.materialId)) {
      return materialHref(courseMaterialById.get(item.materialId) as CourseMaterial) ?? null;
    }
    if (contentGroup && item.materialId && groupMaterialById.has(item.materialId)) {
      const material = groupMaterialById.get(item.materialId);
      if (!material) return null;
      return legacyMaterialHasStoredFile(material)
        ? withMaterialDownloadVersion(api.groupMaterialDownloadUrl(courseId, contentGroup.id, material.id), material)
        : material.url ?? null;
    }
    if (item.contentResourceId && contentResourceById.has(item.contentResourceId)) {
      const resource = contentResourceById.get(item.contentResourceId) as CourseContentResource;
      const definition = contentTypeByKey.get(resource.contentTypeKey);
      if (!definition) {
        return null;
      }
      if (definition.editorRendererKey) return contentResourceEditorHref(resource);
      const presentation = resolveContentResourcePresentation(definition, resource);
      if (presentation) return presentation.href;
      if (definition.embeddingSource === "file_upload" && typeof resource.metadata?.storedName === "string") {
        const downloadUrl = contentGroup
          ? api.groupContentResourceDownloadUrl(courseId, contentGroup.id, resource.id)
          : api.courseContentResourceDownloadUrl(courseId, resource.id);
        return withContentResourceDownloadVersion(downloadUrl, resource);
      }
      return typeof resource.metadata?.url === "string" ? resource.metadata.url : null;
    }
    return null;
  }

  function contentItemMaterialIconName(item: CourseContentItem) {
    if (item.contentResourceId) {
      const resource = contentResourceById.get(item.contentResourceId);
      return (resource ? contentTypeByKey.get(resource.contentTypeKey)?.icon : null) ?? "file";
    }
    return "file" as const;
  }

  function contentItemMaterialMimeType(item: CourseContentItem) {
    const mimeType = item.contentResourceId ? contentResourceById.get(item.contentResourceId)?.metadata?.mimeType : null;
    return typeof mimeType === "string" ? mimeType : null;
  }

  return (
    <AppShell>
      <main className="page stack">
        {course ? (
          <>
            {error ? <p className="error">{error}</p> : null}
            <header className="course-workspace-header">
              <h1>
                {course.subject ? <><span className="course-workspace-subject">{course.subject.title}</span>{" - "}</> : null}
                <span>{course.title}</span>
              </h1>
              <span className="metadata-badge">{t(`status.${course.status}`)}</span>
            </header>
            <WorkspaceTabs
              ariaLabel={t("courseDetail.workspaceTabs")}
              initialTab={activeCourseTab}
              toolbar={activeCourseTab === "content" ? (
                <div className="course-view-selector" role="group" aria-label={t("courseDetail.contentViewSelectorLabel")}>
                  <Link
                    aria-current={contentViewSelectorMode === "course" ? "page" : undefined}
                    className={`course-view-option course-view-course-option ${contentViewSelectorMode === "course" ? "is-active" : ""}`}
                    href={`/courses/${courseId}?tab=content`}
                    title={t("courseDetail.courseView")}
                    onClick={() => setContentViewSelectorMode("course")}
                  >
                    <AppIcon name="course" />
                    <span className="course-view-option-label">{t("courseDetail.courseView")}</span>
                  </Link>
                  <div className={`course-view-option course-view-group-option ${contentViewSelectorMode === "group" ? "is-active" : ""}`}>
                    <button
                      aria-expanded={contentViewSelectorMode === "group"}
                      aria-label={t("courseDetail.groupView")}
                      className="course-view-option-trigger"
                      disabled={!sortedCourseGroups.length}
                      title={t("courseDetail.groupView")}
                      type="button"
                      onClick={openGroupContentView}
                    >
                      <AppIcon name="participants" />
                    </button>
                    <span className="course-view-option-control" aria-hidden={contentViewSelectorMode !== "group"}>
                      <select
                        aria-label={t("courseDetail.groupViewSelect")}
                        disabled={contentViewSelectorMode !== "group"}
                        tabIndex={contentViewSelectorMode === "group" ? 0 : -1}
                        title={contentGroup?.title ?? sortedCourseGroups.find((group) => group.id === lastSelectedContentGroupId)?.title}
                        value={contentGroup?.id ?? requestedContentGroupId ?? lastSelectedContentGroupId ?? sortedCourseGroups[0]?.id ?? ""}
                        onChange={(event) => {
                          const groupId = event.target.value;
                          setLastSelectedContentGroupId(groupId);
                          router.push(`/courses/${courseId}?tab=content&view=group&groupId=${encodeURIComponent(groupId)}`);
                        }}
                      >
                        {sortedCourseGroups.map((group) => <option key={group.id} title={group.title} value={group.id}>{truncateGroupTitle(group.title)}</option>)}
                      </select>
                    </span>
                  </div>
                  {contentGroup ? (
                    <Link
                      className="button secondary"
                      href={`/courses/${courseId}/groups/${contentGroup.id}/student-view`}
                      rel="noopener"
                      target="_blank"
                    >
                      <AppIcon name="visible" />
                      {t("courseDetail.studentView")}
                    </Link>
                  ) : null}
                </div>
              ) : null}
              tabs={[
                {
                  href: `/courses/${courseId}?tab=content`,
                  id: "content",
                  label: t("courseDetail.contentTab"),
                  render: () => (
                    <section className="section stack">
                      <div className="section-heading">
                        <h2>{t("courseDetail.contentTab")}{contentGroup ? `: ${contentGroup.title}` : ""}</h2>
                        <div className="section-actions content-header-actions">
                          <button
                            aria-expanded={contentHeaderMenuOpen}
                            aria-haspopup="menu"
                            aria-label={t("courseDetail.contentTreeActions")}
                            className="secondary icon-button section-action-icon-button"
                            title={t("courseDetail.contentTreeActionsTitle")}
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              setContentHeaderMenuAnchor(event.currentTarget);
                              setContentHeaderMenuOpen((current) => !current);
                            }}
                          >
                            <MaterialActionIcon name="more" />
                          </button>
                          <ContextMenu
                            anchor={contentHeaderMenuAnchor}
                            className="content-header-menu content-context-menu"
                            open={contentHeaderMenuOpen}
                            onClose={() => {
                              setContentHeaderMenuOpen(false);
                              setContentHeaderMenuAnchor(null);
                            }}
                          >
                            {!contentGroup ? <>
                              <button
                                className="content-context-menu-item"
                                disabled={isAddingActivity}
                                role="menuitem"
                                type="button"
                                onClick={() => {
                                  setContentHeaderMenuOpen(false);
                                  void createInlineFolder(null);
                                }}
                              >
                                <MaterialActionIcon name="folderAdd" />
                                <span>{t("courseDetail.newRootFolderAction")}</span>
                              </button>
                              <button
                                className="content-context-menu-item"
                                role="menuitem"
                                type="button"
                                onClick={() => openActivityPicker(null)}
                              >
                                <MaterialActionIcon name="activityAdd" />
                                <span>{t("courseDetail.newRootActivityAction")}</span>
                              </button>
                            </> : null}
                              <button
                                className="content-context-menu-item"
                                disabled={!contentFolderOptions.length}
                                role="menuitem"
                                type="button"
                                onClick={expandAllContentFolders}
                              >
                                <MaterialActionIcon name="down" />
                                <span>{t("courseDetail.expandAllFolders")}</span>
                              </button>
                              <button
                                className="content-context-menu-item"
                                disabled={!contentFolderOptions.length}
                                role="menuitem"
                                type="button"
                                onClick={collapseAllContentFolders}
                              >
                                <MaterialActionIcon name="up" />
                                <span>{t("courseDetail.collapseAllFolders")}</span>
                              </button>
                          </ContextMenu>
                        </div>
                      </div>

                      {contentLoading ? (
                        <p className="muted">{t("common.loading")}</p>
                      ) : visibleContentItems.length ? (
                        <div className="table-list">
                          {!contentGroup ? (
                            <div
                              className={`root-drop-zone ${draggingContentItemId ? "is-active" : ""} ${
                                contentDropTarget?.type === "root" ? "is-drop-target" : ""
                              }`}
                              data-content-root-drop="true"
                            >
                              {t("courseDetail.moveToTopLevel")}
                            </div>
                          ) : null}
                          {visibleContentItems.map(({ item, depth }) => {
                            const title = contentItemTitle(item);
                            const isCollapsed = collapsedContentFolderIds.has(item.id);
                            const href = contentItemHref(item);
                            const material = item.materialId ? courseMaterialById.get(item.materialId) ?? groupMaterialById.get(item.materialId) : null;
                            const materialIsDownloadable = material ? legacyMaterialHasStoredFile(material) : false;
                            const contentResource = item.contentResourceId ? contentResourceById.get(item.contentResourceId) : null;
                            const contentResourceDefinition = contentResource ? contentTypeByKey.get(contentResource.contentTypeKey) ?? null : null;
                            const contentResourceIsUnavailable = Boolean(contentResource && !contentResourceDefinition);
                            const contentResourceIsFile = contentResourceDefinition?.embeddingSource === "file_upload";
                            const contentPresentation = resolveContentResourcePresentation(contentResourceDefinition, contentResource);
                            const contentResourceTarget = contentResourceDefinition?.editorRendererKey ? "_self" : contentPresentation?.target ?? (contentResourceIsFile ? undefined : "_blank");
                            const assignment = item.courseGroupActivityId ? groupAssignmentById.get(item.courseGroupActivityId) : null;
                            const activity = assignment?.activity ?? (item.activityId ? courseActivityById.get(item.activityId) : null);
                            const previewGroupIds = new Set((activity ? courseActivityById.get(activity.id)?.groupAssignments ?? [] : []).map((entry) => entry.groupId));
                            const previewGroup = contentGroup
                              ? previewGroupIds.has(contentGroup.id) ? contentGroup : null
                              : sortedCourseGroups.find((group) => group.id === lastSelectedContentGroupId && previewGroupIds.has(group.id))
                                ?? sortedCourseGroups.find((group) => previewGroupIds.has(group.id));
                            const allGroupsRule = activity ? getAllGroupsAssignmentRule(activity) : null;
                            const activityLabel = activity ? activityCopy(activity.activityType.key).name : null;
                            const isHidden = item.effectiveVisibility ? item.effectiveVisibility !== "visible" : !item.isVisible;

                            return (
                              <div
                                className={`table-row table-row-content-tree ${draggingContentItemId === item.id ? "is-dragging" : ""} ${
                                  contentDropTarget?.type === "content" && contentDropTarget.id === item.id ? "is-drop-target" : ""
                                } ${item.kind === "folder" ? "is-folder-row" : ""} ${isHidden ? "is-hidden-content" : ""} ${
                                  contentDropTarget?.type === "content" && contentDropTarget.id === item.id
                                    ? `is-drop-${contentDropTarget.placement}`
                                    : ""
                                }`}
                                data-content-item-id={item.id}
                                key={item.id}
                                style={{ "--content-tree-indent": `${14 + depth * 20}px`, paddingLeft: 14 + depth * 20 } as CSSProperties}
                                onContextMenu={(event) => openContentContextMenu(item, event)}
                              >
                                <div className="table-main table-main-stack">
                                  {contentGroup ? (
                                    <span className="content-tree-student-spacer" aria-hidden="true" />
                                  ) : (
                                    <span
                                      aria-label={t("courseDetail.dragContentItem", { title })}
                                      className="drag-handle"
                                      role="button"
                                      tabIndex={0}
                                      title={t("courseDetail.dragToMove")}
                                      onPointerDown={(event) => handleContentPointerDown(item, event)}
                                    >
                                      <MaterialActionIcon name="drag" />
                                    </span>
                                  )}
                                  {item.kind === "folder" ? (
                                    <button
                                      aria-label={
                                        isCollapsed
                                          ? t("courseDetail.expandFolder", { title })
                                          : t("courseDetail.collapseFolder", { title })
                                      }
                                      className="content-item-icon-button"
                                      title={isCollapsed ? t("courseDetail.expandFolderTitle") : t("courseDetail.collapseFolderTitle")}
                                      type="button"
                                      onClick={() => toggleContentFolder(item.id)}
                                    >
                                      <FolderContentIcon collapsed={isCollapsed} />
                                    </button>
                                  ) : (
                                    <span className="content-item-icon">
                                      {item.kind === "activity" ? (
                                        <ActivityTypeIcon iconName={activityDefinitions.find((definition) => definition.key === activity?.activityType.key)?.icon ?? "placeholder"} />
                                      ) : (
                                        <MaterialTypeIcon iconName={contentItemMaterialIconName(item)} mimeType={contentItemMaterialMimeType(item)} />
                                      )}
                                    </span>
                                  )}
                                  {item.kind === "folder" && editingFolderId === item.id ? (
                                    <input
                                      ref={folderTitleInputRef}
                                      className="content-title-input"
                                      data-folder-id={item.id}
                                      value={editingFolderTitle}
                                      aria-label={t("courseDetail.renameFolder", { title })}
                                      onBlur={() => handleFolderTitleBlur(item)}
                                      onChange={(event) => setEditingFolderTitle(event.target.value)}
                                      onKeyDown={(event) => handleFolderTitleKeyDown(event, item)}
                                    />
                                  ) : (
                                    <strong>
                                      {href && material ? (
                                        <a
                                          href={href}
                                          rel={materialIsDownloadable ? undefined : "noreferrer"}
                                          target={materialIsDownloadable ? undefined : "_blank"}
                                        >
                                          {title}
                                        </a>
                                      ) : href && contentResource ? (
                                        <a href={href} rel={contentResourceTarget === "_blank" ? "noopener noreferrer" : undefined} target={contentResourceTarget}>
                                          {title}
                                        </a>
                                      ) : href ? (
                                        <Link href={href}>{title}</Link>
                                      ) : (
                                        title
                                      )}
                                    </strong>
                                  )}
                                  {contentPresentation?.description ? <p className="content-resource-description">{contentPresentation.description}</p> : null}
                                  {activity || contentResourceIsUnavailable ? (
                                    <span className="metadata-badges">
                                      {activityLabel ? <span className="metadata-badge is-activity-type">{activityLabel}</span> : null}
                                      {activity?.activityVersion ? (
                                        <span className="metadata-badge">{`Bank version ${activity.activityVersion.versionNumber}`}</span>
                                      ) : null}
                                      {contentResourceIsUnavailable ? (
                                        <span className="metadata-badge is-warning">{t("courseDetail.contentPluginUnavailable")}</span>
                                      ) : null}
                                      {allGroupsRule && (allGroupsRule.enabled || allGroupsRule.assignedGroupIds !== null) ? (
                                        <span className="metadata-badge is-course-wide">
                                          {(allGroupsRule.assignedGroupIds === null
                                            ? allGroupsRule.enabled
                                            : allGroupsRule.assignedGroupIds.length === sortedCourseGroups.length)
                                            ? t("courseDetail.assignedToAllGroups")
                                            : t("courseDetail.assignedToGroupsCount", { count: allGroupsRule.assignedGroupIds?.length ?? 0 })} ·{" "}
                                          {formatAvailabilityWindow(allGroupsRule.availableFrom, allGroupsRule.availableUntil, t, timeZone)}
                                        </span>
                                      ) : null}
                                    </span>
                                  ) : null}
                                </div>
                                <div className="table-actions content-row-actions">
                                  {item.kind === "activity" && href ? (
                                    <Link
                                      aria-label={t("courseDetail.openActivity")}
                                      className="button secondary icon-button"
                                      href={href}
                                      title={t("courseDetail.openActivity")}
                                    >
                                      <MaterialActionIcon name="open" />
                                    </Link>
                                  ) : null}
                                  <button
                                    aria-label={t("courseDetail.contentActions", { title })}
                                    className="secondary icon-button"
                                    aria-expanded={contentContextMenu?.itemId === item.id}
                                    aria-haspopup="menu"
                                    title={t("courseDetail.contentActionsTitle")}
                                    type="button"
                                    onClick={(event) => openContentContextMenuFromButton(item, event)}
                                  >
                                    <MaterialActionIcon name="more" />
                                  </button>
                                </div>
                                <ContextMenu
                                    anchor={contentContextMenu?.itemId === item.id ? contentContextMenuAnchor : null}
                                    className="content-context-menu"
                                    open={contentContextMenu?.itemId === item.id}
                                    point={contentContextMenu?.itemId === item.id ? contentContextMenu.point : null}
                                    onClose={() => {
                                      setContentContextMenu(null);
                                      setContentContextMenuAnchor(null);
                                    }}
                                  >
                                    {href ? (
                                      material ? (
                                        <a
                                          className="content-context-menu-item"
                                          href={href}
                                          rel={materialIsDownloadable ? undefined : "noreferrer"}
                                          role="menuitem"
                                          target={materialIsDownloadable ? undefined : "_blank"}
                                          onClick={() => setContentContextMenu(null)}
                                        >
                                          <MaterialActionIcon name={materialIsDownloadable ? "download" : "open"} />
                                          <span>{t(materialIsDownloadable ? "common.download" : "common.open")}</span>
                                        </a>
                                      ) : contentResource ? (
                                        <a
                                          className="content-context-menu-item"
                                          href={href}
                                          rel={contentResourceTarget === "_blank" ? "noopener noreferrer" : undefined}
                                          role="menuitem"
                                          target={contentResourceTarget}
                                          onClick={() => setContentContextMenu(null)}
                                        >
                                          <MaterialActionIcon name={contentResourceIsFile ? "download" : "open"} />
                                          <span>{t(contentResourceIsFile ? "common.download" : "common.open")}</span>
                                        </a>
                                      ) : (
                                        <Link className="content-context-menu-item" href={href} role="menuitem" onClick={() => setContentContextMenu(null)}>
                                          <MaterialActionIcon name="open" />
                                          <span>{t("common.open")}</span>
                                        </Link>
                                      )
                                    ) : null}
                                    {canManage && item.kind === "activity" && activity ? (
                                      <Link
                                        className="content-context-menu-item"
                                        href={`/courses/${courseId}/activities/${activity.id}`}
                                        role="menuitem"
                                        onClick={() => setContentContextMenu(null)}
                                      >
                                        <MaterialActionIcon name="edit" />
                                        <span>{t("courseDetail.editActivityTitle")}</span>
                                      </Link>
                                    ) : null}
                                    {item.kind === "activity" && activity ? (
                                      previewGroup ? (
                                        <Link
                                          className="content-context-menu-item"
                                          href={`/courses/${courseId}/groups/${previewGroup.id}/student-view/activities/${activity.id}`}
                                          role="menuitem"
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          prefetch={false}
                                          title={t("courseDetail.previewActivityInSection", { section: previewGroup.title })}
                                          onClick={() => setContentContextMenu(null)}
                                        >
                                          <AppIcon name="visible" />
                                          <span>{t("courseDetail.previewActivity")}</span>
                                        </Link>
                                      ) : (
                                        <button className="content-context-menu-item" role="menuitem" type="button" disabled title={t("courseDetail.previewActivityNeedsAssignment")}>
                                          <AppIcon name="visible" />
                                          <span>{t("courseDetail.previewActivity")}</span>
                                        </button>
                                      )
                                    ) : null}
                                    {item.kind === "activity" && activity ? (
                                      <button
                                        className="content-context-menu-item"
                                        role="menuitem"
                                        type="button"
                                        onClick={() => {
                                          setContentContextMenu(null);
                                          setGradebookExportTarget({
                                            courseId,
                                            courseTitle: course?.title ?? t("courseDetail.courseView"),
                                            activityId: activity.id,
                                            activityTitle: activity.title,
                                            groupId: contentGroup?.id,
                                            groupName: contentGroup?.title ?? t("courseDetail.allGroups")
                                          });
                                        }}
                                      >
                                        <MaterialActionIcon name="download" />
                                        <span>{t("courseDetail.exportGrades")}</span>
                                      </button>
                                    ) : null}
                                    {item.kind === "activity" && activity && canManageSebPasswords(course, activity.id, contentGroup?.id) ? (
                                      <button className="content-context-menu-item" role="menuitem" type="button" onClick={() => {
                                        setContentContextMenu(null);
                                        void sebPasswords.download(activity.id, contentGroup?.id);
                                      }}>
                                        <AppIcon name="download" /> <span>{t("sebExit.download")}</span>
                                      </button>
                                    ) : null}
                                    {item.kind === "folder" && !contentGroup ? (
                                      <>
                                        <button
                                          className="content-context-menu-item"
                                          disabled={isAddingActivity}
                                          role="menuitem"
                                          type="button"
                                          onClick={() => openActivityPicker(item.id)}
                                        >
                                          <MaterialActionIcon name="activityAdd" />
                                          <span>{t("courseDetail.newActivityInFolder")}</span>
                                        </button>
                                        <button
                                          className="content-context-menu-item"
                                          disabled={isAddingActivity}
                                          role="menuitem"
                                          type="button"
                                          onClick={() => {
                                            setContentContextMenu(null);
                                            void createInlineFolder(item.id);
                                          }}
                                        >
                                          <MaterialActionIcon name="folderAdd" />
                                          <span>{t("courseDetail.newFolderInFolder")}</span>
                                        </button>
                                      </>
                                    ) : null}
                                    {item.kind === "activity" && activity && !contentGroup ? (
                                      <><button
                                        className="content-context-menu-item"
                                        role="menuitem"
                                        type="button"
                                        onClick={() => {
                                          setContentContextMenu(null);
                                          setDuplicatingCourseActivity({ kind: "activity", activityId: activity.id, contentItemId: item.id, isTest: activity.activityType.key === "test" });
                                          setDuplicateCourseActivityTitle(defaultDuplicateActivityTitle(activity.title));
                                        }}
                                      >
                                        <MaterialActionIcon name="duplicate" />
                                        <span>{t("courseDetail.duplicateActivity")}</span>
                                      </button>
                                      {!activity.bankActivityId && activity.activityType.key !== "test" && activityBanks.some(bank => bank.canCreate) ? (
                                        <button className="content-context-menu-item" role="menuitem" type="button" onClick={() => {
                                          setContentContextMenu(null);
                                          setPublishTarget({ activityId: activity.id, title: activity.title, bankId: activityBanks.find(bank => bank.canCreate)!.id });
                                        }}><AppIcon name="publish" /> {t("bankAccess.publish")}</button>
                                      ) : null}
                                      {activity.bankActivityId && activity.activityVersionId && activity.activityType.key !== "test" &&
                                        activityBanks.some(bank => bank.activities?.some(source => source.id === activity.bankActivityId)) ? (
                                        <button className="content-context-menu-item" disabled={bankSyncLoading} role="menuitem" type="button" onClick={() => void openBankSync(activity.id, activity.title)}>
                                          <MaterialActionIcon name="sync" />
                                          <span>{t("courseDetail.bankSyncAction")}</span>
                                        </button>
                                      ) : null}</>
                                    ) : null}
                                    {item.kind === "content" && (contentResource || material) && !contentGroup ? (
                                      <button
                                        className="content-context-menu-item"
                                        role="menuitem"
                                        type="button"
                                        onClick={() => {
                                          setContentContextMenu(null);
                                          setDuplicatingCourseActivity({ kind: "content", contentItemId: item.id });
                                          setDuplicateCourseActivityTitle(defaultDuplicateActivityTitle(title));
                                        }}
                                      >
                                        <MaterialActionIcon name="duplicate" />
                                        <span>{t("courseDetail.duplicateActivity")}</span>
                                      </button>
                                    ) : null}
                                    {contentResource && contentResourceDefinition?.editorRendererKey ? (
                                      <Link className="content-context-menu-item" href={contentResourceEditorHref(contentResource)} role="menuitem" onClick={() => setContentContextMenu(null)}>
                                        <MaterialActionIcon name="edit" /><span>{t("common.edit")}</span>
                                      </Link>
                                    ) : null}
                                    {!contentGroup ? <button
                                      className="content-context-menu-item"
                                      role="menuitem"
                                      type="button"
                                      onClick={() => {
                                        setContentContextMenu(null);
                                        if (item.kind === "folder") {
                                          startEditingFolder(item, false);
                                        } else {
                                          openContentSettings(item);
                                        }
                                      }}
                                    >
                                      <MaterialActionIcon name="edit" />
                                      <span>{t(item.kind === "folder" ? "courseDetail.renameFolderAction" : "courseDetail.contentSettingsAction")}</span>
                                    </button> : null}
                                    <button
                                      className="content-context-menu-item"
                                      role="menuitem"
                                      type="button"
                                      onClick={() => {
                                        setContentContextMenu(null);
                                        void toggleContentVisibility(item);
                                      }}
                                    >
                                      <MaterialActionIcon name={item.isVisible ? "hidden" : "visible"} />
                                      <span>{item.isVisible ? t(contentGroup ? "courseDetail.hideInGroup" : "courseDetail.contentHidden") : t(contentGroup ? "courseDetail.showInGroup" : "courseDetail.contentVisible")}</span>
                                    </button>
                                    {!contentGroup ? (
                                      <button
                                        className="content-context-menu-item is-danger"
                                        role="menuitem"
                                        type="button"
                                        onClick={() => {
                                          setContentContextMenu(null);
                                          void removeContentItem(item);
                                        }}
                                      >
                                        <MaterialActionIcon name="remove" />
                                        <span>{t("common.remove")}</span>
                                      </button>
                                    ) : null}
                                </ContextMenu>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="muted">{t("courseDetail.noContentItems")}</p>
                      )}
                      {materialActionError ? <p className="error">{materialActionError}</p> : null}
                    </section>
                  )
                },
                {
                  href: `/courses/${courseId}?tab=participants`,
                  id: "participants",
                  label: t("courseDetail.participantsTab"),
                  render: () => (
                    <div className="stack">
                      <CourseStaffPanel
                        courseId={courseId}
                        currentUserId={user?.id}
                        memberships={course.memberships ?? []}
                        onChanged={refresh}
                      />
                      <CourseParticipantsPanel
                        courseId={courseId}
                        currentUserId={user?.id}
                        groups={sortedCourseGroups}
                        onChanged={refresh}
                      />
                    </div>
                  )
                },
                {
                  href: `/courses/${courseId}?tab=groupings`,
                  id: "groupings",
                  label: t("studentGroupings.title"),
                  render: () => <CourseStudentGroupingsPanel courseId={courseId} teachingLanguage={course.subject?.teachingLanguage ?? "en"} groups={sortedCourseGroups} initialGroupId={searchParams.get("groupId")} />
                },
                ...(course.permissions?.canViewGradebook ? [{
                  href: `/courses/${courseId}?tab=gradebook`,
                  id: "gradebook",
                  label: t("courseDetail.gradebookTab"),
                  render: () => (
                    <section className="section stack course-gradebook-overview" aria-label={t("courseDetail.gradebookTitle")}>
                      <div className="gradebook-filters">
                        <div className="field">
                          <label htmlFor="gradebook-search-filter">{t("courseDetail.activitySearch")}</label>
                          <input id="gradebook-search-filter" type="search" maxLength={200} value={gradebookSearch}
                            placeholder={t("courseDetail.activitySearchPlaceholder")} onChange={(event) => setGradebookSearch(event.target.value)} />
                        </div>
                        <div className="field">
                          <label htmlFor="gradebook-concept-filter">{t("courseDetail.targetedConceptFilter")}</label>
                          <select id="gradebook-concept-filter" value={gradebookConceptId} onChange={(event) => setGradebookConcept(gradebookConcepts.find((concept) => concept.id === event.target.value) ?? null)}>
                            <option value="">{t("courseDetail.allTargetedConcepts")}</option>
                            {gradebookConcepts.map((concept) => <option key={concept.id} value={concept.id}>{concept.title}</option>)}
                          </select>
                        </div>
                        <div className="field">
                          <label htmlFor="gradebook-group-filter">{t("courseDetail.groupFilter")}</label>
                          <select id="gradebook-group-filter" value={gradebookGroupId} onChange={(event) => setGradebookGroupId(event.target.value)}>
                            <option value="">{t("courseDetail.allGroups")}</option>
                            {sortedGradebookGroups.map((group) => (
                              <option key={group.id} value={group.id}>
                                {group.title}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="field">
                          <label htmlFor="gradebook-activity-filter">{t("courseDetail.activityFilter")}</label>
                          <select
                            id="gradebook-activity-filter"
                            value={gradebookActivityId}
                            onChange={(event) => setGradebookActivityId(event.target.value)}
                          >
                            <option value="">{t("courseDetail.allActivities")}</option>
                            {(gradebook?.activities ?? []).map((activity) => (
                              <option key={activity.id} value={activity.id}>
                                {activity.title}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="field">
                          <label htmlFor="gradebook-status-filter">{t("courseDetail.statusFilter")}</label>
                          <select
                            id="gradebook-status-filter"
                            value={gradebookStatus}
                            onChange={(event) => setGradebookStatus(event.target.value as GradebookStatus)}
                          >
                            <option value="all">{t("courseDetail.gradebookStatusAll")}</option>
                            <option value="missing">{t("courseDetail.gradebookStatusMissing")}</option>
                            <option value="late">{t("courseDetail.gradebookStatusLate")}</option>
                            <option value="needs_grading">{t("courseDetail.gradebookStatusNeedsGrading")}</option>
                            <option value="graded">{t("courseDetail.gradebookStatusGraded")}</option>
                          </select>
                        </div>
                        <a className="button secondary gradebook-csv-export" href={api.courseGradebookCsvUrl(courseId, {
                          groupId: gradebookGroupId || undefined,
                          activityId: gradebookActivityId || undefined,
                          status: gradebookStatus,
                          assessmentMode: "summative",
                          query: gradebookQuery || undefined,
                          conceptId: gradebookConceptId || undefined
                        })}><AppIcon name="download" />{t("courseDetail.exportCsv")}</a>
                      </div>

                      {gradebookLoading ? <p className="muted">{t("common.loading")}</p> : <>
                      <div className="gradebook-compact-stats">
                        <div className="gradebook-compact-stat">
                          <span className="table-meta-note muted">{t("courseDetail.activitiesHeader")}</span>
                          <strong>{gradebookOverview.activityCount}</strong>
                        </div>
                        <div className="gradebook-compact-stat">
                          <span className="table-meta-note muted">{t("courseDetail.submissionsHeader")}</span>
                          <strong>{gradebookOverview.submissionCount}</strong>
                        </div>
                        <div className="gradebook-compact-stat">
                          <span className="table-meta-note muted">{t("courseDetail.gradedHeader")}</span>
                          <strong>{gradebookOverview.gradedCount}</strong>
                        </div>
                        <div className="gradebook-compact-stat">
                          <span className="table-meta-note muted">{t("courseDetail.meanGradeHeader")}</span>
                          <strong>{formatMeanGrade(gradebookOverview.meanScore, gradebookOverview.meanMaxScore)}</strong>
                        </div>
                      </div>

                      {gradebookActivities.length ? (
                        <div className="table-list gradebook-table">
                          <div className="table-row table-row-gradebook-activity table-head" aria-hidden="true">
                            <span>{t("courseDetail.activityHeader")}</span>
                            <div className="gradebook-row-metrics">
                              <span>{t("courseDetail.gradingProgressLabel")}</span>
                              <span>{t("courseDetail.meanGradeHeader")}</span>
                              <span>{t("courseDetail.releaseHeader")}</span>
                            </div>
                            <span />
                          </div>
                          {gradebookActivities.map((activity) => (
                            <div className="table-group" key={activity.activityId}>
                              <GradebookSummaryRow
                                title={activity.activityTitle}
                                subtitle={activity.activityTypeName}
                                href={`/courses/${courseId}/gradebook/activities/${activity.activityId}`}
                                submissions={activity.submissionCount}
                                graded={activity.gradedCount}
                                meanGrade={formatMeanGrade(activity.meanScore, activity.meanMaxScore)}
                                releaseState={activity.assessmentMode !== "summative" ? null : activity.allGradesReleased ? "released" : activity.groups.some((group) => group.gradesReleased) ? "partial" : "hidden"}
                                incompleteGrades={activity.incompleteGradeCount}
                                releasePending={savingReleaseItemId === activity.gradebookItemIds.join(":")}
                                onRelease={() => void setGradebookItemsRelease(activity.gradebookItemIds, !activity.allGradesReleased, activity.activityTitle)}
                                onExport={() => setGradebookExportTarget({
                                  courseId, courseTitle: course.title, activityId: activity.activityId, activityTitle: activity.activityTitle,
                                  groupId: gradebookGroupId || undefined,
                                  groupName: sortedGradebookGroups.find((group) => group.id === gradebookGroupId)?.title ?? t("courseDetail.allGroups")
                                })}
                                expanded={expandedGradebookActivityIds.has(activity.activityId)}
                                onToggle={() => toggleGradebookActivity(activity.activityId)}
                              />
                              {expandedGradebookActivityIds.has(activity.activityId) ? (
                                <div className="gradebook-subtable">
                                  {activity.groups.map((group) => (
                                    <GradebookSummaryRow
                                      key={`${activity.activityId}-${group.groupId}`}
                                      title={group.groupTitle}
                                      subtitle={t("courseDetail.studentCount", { count: group.studentCount })}
                                      href={`/courses/${courseId}/gradebook/activities/${activity.activityId}?groupId=${group.groupId}`}
                                      submissions={group.submissionCount}
                                      graded={group.gradedCount}
                                      meanGrade={formatMeanGrade(group.meanScore, group.meanMaxScore)}
                                      releaseState={group.assessmentMode !== "summative" ? null : group.gradesReleased ? "released" : "hidden"}
                                      incompleteGrades={group.incompleteGradeCount}
                                      releasePending={savingReleaseItemId === group.gradebookItemId}
                                      onRelease={() => void setGradebookRelease(group.gradebookItemId, !group.gradesReleased, `${activity.activityTitle} - ${group.groupTitle}`)}
                                      onExport={() => setGradebookExportTarget({
                                        courseId, courseTitle: course.title, activityId: activity.activityId, activityTitle: activity.activityTitle,
                                        groupId: group.groupId, groupName: group.groupTitle
                                      })}
                                    />
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="muted">{t("courseDetail.noGradebookRows")}</p>
                      )}
                      </>}
                    </section>
                  )
                },
                {
                  href: `/courses/${courseId}?tab=challenges`,
                  id: "challenges",
                  label: t("courseDetail.challengesTab"),
                  render: () => <CourseGradeChallengesPanel courseId={courseId} />
                }] : []),
                {
                  href: `/courses/${courseId}?tab=settings&section=${activeCourseSettingsSection}`,
                  id: "settings",
                  label: t("courseDetail.settingsTab"),
                  render: () => (
                    <CourseSettingsPanel
                      activeSection={activeCourseSettingsSection}
                      aiAgentConnections={aiAgentConnections}
                      course={course}
                      subjects={subjects}
                      onCourseUpdated={(updatedCourse) => {
                        setCourse({ ...updatedCourse, permissions: course.permissions });
                        if (updatedCourse.subjectId) {
                          api.activityBanks(updatedCourse.subjectId)
                            .then((result) => setActivityBanks(result.activityBanks))
                            .catch(() => setActivityBanks([]));
                        }
                      }}
                    />
                  )
                }
              ]}
            />
            {dragPreview ? (
              <div className="drag-preview" style={{ left: dragPreview.x + 14, top: dragPreview.y + 14 }}>
                {dragPreview.title}
              </div>
            ) : null}
            {gradebookExportTarget ? (
              <GradebookExportDialog target={gradebookExportTarget} onClose={() => setGradebookExportTarget(null)} />
            ) : null}
            {duplicatingCourseActivity ? (
              <div className="dialog-backdrop" role="presentation">
                <section aria-labelledby="duplicate-course-activity-title" aria-modal="true" className="dialog-panel" role="dialog">
                  <DialogHeader className="section-heading" closeLabel={t("common.close")} onClose={() => setDuplicatingCourseActivity(null)}>
                    <div><p className="eyebrow">{t("courseDetail.duplicateActivityEyebrow")}</p><h2 id="duplicate-course-activity-title">{t(duplicatingCourseActivity.kind === "content" ? "courseDetail.duplicateContentTitle" : "courseDetail.duplicateActivityTitle")}</h2></div>
                  </DialogHeader>
                  <form className="form" onSubmit={duplicateContentActivity}>
                    <div className="field"><HelpLabel help={<>{t("courseDetail.duplicateActivityLocationHelp")}</>}><label htmlFor="duplicate-course-activity-name">{t("courseDetail.duplicateContentTitleLabel")}</label></HelpLabel><input id="duplicate-course-activity-name" autoFocus minLength={2} maxLength={180} required value={duplicateCourseActivityTitle} onChange={(event) => setDuplicateCourseActivityTitle(event.target.value)} /></div>

                    <div className="dialog-actions"><button className="secondary" type="button" onClick={() => setDuplicatingCourseActivity(null)}><AppIcon name="close" /> {t("common.cancel")}</button><button disabled={isDuplicatingCourseActivity || duplicateCourseActivityTitle.trim().length < 2} type="submit"><AppIcon name="duplicate" /> {isDuplicatingCourseActivity ? t("common.saving") : t("courseDetail.duplicateActivity")}</button></div>
                  </form>
                </section>
              </div>
            ) : null}
            {publishTarget ? <div className="dialog-backdrop" role="presentation">
              <section className="dialog-panel stack" aria-modal="true" role="dialog" aria-labelledby="bank-publish-title">
                <DialogHeader closeLabel={t("common.close")} closeDisabled={bankSyncLoading} onClose={() => setPublishTarget(null)}>
                  <div><p className="eyebrow">{publishTarget.title}</p><h2 id="bank-publish-title">{t("bankAccess.publish")}</h2></div>
                </DialogHeader>
                <label className="field">{t("bankAccess.choose")}
                  <select disabled={bankSyncLoading} value={publishTarget.bankId} onChange={e => setPublishTarget({ ...publishTarget, bankId: e.target.value })}>
                    {activityBanks.filter(bank => bank.canCreate).map(bank => <option key={bank.id} value={bank.id}>{bank.title}</option>)}
                  </select>
                </label>
                <div className="dialog-actions">
                  <button type="button" className="secondary" disabled={bankSyncLoading} onClick={() => setPublishTarget(null)}>{t("common.cancel")}</button>
                  <button type="button" disabled={bankSyncLoading} onClick={() => void publishNewBankActivity()}><AppIcon name="publish" />{t("bankAccess.publish")}</button>
                </div>
              </section>
            </div> : null}
            {bankSyncDialog && !bankSyncConfirmation ? (
              <div className="dialog-backdrop" role="presentation">
                <section aria-labelledby="bank-sync-title" aria-modal="true" className="dialog-panel" role="dialog">
                  <DialogHeader className="section-heading" closeLabel={t("common.close")} onClose={() => setBankSyncDialog(null)} closeDisabled={bankSyncLoading}>
                    <div><p className="eyebrow">{t("courseDetail.bankSyncEyebrow")}</p><h2 id="bank-sync-title">{bankSyncDialog.title}</h2></div>
                  </DialogHeader>
                  <div className="form">
                    <p><strong>{t(`courseDetail.bankSyncStatus.${bankSyncDialog.sync.status}`)}</strong></p>
                    <p className="muted">{t("courseDetail.bankSyncVersions", { original: bankSyncDialog.sync.originalVersion.versionNumber, latest: bankSyncDialog.sync.latestVersion.versionNumber })}</p>
                    {!bankSyncDialog.sync.retrievalAllowed ? <p className="error">{t("courseDetail.bankSyncAttemptsLocked", { count: bankSyncDialog.sync.attemptCount })}</p> : null}
                    {bankSyncError ? <p className="error">{bankSyncError}</p> : null}
                    <div className="dialog-actions">
                      <button className="secondary" disabled={bankSyncLoading} type="button" onClick={() => setBankSyncDialog(null)}><AppIcon name="close" /> {t("common.cancel")}</button>
                      {bankSyncDialog.sync.status === "course_ahead" ? <button disabled={bankSyncLoading || !bankSyncDialog.sync.retrievalAllowed} type="button" onClick={() => setBankSyncConfirmation("retrieve_original")}><AppIcon name="sync" /> {t("courseDetail.bankSyncRestoreOriginal", { version: bankSyncDialog.sync.originalVersion.versionNumber })}</button> : null}
                      {(bankSyncDialog.sync.status === "bank_ahead" || bankSyncDialog.sync.status === "diverged") ? <button disabled={bankSyncLoading || !bankSyncDialog.sync.retrievalAllowed} type="button" onClick={() => setBankSyncConfirmation("retrieve_latest")}><AppIcon name="sync" /> {t("courseDetail.bankSyncRetrieveLatest", { version: bankSyncDialog.sync.latestVersion.versionNumber })}</button> : null}
                      {(bankSyncDialog.sync.status === "course_ahead" || bankSyncDialog.sync.status === "diverged") && bankSyncDialog.sync.canWriteToBank ? <button disabled={bankSyncLoading} type="button" onClick={() => setBankSyncConfirmation("publish_to_bank")}><AppIcon name="publish" /> {t("courseDetail.bankSyncPublish")}</button> : null}
                    </div>
                  </div>
                </section>
              </div>
            ) : null}
            {bankSyncDialog && bankSyncConfirmation ? (
              <div className="dialog-backdrop" role="presentation">
                <section aria-labelledby="bank-sync-confirm-title" aria-modal="true" className="dialog-panel" role="alertdialog">
                  <DialogHeader className="section-heading" closeLabel={t("common.close")} onClose={() => setBankSyncConfirmation(null)} closeDisabled={bankSyncLoading}>
                    <div><p className="eyebrow">{t("courseDetail.bankSyncConfirmEyebrow")}</p><h2 id="bank-sync-confirm-title">{t(`courseDetail.bankSyncConfirmTitle.${bankSyncConfirmation}`)}</h2></div>
                  </DialogHeader>
                  <div className="form">
                    <p>{t(`courseDetail.bankSyncConfirmDescription.${bankSyncConfirmation}`, {
                      original: bankSyncDialog.sync.originalVersion.versionNumber,
                      latest: bankSyncDialog.sync.latestVersion.versionNumber
                    })}</p>
                    {bankSyncConfirmation !== "publish_to_bank" ? <p className="error">{t("courseDetail.bankSyncConfirmCourseIrreversible")}</p> : <p className="muted">{t("courseDetail.bankSyncConfirmBankRecoverable")}</p>}
                    <p className="muted">{t("courseDetail.bankSyncConfirmPreserved")}</p>
                    {bankSyncError ? <p className="error">{bankSyncError}</p> : null}
                    <div className="dialog-actions">
                      <button className="secondary" disabled={bankSyncLoading} type="button" onClick={() => setBankSyncConfirmation(null)}><AppIcon name="back" /> {t("common.back")}</button>
                      <button disabled={bankSyncLoading} type="button" onClick={() => void performBankSync(bankSyncConfirmation)}><AppIcon name="sync" /> {bankSyncLoading ? t("common.saving") : t("courseDetail.bankSyncConfirmAction")}</button>
                    </div>
                  </div>
                </section>
              </div>
            ) : null}
            {sebPasswords.progress}
            {settingsContentItem && settingsActivity ? (
              <ActivitySettingsModal
                initialGroupId={contentGroup?.id}
                activity={settingsActivity}
                title={contentItemTitle(settingsContentItem)}
                courseId={courseId}
                onClose={closeContentSettings}
                onSaved={refresh}
              />
            ) : settingsContentItem ? (
              <div className="dialog-backdrop" role="presentation">
                <section
                  aria-labelledby="course-content-settings-title"
                  aria-modal="true"
                  className="dialog-panel"
                  role="dialog"
                >
                  <DialogHeader className="section-heading" closeLabel={t("common.close")} onClose={closeContentSettings}>
                    <div>
                      <p className="eyebrow">{t("courseDetail.contentSettingsEyebrow")}</p>
                      <h2 id="course-content-settings-title">{contentItemTitle(settingsContentItem)}</h2>
                    </div>
                  </DialogHeader>

                  {settingsContentResource && settingsContentType && SettingsContentTypeRenderer ? (
                    SettingsContentTypeRenderer({
                      definition: settingsContentType,
                      contentItem: settingsContentItem ?? undefined,
                      resource: settingsContentResource,
                      locale,
                      settings: {
                        title: settingsMaterialTitle,
                        url: settingsMaterialUrl,
                        body: settingsMaterialBody,
                        isVisible: settingsMaterialVisible,
                        onVisibilityChange: setSettingsMaterialVisible,
                        metadata: settingsMaterialMetadata ?? settingsContentResource.metadata ?? {},
                        detail: contentResourceDetail(settingsContentResource),
                        error: settingsError,
                        onTitleChange: setSettingsMaterialTitle,
                        onUrlChange: setSettingsMaterialUrl,
                        onBodyChange: setSettingsMaterialBody,
                        onMetadataChange: setSettingsMaterialMetadata,
                        onFileChange: setSettingsMaterialFile,
                        onSubmit: saveContentResourceSettings
                      },
                      t
                    })
                  ) : (
                    <p className="muted">{t("courseDetail.contentSettingsUnavailable")}</p>
                  )}
                </section>
              </div>
            ) : null}
            {showActivityPicker ? (
              <ActivityPickerDialog
                activityTypes={activityTypes}
                activityDefinitions={activityDefinitions}
                activityBanks={activityBanks}
                disabled={isAddingActivity}
                excludedBankActivityIds={attachedBankActivityIds}
                extraLocalChoices={activityDefinitions
                  .filter((definition) => definition.key === "test" && definition.provider?.kind === "core")
                  .map((definition) => ({ definition, onSelect: createLocalTest }))}
                placement={pickerPlacementPanel}
                materialPanel={pickerMaterialPanel}
                onClose={() => setShowActivityPicker(false)}
                onSelectActivityType={(type) => createLocalActivity(type.key)}
                onSelectBankActivity={attachBankActivity}
              />
            ) : null}
            <ProgressDialog
              open={performingBankSync}
              title={t("courseDetail.bankSyncConfirmAction")}
              progressLabel={t("common.operationProgress")}
              eyebrow={bankSyncDialog?.title ?? t("courseDetail.bankSyncEyebrow")}
            />
            <ProgressDialog
              open={attachingBankActivityTitle !== null}
              title={t("courseDetail.activityShellTitle")}
              progressLabel={t("common.operationProgress")}
              eyebrow={attachingBankActivityTitle ?? undefined}
            />
            <ProgressDialog
              open={isDuplicatingCourseActivity}
              title={t("courseDetail.duplicateActivity")}
              progressLabel={t("common.operationProgress")}
              eyebrow={duplicateCourseActivityTitle}
            />
            <ProgressDialog
              open={gradeReleaseProgress !== null}
              title={t(gradeReleaseProgress?.released ? "courseDetail.releaseGrades" : "courseDetail.hideGrades")}
              progressLabel={t("common.operationProgress")}
              progress={gradeReleaseProgress
                ? (gradeReleaseProgress.completed / gradeReleaseProgress.total) * 100
                : 0}
              progressSummary={gradeReleaseProgress
                ? t("courseDetail.batchActionProgress", {
                    completed: gradeReleaseProgress.completed,
                    total: gradeReleaseProgress.total
                  })
                : undefined}
            />
          </>
        ) : (
          <p>Loading course...</p>
        )}
      </main>
    </AppShell>
  );
}

function getAllGroupsAssignmentRule(activity: NonNullable<Course["activities"]>[number]) {
  const rule = activity.metadata?.allGroupsAssignment;
  if (!rule || typeof rule !== "object" || Array.isArray(rule)) {
    return null;
  }
  const record = rule as Record<string, unknown>;
  return {
    enabled: record.enabled === true,
    assignedGroupIds: Array.isArray(record.assignedGroupIds)
      ? record.assignedGroupIds.filter((groupId): groupId is string => typeof groupId === "string")
      : null,
    availableFrom: typeof record.availableFrom === "string" ? record.availableFrom : null,
    availableUntil: typeof record.availableUntil === "string" ? record.availableUntil : null,
    enablePerGroupSettings: record.enablePerGroupSettings !== false,
    assessmentMode: record.assessmentMode === "summative"
      ? "summative" as const
      : record.assessmentMode === "formative_ai"
        ? "formative_ai" as const
        : "formative" as const,
    requireSafeExamBrowser: record.requireSafeExamBrowser === true,
    contentPlacement: parseContentPlacement(record.contentPlacement),
    gradebookSettings:
      record.gradebookSettings && typeof record.gradebookSettings === "object" && !Array.isArray(record.gradebookSettings)
        ? (record.gradebookSettings as {
            pointsPossible?: number;
            gradingMode?: "points" | "pass_fail";
            passThresholdPoints?: number | null;
            passThresholdOutOf?: number | null;
            attemptLimitMode?: "unlimited" | "max_attempts" | "until_due";
            maxAttempts?: number | null;
            gradeStrategy?: "latest" | "best" | "first" | "weighted_average";
            dropLowestAttempt?: boolean;
          })
        : null
  };
}

function parseContentPlacement(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  return {
    parentId: typeof record.parentId === "string" ? record.parentId : null,
    isVisible: record.isVisible !== false
  };
}

function withMaterialDownloadVersion(url: string, material: CourseMaterial) {
  const version =
    typeof material.metadata?.storedName === "string"
      ? material.metadata.storedName
      : typeof material.metadata?.originalName === "string"
        ? material.metadata.originalName
        : null;
  return version ? `${url}?v=${encodeURIComponent(version)}` : url;
}

function legacyMaterialHasStoredFile(material: CourseMaterial) {
  return typeof material.metadata?.storedName === "string";
}

function withContentResourceDownloadVersion(url: string, resource: CourseContentResource) {
  const version =
    typeof resource.metadata?.storedName === "string"
      ? resource.metadata.storedName
      : typeof resource.metadata?.originalName === "string"
        ? resource.metadata.originalName
        : null;
  return version ? `${url}?v=${encodeURIComponent(version)}` : url;
}

function formatBytes(bytes: number) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatAvailabilityWindow(
  availableFrom: string | null | undefined,
  availableUntil: string | null | undefined,
  t: (key: string, vars?: Record<string, string | number>) => string, timeZone: string = "UTC"
) {
  if (!availableFrom && !availableUntil) {
    return t("groupPage.availableAlways");
  }

  if (availableFrom && availableUntil) {
    return t("groupPage.availableWindow", {
      from: formatAvailabilityValue(availableFrom, timeZone),
      until: formatAvailabilityValue(availableUntil, timeZone)
    });
  }

  if (availableFrom) {
    return t("groupPage.availableAfter", { from: formatAvailabilityValue(availableFrom, timeZone) });
  }

  return t("groupPage.availableBefore", { until: formatAvailabilityValue(availableUntil as string, timeZone) });
}

function formatAvailabilityValue(value: string, timeZone: string = "UTC") {
  const date = new Date(value);
  const isMidnight = isZonedMidnight(date, timeZone);

  if (isMidnight) {
    return new Intl.DateTimeFormat(undefined, { timeZone,
      year: "numeric",
      month: "short",
      day: "numeric"
    }).format(date);
  }

  return new Intl.DateTimeFormat(undefined, { timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: false,
    hourCycle: "h23"
  }).format(date);
}

function formatGradeNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function formatMeanGrade(score: number | null, maxScore: number | null) {
  if (score === null || maxScore === null) {
    return "-";
  }
  return `${formatGradeNumber(score)} / ${formatGradeNumber(maxScore)}`;
}

function compareGroupTitles(left: string, right: string, locale: string) {
  return left.localeCompare(right, locale, { numeric: true, sensitivity: "base" });
}

function truncateGroupTitle(title: string) {
  const characters = Array.from(title);
  return characters.length > 20 ? `${characters.slice(0, 19).join("")}…` : title;
}

function compareContentItems(left: CourseContentItem, right: CourseContentItem) {
  const leftTitle = left.titleSnapshot ?? "";
  const rightTitle = right.titleSnapshot ?? "";
  return left.position - right.position || leftTitle.localeCompare(rightTitle);
}

function flattenContentItems(contentItems: CourseContentItem[], collapsedFolderIds: Set<string>) {
  const itemIds = new Set(contentItems.map((item) => item.id));
  const byParent = new Map<string, CourseContentItem[]>();
  for (const item of contentItems) {
    const parentId = item.parentId ?? "root";
    byParent.set(parentId, [...(byParent.get(parentId) ?? []), item]);
  }

  for (const [parentId, children] of byParent) {
    byParent.set(parentId, children.sort(compareContentItems));
  }

  const rows: { item: CourseContentItem; depth: number }[] = [];
  const visited = new Set<string>();

  function walk(parentId: string, depth: number) {
    for (const item of byParent.get(parentId) ?? []) {
      if (visited.has(item.id)) {
        continue;
      }
      visited.add(item.id);
      rows.push({ item, depth });
      if (item.kind === "folder" && !collapsedFolderIds.has(item.id)) {
        walk(item.id, depth + 1);
      }
    }
  }

  walk("root", 0);

  for (const item of [...contentItems].sort(compareContentItems)) {
    const parentIsMissing = item.parentId && !itemIds.has(item.parentId);
    if (!visited.has(item.id) && parentIsMissing) {
      rows.push({ item, depth: 0 });
    }
  }

  return rows;
}

function isContentDescendant(contentItems: CourseContentItem[], possibleChildId: string, possibleAncestorId: string) {
  const byId = new Map(contentItems.map((item) => [item.id, item]));
  let current = byId.get(possibleChildId);

  while (current?.parentId) {
    if (current.parentId === possibleAncestorId) {
      return true;
    }
    current = byId.get(current.parentId);
  }

  return false;
}

function FolderContentIcon({ collapsed }: { collapsed: boolean }) {
  return <SharedFolderContentIcon collapsed={collapsed} />;
}

function MaterialActionIcon({
  name
}: {
  name:
    | "activityAdd"
    | "add"
    | "assign"
    | "download"
    | "duplicate"
    | "down"
    | "drag"
    | "edit"
    | "folder"
    | "folderAdd"
    | "hidden"
    | "more"
    | "open"
    | "remove"
    | "sync"
    | "up"
    | "visible";
}) {
  const _paths = {
    activityAdd: (
      <>
        <path d="M6 4h9l3 3v13H6z" />
        <path d="M15 4v4h4" />
        <path d="M10 12h5" />
        <path d="M12.5 9.5v5" />
      </>
    ),
    add: (
      <>
        <path d="M12 5v14" />
        <path d="M5 12h14" />
      </>
    ),
    assign: (
      <>
        <path d="M4 6h10" />
        <path d="M4 12h8" />
        <path d="M4 18h6" />
        <path d="M15 16l2 2 4-5" />
      </>
    ),
    download: (
      <>
        <path d="M12 3v10" />
        <path d="m8 9 4 4 4-4" />
        <path d="M5 19h14" />
      </>
    ),
    duplicate: (
      <>
        <rect height="11" rx="1" width="11" x="9" y="9" />
        <path d="M15 9V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h4" />
      </>
    ),
    sync: (
      <>
        <path d="M20 7v5h-5" />
        <path d="M4 17v-5h5" />
        <path d="M6.1 8.2A7 7 0 0 1 18.7 7L20 12" />
        <path d="M17.9 15.8A7 7 0 0 1 5.3 17L4 12" />
      </>
    ),
    down: (
      <>
        <path d="M12 5v14" />
        <path d="m17 14-5 5-5-5" />
      </>
    ),
    drag: (
      <>
        <path d="M9 5h.01" />
        <path d="M15 5h.01" />
        <path d="M9 12h.01" />
        <path d="M15 12h.01" />
        <path d="M9 19h.01" />
        <path d="M15 19h.01" />
      </>
    ),
    edit: (
      <>
        <path d="m4 16 1 4 4-1 9-9-5-5-9 9Z" />
        <path d="m12 6 5 5" />
      </>
    ),
    folder: (
      <>
        <path d="M3 7.5h6.7l2 2.5H21v7.5A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z" />
        <path d="M3 10h18" />
      </>
    ),
    folderAdd: (
      <>
        <path d="M3 7h7l2 3h9v9H3z" />
        <path d="M15 12v5" />
        <path d="M12.5 14.5h5" />
      </>
    ),
    hidden: (
      <>
        <path d="m3 3 18 18" />
        <path d="M10.6 10.7a2 2 0 0 0 2.7 2.7" />
        <path d="M9.9 5.2A10.4 10.4 0 0 1 12 5c5 0 9.3 3 10 7-.3 1.5-1.2 2.8-2.4 3.9" />
        <path d="M6.6 6.7C4.5 8 3.2 9.8 2 12c.8 1.6 1.9 3 3.3 4.1" />
      </>
    ),
    more: (
      <>
        <circle cx="5" cy="12" r="1.5" />
        <circle cx="12" cy="12" r="1.5" />
        <circle cx="19" cy="12" r="1.5" />
      </>
    ),
    open: (
      <>
        <path d="M8 8h8v8" />
        <path d="m8 16 8-8" />
        <path d="M5 5h6" />
        <path d="M5 5v14h14v-6" />
      </>
    ),
    remove: (
      <>
        <path d="M6 7h12" />
        <path d="M9 7V5h6v2" />
        <path d="M10 11v6" />
        <path d="M14 11v6" />
        <path d="M8 7l1 13h6l1-13" />
      </>
    ),
    up: (
      <>
        <path d="M12 19V5" />
        <path d="m7 10 5-5 5 5" />
      </>
    ),
    visible: (
      <>
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
        <circle cx="12" cy="12" r="3" />
      </>
    )
  };

  return (
    <AppIcon name={name} />
  );
}
