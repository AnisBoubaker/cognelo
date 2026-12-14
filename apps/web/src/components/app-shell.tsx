"use client";

import { ContextMenu } from "@cognelo/activity-ui";
import { isCourseManager } from "@cognelo/contracts";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/components/auth-provider";
import { BrandLogo } from "@/components/brand-logo";
import { AppIcon } from "@/components/app-icon";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { COGNELO_VERSION_LABEL } from "@/lib/app-version";
import { useI18n } from "@/lib/i18n";
import { getPrimaryLandingPath } from "@/lib/navigation";

export function AppShell({ children }: { children: ReactNode }) {
  const { user, loading, logout, refresh, sessionUnavailable } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const { t } = useI18n();
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [accountMenuAnchor, setAccountMenuAnchor] = useState<HTMLButtonElement | null>(null);
  const appShellRef = useRef<HTMLDivElement | null>(null);
  const accountTriggerRef = useRef<HTMLButtonElement | null>(null);
  const countdownAnchorTopRef = useRef(86);

  useEffect(() => {
    const shell = appShellRef.current;
    const trigger = accountTriggerRef.current;
    if (!shell || !trigger) return;

    const updateCountdownTop = () => {
      shell.style.setProperty(
        "--test-countdown-top",
        `${Math.max(12, Math.round(countdownAnchorTopRef.current - window.scrollY))}px`
      );
    };
    const updateCountdownAnchor = () => {
      const bounds = trigger.getBoundingClientRect();
      countdownAnchorTopRef.current = bounds.bottom + window.scrollY + 12;
      shell.style.setProperty("--test-countdown-right", `${Math.max(16, Math.round(window.innerWidth - bounds.right))}px`);
      updateCountdownTop();
    };
    updateCountdownAnchor();
    const observer = new ResizeObserver(updateCountdownAnchor);
    observer.observe(trigger);
    window.addEventListener("resize", updateCountdownAnchor);
    window.addEventListener("scroll", updateCountdownTop, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateCountdownAnchor);
      window.removeEventListener("scroll", updateCountdownTop);
    };
  }, [loading, user?.id]);

  useEffect(() => {
    if (!loading && !user && !sessionUnavailable) {
      const returnTo = `${window.location.pathname}${window.location.search}`;
      router.replace(`/login?returnTo=${encodeURIComponent(returnTo)}`);
    }
  }, [loading, router, sessionUnavailable, user]);

  useEffect(() => {
    if (!loading && user?.mustChangePassword) {
      router.replace("/change-password");
    }
  }, [loading, router, user]);

  useEffect(() => {
    if (!loading && user && !user.mustChangePassword && user.emailVerified === false) {
      router.replace("/verify-email");
    }
  }, [loading, router, user]);

  if (loading) {
    return <main className="page">{t("common.loading")}</main>;
  }

  if (!user && sessionUnavailable) {
    return (
      <main className="page stack session-unavailable-page" role="alert">
        <h1>{t("common.connectionUnavailableTitle")}</h1>
        <p>{t("common.connectionUnavailableMessage")}</p>
        <button type="button" onClick={() => void refresh()}><AppIcon name="refresh" /> {t("common.retry")}</button>
      </main>
    );
  }

  if (!user) {
    return <main className="page">{t("common.redirecting")}</main>;
  }

  if (user.mustChangePassword) {
    return <main className="page">{t("common.redirecting")}</main>;
  }

  if (user.emailVerified === false) {
    return <main className="page">{t("common.redirecting")}</main>;
  }

  const canCreateCourses =
    user.roles.includes("course_manager") || user.roles.includes("teacher") || user.roles.includes("admin");
  const navItems = [
    ...(isCourseManager(user) ? [{ href: "/subjects", label: t("nav.subjects") }] : []),
    ...(canCreateCourses ? [{ href: "/activity-banks", label: t("nav.activityBanks") }] : []),
    { href: "/courses", label: t("nav.courses") },
    ...(canCreateCourses ? [{ href: "/courses/new", label: t("nav.newCourse") }] : [])
  ];

  return (
    <div className={`app-shell${isAccountMenuOpen ? " has-open-account-menu" : ""}`} ref={appShellRef}>
      <header className="topbar">
        <BrandLogo href={getPrimaryLandingPath(user)} />
        <div className="topbar-actions">
          <nav aria-label="Primary" className="nav nav-primary">
            {navItems.map((item) => {
              const isActive = pathname === item.href || pathname.startsWith(item.href);
              return (
                <Link key={item.href} className={isActive ? "is-active" : undefined} href={item.href}>
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <div className="account-menu">
            <button
              aria-expanded={isAccountMenuOpen}
              aria-haspopup="menu"
              aria-label={t("nav.accountMenu")}
              className="secondary account-trigger"
              ref={accountTriggerRef}
              type="button"
              onClick={(event) => {
                setAccountMenuAnchor(event.currentTarget);
                setIsAccountMenuOpen((current) => !current);
              }}
            >
              <span className="account-trigger-label">
                <span className="account-trigger-title">{t("nav.account")}</span>
                <span className="account-trigger-email">{user.email}</span>
              </span>
              <span aria-hidden="true" className={`account-trigger-chevron ${isAccountMenuOpen ? "is-open" : ""}`}>
                <ChevronIcon />
              </span>
            </button>
            <ContextMenu
              anchor={accountMenuAnchor}
              className="account-popover"
              open={isAccountMenuOpen}
              onClose={() => {
                setIsAccountMenuOpen(false);
                setAccountMenuAnchor(null);
              }}
            >
                <div className="account-popover-header">
                  <strong>{user.email}</strong>
                </div>
                <div className="account-popover-section">
                  <LocaleSwitcher showLabel />
                </div>
                <div className="account-popover-section">
                  <Link
                    className="button secondary account-settings-link"
                    href="/settings/profile"
                    role="menuitem"
                    onClick={() => setIsAccountMenuOpen(false)}
                  >
                    <AppIcon name="settings" />
                    {t("nav.settings")}
                  </Link>
                  <button
                    className="secondary account-logout"
                    type="button"
                    onClick={async () => {
                      setIsAccountMenuOpen(false);
                      await logout();
                      router.replace("/login");
                    }}
                  >
                    <AppIcon name="logout" />
                    {t("common.logout")}
                  </button>
                  <small className="account-version">{COGNELO_VERSION_LABEL}</small>
                </div>
            </ContextMenu>
          </div>
        </div>
      </header>
      {sessionUnavailable ? (
        <div className="session-connection-warning" role="status">
          <span>{t("common.connectionRetrying")}</span>
          <button className="secondary" type="button" onClick={() => void refresh()}><AppIcon name="refresh" /> {t("common.retry")}</button>
        </div>
      ) : null}
      <div className="activity-live-controls" id="activity-live-controls" />
      {children}
    </div>
  );
}

function ChevronIcon() {
  return <AppIcon name="chevronDown" size={16} />;
}
