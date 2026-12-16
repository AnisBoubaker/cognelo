import { type NextRequest } from "next/server";
import { z } from "zod";
import { AppError, changeSebQuitPassword, getSebQuitRoster } from "@cognelo/core";
import { getServerEnv } from "@cognelo/config";
import { handleRoute, json, options, readJson, requireUser } from "@/lib/http";
import { escapeExportHtml as escape, withAnswerExportRenderer } from "@/lib/answer-export-pdf";

type Params = { params: Promise<{ courseId: string; activityId: string }> };
const pdfRequest = z.object({ groupId: z.string().min(1).optional(), locale: z.enum(["en", "fr", "zh", "ar"]) }).strict();
const labels = {
  en: ["Safe Exam Browser quit passwords", "Section", "Student", "Quit password", "Confidential · Teaching staff only"],
  fr: ["Mots de passe de sortie de Safe Exam Browser", "Groupe", "Étudiant", "Mot de passe de sortie", "Confidentiel · Personnel enseignant"],
  zh: ["安全考试浏览器退出密码", "班级", "学生", "退出密码", "机密 · 仅限教师"],
  ar: ["كلمات مرور الخروج من متصفح الاختبار الآمن", "الشعبة", "الطالب", "كلمة مرور الخروج", "سري · للمعلمين فقط"]
} as const;

export function OPTIONS() { return options(); }

export async function GET(request: NextRequest, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const participantId = z.string().min(1).parse(request.nextUrl.searchParams.get("participantId"));
    const roster = await getSebQuitRoster({ user, ...await params }, participantId);
    const { password, revision } = roster.students[0]!;
    return json({ password, revision });
  });
}

export async function PATCH(request: NextRequest, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    return json(await changeSebQuitPassword({ user, ...await params }, await readJson(request, 4096)));
  });
}

export async function POST(request: NextRequest, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { groupId, locale } = pdfRequest.parse(await readJson(request, 4096));
    const scope = { user, ...await params, groupId };
    const roster = await getSebQuitRoster(scope);
    if (!roster.students.length) throw new AppError(409, "SEB_QUIT_EMPTY", "No students in the assigned sections.");
    const [title, section, student, secret, confidential] = labels[locale];
    const rows = roster.students.map(row => `<tr>
      <td>${escape(row.group)}</td>
      <td><bdi>${escape(row.name)}</bdi><small dir="ltr">${escape(row.email)}</small></td>
      <td><code dir="ltr">${escape(row.password)}</code></td>
    </tr>`).join("");
    const html = `<!doctype html><html lang="${locale}" dir="${locale === "ar" ? "rtl" : "ltr"}"><head>
      <meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
      <style>
        body { margin: 0; color: #17254b; font: 10pt/1.4 system-ui, sans-serif; }
        h1 { font-size: 17pt; margin: 4pt 0; }
        p { margin: 2pt 0 12pt; overflow-wrap: anywhere; }
        strong { color: #834115; font-size: 9pt; }
        table { width: 100%; border-collapse: collapse; table-layout: fixed; }
        tr { break-inside: avoid; }
        th,td { text-align: start; border-bottom: 1px solid #d4dceb; padding: 6pt; overflow-wrap: anywhere; }
        th { background: #eaf1fa; }
        small { display: block; color: #475773; font-size: 8pt; }
        code { font: 600 10.5pt/1.5 monospace; white-space: pre-wrap; unicode-bidi: isolate; }
      </style></head><body>
      <strong>${confidential}</strong><h1>${title}</h1><p>${escape(roster.course)} · ${escape(roster.activity)}</p>
      <table><colgroup><col style="width:16%"><col style="width:43%"><col style="width:41%"></colgroup>
      <thead><tr><th>${section}</th><th>${student}</th><th>${secret}</th></tr></thead><tbody>${rows}</tbody></table></body></html>`;
    const bytes = await withAnswerExportRenderer(user, locale, request.signal, ({ render }) => render(html));
    const current = await getSebQuitRoster(scope);
    if (JSON.stringify(current) !== JSON.stringify(roster)) throw new AppError(409, "SEB_QUIT_STALE", "The roster changed. Download again.");
    return new Response(new Uint8Array(bytes), { headers: {
      "Content-Type": "application/pdf", "Cache-Control": "private, no-store",
      "Content-Disposition": 'attachment; filename="seb-quit-passwords.pdf"',
      "Access-Control-Allow-Origin": getServerEnv().CORS_ORIGIN, "Access-Control-Allow-Credentials": "true"
    } });
  });
}
