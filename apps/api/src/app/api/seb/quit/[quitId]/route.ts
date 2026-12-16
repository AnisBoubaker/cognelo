import { getServerEnv } from "@cognelo/config";

// SEB intercepts the native quit URL. A browser that follows it normally returns to the course list.
export function GET() {
  return Response.redirect(new URL("/courses", getServerEnv().CORS_ORIGIN), 303);
}
