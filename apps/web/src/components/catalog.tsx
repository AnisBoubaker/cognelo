import { type ReactNode, useRef } from "react";
import { AppIcon, type AppIconName } from "@/components/app-icon";
import { useI18n } from "@/lib/i18n";

export function CatalogHeader({ title, icon, action, details }: {
  title: string;
  icon: AppIconName;
  action?: ReactNode;
  details?: ReactNode;
}) {
  return (
    <header className="catalog-header">
      <div className="catalog-identity">
        <span className="catalog-icon"><AppIcon name={icon} size={26} /></span>
        <div className="catalog-heading">
          <h1>{title}</h1>
          {details}
        </div>
      </div>
      {action}
    </header>
  );
}

export function CatalogResults({
  query, onQueryChange, count, loading, error, empty, icon, filters, children
}: {
  query: string;
  onQueryChange: (query: string) => void;
  count: number;
  loading: boolean;
  error?: string;
  empty: string;
  icon: AppIconName;
  filters?: ReactNode;
  children: ReactNode;
}) {
  const { locale, t } = useI18n();
  const search = useRef<HTMLInputElement>(null);
  const clear = () => {
    onQueryChange("");
    search.current?.focus();
  };
  const status = loading
    ? t("common.loading")
    : t(count === 1 ? "catalog.oneResult" : "catalog.results", { count: new Intl.NumberFormat(locale).format(count) });

  return (
    <div className="catalog-results">
      <div className={`catalog-toolbar${filters ? " has-filters" : ""}`}>
        <div className="catalog-search">
          <AppIcon name="search" size={18} />
          <input
            ref={search}
            type="search"
            aria-label={t("catalog.search")}
            placeholder={t("catalog.search")}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Escape" && query) clear(); }}
          />
          {query ? (
            <button type="button" className="icon-button" aria-label={t("catalog.clearSearch")} onClick={clear}>
              <AppIcon name="close" />
            </button>
          ) : null}
        </div>
        {filters ? <div className="catalog-filters">{filters}</div> : null}
        <p className="catalog-count" role="status">{error && count === 0 ? "" : status}</p>
      </div>
      {count > 0 ? children : !loading && !error ? (
        <div className="catalog-empty">
          <span className="catalog-icon"><AppIcon name={query.trim() ? "search" : icon} /></span>
          <p>{query.trim() ? t("catalog.noMatches") : empty}</p>
        </div>
      ) : null}
    </div>
  );
}

export function matchesCatalogQuery(query: string, locale: string, ...fields: Array<string | null | undefined>) {
  if (!query.trim()) return true;
  const normalize = (value: string) => value.toLocaleLowerCase(locale).normalize("NFD").replace(/\p{M}/gu, "");
  const searchable = normalize(fields.join(" "));
  return normalize(query.trim()).split(/\s+/).every((word) => searchable.includes(word));
}
