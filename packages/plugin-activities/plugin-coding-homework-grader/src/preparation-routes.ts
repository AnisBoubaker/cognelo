import type { PluginRouteDefinition } from "@cognelo/activity-sdk/server";
import { getHomeworkPreparation, uploadHomeworkPreparation, removeHomeworkPreparedFile, getHomeworkPreparedFile } from "./file-preparation";
import { editHomeworkTeacherFunction, getHomeworkTeacherFunction, getHomeworkTeacherSolution, saveHomeworkTeacherSolution, removeHomeworkTeacherSolution, selectHomeworkFunctionsWithAi } from "./teacher-solution";
import { resolveOwner, resolveStudentSubmissionScope } from "./routes";

export const homeworkPreparationRoute: PluginRouteDefinition = {
  path: "coding-homework-grader/preparation", activityTypeKeys: ["coding-homework-grader"], learnerAccessPhase: "preparation", submissionStageId: "files",
  methods: {
    GET: ({ context }) => getHomeworkPreparation(resolveStudentSubmissionScope(context)),
    POST: async ({ context, readJson }) => uploadHomeworkPreparation(resolveStudentSubmissionScope(context), await readJson()),
    DELETE: async ({ context, readJson }) => removeHomeworkPreparedFile(resolveStudentSubmissionScope(context), await readJson())
  }
};
export const homeworkPreparedFileRoute: PluginRouteDefinition = {
  path: "coding-homework-grader/prepared-file", activityTypeKeys: ["coding-homework-grader"], learnerAccessPhase: "preparation", submissionStageId: "files",
  methods: { GET: ({ context, request }) => getHomeworkPreparedFile(resolveStudentSubmissionScope(context), new URL(request.url).searchParams.get("path") ?? "") }
};
export const homeworkTeacherSolutionRoute: PluginRouteDefinition = {
  bankReadable: true,
  bankWriteMethods: { PUT: true, PATCH: true, DELETE: true },
  path: "coding-homework-grader/teacher-solution", activityTypeKeys: ["coding-homework-grader"],
  methods: { GET: async ({ context, request }) => {
    const owner = await resolveOwner(context, true);
    const key = new URL(request.url).searchParams.get("function");
    return key === null ? getHomeworkTeacherSolution(owner) : getHomeworkTeacherFunction(owner, key);
  },
    PATCH: async ({ context, readJson, request }) => editHomeworkTeacherFunction(await resolveOwner(context), await readJson(), request.signal),
    PUT: async ({ context, readJson, request }) => saveHomeworkTeacherSolution(await resolveOwner(context), await readJson(), request.signal),
    DELETE: async ({ context, readJson, request }) => removeHomeworkTeacherSolution(await resolveOwner(context), await readJson(), request.signal) }
};
export const homeworkSelectFunctionsRoute: PluginRouteDefinition = {
  path: "coding-homework-grader/select-functions", activityTypeKeys: ["coding-homework-grader"],
  methods: { POST: async ({ context }) => selectHomeworkFunctionsWithAi(context.user, await resolveOwner(context), context.courseId) }
};
