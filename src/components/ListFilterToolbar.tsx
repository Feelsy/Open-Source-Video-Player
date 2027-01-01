import { ArrowDownAZ, ArrowUpZA, RotateCcw, Search, X } from 'lucide-react';

export type ListSortField = 'manual' | 'date' | 'site' | 'length';
export type ListSortDirection = 'asc' | 'desc';

export interface ListTypeOption<T extends string = string> {
  id: T;
  label: string;
}

interface ListFilterToolbarProps<T extends string> {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  searchAriaLabel: string;
  sortBy: ListSortField;
  onSortByChange: (field: ListSortField) => void;
  sortDirection: ListSortDirection;
  onToggleSortDirection: () => void;
  typeFilter: T;
  onTypeFilterChange: (type: T) => void;
  typeOptions: Array<ListTypeOption<T>>;
  allowManualSort?: boolean;
  resultCount?: number;
  totalCount?: number;
  onResetFilters?: () => void;
  hasActiveFilters?: boolean;
}

export function ListFilterToolbar<T extends string>({
  searchQuery,
  onSearchChange,
  searchPlaceholder,
  searchAriaLabel,
  sortBy,
  onSortByChange,
  sortDirection,
  onToggleSortDirection,
  typeFilter,
  onTypeFilterChange,
  typeOptions,
  allowManualSort = false,
  resultCount,
  totalCount,
  onResetFilters,
  hasActiveFilters = false,
}: ListFilterToolbarProps<T>) {
  return (
    <div className="space-y-2.5">
      <div className="flex flex-col sm:flex-row gap-2">
        {/* Title Search */}
        <div className="relative flex-1 flex items-center min-w-0">
          <Search className="w-4 h-4 text-[var(--vx-text-muted)] absolute left-3 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchAriaLabel}
            className="w-full min-h-[42px] rounded-lg bg-[var(--vx-surface-deep)] border border-[var(--vx-border)] pl-9 pr-9 text-xs text-[var(--vx-text-primary)] placeholder:text-[var(--vx-text-muted)] focus:outline-none focus:border-[var(--vx-accent)]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-1 min-h-[36px] min-w-[36px] flex items-center justify-center text-[var(--vx-text-muted)] hover:text-[var(--vx-text-primary)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Sort Selector + Direction */}
        <div className="flex items-center gap-1.5 shrink-0">
          <select
            value={sortBy}
            onChange={(e) => onSortByChange(e.target.value as ListSortField)}
            aria-label="Sort list by"
            className="min-h-[42px] rounded-lg bg-[var(--vx-surface-deep)] border border-[var(--vx-border)] px-3 text-xs font-medium text-[var(--vx-text-primary)] focus:outline-none focus:border-[var(--vx-accent)]"
          >
            {allowManualSort && <option value="manual">Order: Manual</option>}
            <option value="date">Sort: Date</option>
            <option value="site">Sort: Site</option>
            <option value="length">Sort: Length</option>
          </select>
          {sortBy !== 'manual' && (
            <button
              type="button"
              onClick={onToggleSortDirection}
              aria-label={`Sort direction: ${sortDirection === 'asc' ? 'ascending' : 'descending'}. Click to toggle.`}
              title={sortDirection === 'asc' ? 'Ascending' : 'Descending'}
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-lg bg-[var(--vx-surface-deep)] border border-[var(--vx-border)] text-[var(--vx-text-primary)] hover:border-[var(--vx-accent-border)] transition"
            >
              {sortDirection === 'asc' ? (
                <ArrowDownAZ className="w-4 h-4 text-[var(--vx-accent)]" />
              ) : (
                <ArrowUpZA className="w-4 h-4 text-[var(--vx-accent)]" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Type Filter Buttons + Optional Count / Clear */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Filter by media type"
          className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[var(--vx-surface-deep)] border border-[var(--vx-border)]"
        >
          {typeOptions.map((opt) => {
            const active = typeFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => onTypeFilterChange(opt.id)}
                className={`min-h-[34px] px-2.5 rounded-md text-[11px] font-medium transition whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--vx-surface-raised)] text-[var(--vx-accent)] border border-[var(--vx-accent-border)]'
                    : 'text-[var(--vx-text-muted)] border border-transparent hover:text-[var(--vx-text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {typeof resultCount === 'number' && typeof totalCount === 'number' && (
            <span className="text-[11px] font-mono tabular-nums text-[var(--vx-text-muted)]">
              {resultCount === totalCount
                ? `${totalCount} ${totalCount === 1 ? 'item' : 'items'}`
                : `${resultCount} of ${totalCount}`}
            </span>
          )}
          {hasActiveFilters && onResetFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="min-h-[34px] inline-flex items-center gap-1 px-2 text-[11px] font-semibold text-[var(--vx-accent)] hover:underline whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              Clear filters
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function compareListItems(
  a: { site: string; durationSec: number; date: number; title: string },
  b: { site: string; durationSec: number; date: number; title: string },
  sortBy: ListSortField,
  direction: ListSortDirection
): number {
  const dir = direction === 'asc' ? 1 : -1;
  switch (sortBy) {
    case 'site': {
      const cmp = a.site.localeCompare(b.site, undefined, { sensitivity: 'base' });
      return cmp !== 0 ? cmp * dir : a.title.localeCompare(b.title);
    }
    case 'length': {
      const da = a.durationSec > 0 ? a.durationSec : -1;
      const db = b.durationSec > 0 ? b.durationSec : -1;
      if (da === db) return a.title.localeCompare(b.title);
      if (da < 0) return 1;
      if (db < 0) return -1;
      return (da - db) * dir;
    }
    case 'date': {
      return (a.date - b.date) * dir;
    }
    default:
      return 0;
  }
}
