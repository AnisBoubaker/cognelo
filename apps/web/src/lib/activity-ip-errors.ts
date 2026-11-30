import { locales, translateMessage, type Locale } from "./i18n";

export function localizedActivityIpError(code?: string) {
  const key = code === "ACTIVITY_IP_RESTRICTED" ? "activityIp.restrictedError"
    : code === "ACTIVITY_IP_UNVERIFIED" ? "activityIp.unverifiedError" : null;
  if (!key) return undefined;
  const language = typeof document === "undefined" ? "en" : document.documentElement.lang;
  const locale = locales.includes(language as Locale) ? language as Locale : "en";
  return translateMessage(locale, key);
}
