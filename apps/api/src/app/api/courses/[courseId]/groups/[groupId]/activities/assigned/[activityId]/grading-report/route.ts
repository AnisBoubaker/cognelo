import { AppError, buildGradingReportExport, hashAiFeedbackValue, readBoundedJson } from "@cognelo/core";
import { z } from "zod";
import { answerExportLabels } from "@/lib/answer-export-labels";
import { answerExportFileName, withAnswerExportRenderer } from "@/lib/answer-export-pdf";
import { gradingReportHtml } from "@/lib/grading-report-pdf";
import { handleRoute, json, options, requireUser } from "@/lib/http";

type Params = { params: Promise<{ courseId: string; groupId: string; activityId: string }> };
const selection = z.object({ participantId: z.string().min(1).max(160).optional(),
  attemptId: z.string().min(1).max(160).optional(), submissionId: z.string().min(1).max(160).optional(),
  locale: z.enum(["en", "fr", "zh", "ar"]).default("en") }).strict()
  .refine(input => !input.attemptId || !input.submissionId, "Choose one attempt or submission.");

export const runtime = "nodejs";
export function OPTIONS() { return options(); }

export async function POST(request: Request, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { courseId, groupId, activityId } = await params;
    const input = selection.parse(await readBoundedJson(request, 8192));
    const labels = answerExportLabels(input.locale);
    return withAnswerExportRenderer(user, input.locale, request.signal, async ({ render, css, signal }) => {
      const load = () => buildGradingReportExport(user, courseId, groupId, activityId, input, labels, signal);
      const report = await load();
      const bytes = await render(gradingReportHtml(report, css));
      if (hashAiFeedbackValue(report) !== hashAiFeedbackValue(await load())) {
        throw new AppError(409, "GRADING_REPORT_CHANGED", "The grade or submission changed. Download the report again.");
      }
      const name = answerExportFileName(`${report.activityTitle}-${report.studentName}`) + ".pdf";
      return json(new Response(new Uint8Array(bytes), { headers: {
        "Content-Type": "application/pdf", "X-Content-Type-Options": "nosniff",
        "Content-Disposition": `attachment; filename="grading-report.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Access-Control-Expose-Headers": "Content-Disposition"
      } }));
    });
  });
}
