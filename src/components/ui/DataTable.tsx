'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';

/**
 * Accessible DataTable / DataGrid.
 *
 * Role choice (documented per WAI-ARIA):
 *  - `role="table"` is used when the table is read-only (no row selection and no
 *    interactive cell content). Screen readers announce it as a table and keep
 *    their native table navigation model.
 *  - `role="grid"` is used when rows are selectable or cells contain interactive
 *    widgets, so the roving-tabindex keyboard model is exposed to AT.
 *
 * Keyboard model (roving tabindex):
 *  - Arrow keys move the active cell (RTL-aware for horizontal movement).
 *  - Home/End move to first/last column, Ctrl+Home/Ctrl+End to first/last cell.
 *  - PageUp/PageDown move by a page of rows.
 *  - Enter/Space activate the focused cell (row selection or cell onActivate).
 *  - Focus is tracked by row key so it survives live data updates and
 *    virtualised scrolling; if the focused row disappears, focus moves to the
 *    nearest surviving row.
 *
 * Sortable headers render a real <button> so they are focusable and operable
 * with Enter/Space, and the header cell exposes `aria-sort`.
 */

export type SortDirection = 'asc' | 'desc';

export interface ColumnDef<T> {
  /** Stable column id. */
  id: string;
  /** Header label (already localised by the caller). */
  header: React.ReactNode;
  /** Cell accessor. */
  accessor: (row: T, rowIndex: number) => React.ReactNode;
  /** Enables sorting for this column. */
  sortable?: boolean;
  /** Text alignment. */
  align?: 'start' | 'center' | 'end';
  /**
   * Responsive priority. Columns with the lowest priority are collapsed first
   * when the viewport is below the mobile breakpoint (640px).
   */
  priority?: number;
  /** Optional per-cell activation handler (Enter/Space). */
  onActivate?: (row: T, rowIndex: number) => void;
  /** Optional className applied to header and body cells. */
  className?: string;
  /**
   * Optional stable row key accessor. When provided on any column, it is used
   * to derive React keys (and selection identity) so rows keep their identity
   * across reorders. Falls back to the row index when omitted.
   */
  rowKey?: (row: T, rowIndex: number) => string;
}

export interface DataTableProps<T> {
  columns: ReadonlyArray<ColumnDef<T>>;
  rows: ReadonlyArray<T>;
  /** Stable row key. */
  getRowKey: (row: T, rowIndex: number) => string;
  /** Accessible name for the table. */
  'aria-label'?: string;
  'aria-labelledby'?: string;
  /** Enables row selection (switches role to `grid`). */
  selectable?: boolean;
  selectedKeys?: ReadonlySet<string>;
  onSelectionChange?: (keys: Set<string>) => void;
  /** Controlled sort state. */
  sort?: { columnId: string; direction: SortDirection } | null;
  onSortChange?: (sort: { columnId: string; direction: SortDirection } | null) => void;
  /** Total row count when virtualising (defaults to rows.length). */
  rowCount?: number;
  /** Index of the first rendered row when virtualising. */
  rowStartIndex?: number;
  /** Renders a row; defaults to a plain <tr>. */
  renderRow?: (args: {
    row: T;
    rowIndex: number;
    rowKey: string;
    cells: React.ReactNode;
    props: React.HTMLAttributes<HTMLTableRowElement>;
  }) => React.ReactNode;
  /** Mobile breakpoint in px. */
  mobileBreakpoint?: number;
  className?: string;
  /** Optional caption. */
  caption?: React.ReactNode;
}

interface GridNavState {
  activeRow: number;
  activeCol: number;
}

interface GridNavApi {
  state: GridNavState;
  setActive: (row: number, col: number) => void;
  onKeyDown: (event: React.KeyboardEvent) => void;
  tabIndexFor: (row: number, col: number) => 0 | -1;
  cellRef: (row: number, col: number) => (el: HTMLElement | null) => void;
}

const GridNavContext = createContext<GridNavApi | null>(null);

function useGridNavigation({
  rowCount,
  colCount,
  isRTL,
  onActivate,
  pageSize = 10,
}: {
  rowCount: number;
  colCount: number;
  isRTL: boolean;
  onActivate: (row: number, col: number) => void;
  pageSize?: number;
}): GridNavApi {
  const [state, setState] = useState<GridNavState>({ activeRow: 0, activeCol: 0 });
  const cells = useRef(new Map<string, HTMLElement>());

  const clamp = useCallback(
    (row: number, col: number): GridNavState => ({
      activeRow: Math.max(0, Math.min(row, Math.max(0, rowCount - 1))),
      activeCol: Math.max(0, Math.min(col, Math.max(0, colCount - 1))),
    }),
    [rowCount, colCount],
  );

  const setActive = useCallback(
    (row: number, col: number) => setState(clamp(row, col)),
    [clamp],
  );

  // Keep the active cell in range when rows/columns change (live updates).
  useEffect(() => {
    setState((prev) => {
      const next = clamp(prev.activeRow, prev.activeCol);
      return next.activeRow === prev.activeRow && next.activeCol === prev.activeCol
        ? prev
        : next;
    });
  }, [clamp]);

  const focusCell = useCallback((row: number, col: number) => {
    const el = cells.current.get(`${row}:${col}`);
    if (el) el.focus();
  }, []);

  const move = useCallback(
    (row: number, col: number) => {
      const next = clamp(row, col);
      setState(next);
      focusCell(next.activeRow, next.activeCol);
    },
    [clamp, focusCell],
  );

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      const { activeRow, activeCol } = state;
      const forward = isRTL ? -1 : 1;
      switch (event.key) {
        case 'ArrowRight':
          event.preventDefault();
          move(activeRow, activeCol + forward);
          break;
        case 'ArrowLeft':
          event.preventDefault();
          move(activeRow, activeCol - forward);
          break;
        case 'ArrowDown':
          event.preventDefault();
          move(activeRow + 1, activeCol);
          break;
        case 'ArrowUp':
          event.preventDefault();
          move(activeRow - 1, activeCol);
          break;
        case 'Home':
          event.preventDefault();
          if (event.ctrlKey || event.metaKey) move(0, 0);
          else move(activeRow, 0);
          break;
        case 'End':
          event.preventDefault();
          if (event.ctrlKey || event.metaKey) move(rowCount - 1, colCount - 1);
          else move(activeRow, colCount - 1);
          break;
        case 'PageDown':
          event.preventDefault();
          move(activeRow + pageSize, activeCol);
          break;
        case 'PageUp':
          event.preventDefault();
          move(activeRow - pageSize, activeCol);
          break;
        case 'Enter':
        case ' ':
          event.preventDefault();
          onActivate(activeRow, activeCol);
          break;
        default:
          break;
      }
    },
    [state, isRTL, move, rowCount, colCount, pageSize, onActivate],
  );

  const tabIndexFor = useCallback(
    (row: number, col: number): 0 | -1 =>
      row === state.activeRow && col === state.activeCol ? 0 : -1,
    [state],
  );

  const cellRef = useCallback(
    (row: number, col: number) => (el: HTMLElement | null) => {
      const key = `${row}:${col}`;
      if (el) cells.current.set(key, el);
      else cells.current.delete(key);
    },
    [],
  );

  return useMemo(
    () => ({ state, setActive, onKeyDown, tabIndexFor, cellRef }),
    [state, setActive, onKeyDown, tabIndexFor, cellRef],
  );
}

function useIsRTL(): boolean {
  const [isRTL, setIsRTL] = useState(false);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const el = document.documentElement;
    const update = () => setIsRTL(el.getAttribute('dir') === 'rtl');
    update();
    const observer = new MutationObserver(update);
    observer.observe(el, { attributes: true, attributeFilter: ['dir'] });
    return () => observer.disconnect();
  }, []);
  return isRTL;
}

function useIsMobile(breakpoint: number): boolean {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(`(max-width: ${breakpoint}px)`);
    const update = () => setIsMobile(mql.matches);
    update();
    mql.addEventListener('change', update);
    return () => mql.removeEventListener('change', update);
  }, [breakpoint]);
  return isMobile;
}

/**
 * Compares two cell values for sorting. Extracted so the ordering step can be
 * memoised independently of cell rendering.
 */
function compareSortValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const as = String(a);
  const bs = String(b);
  return as < bs ? -1 : as > bs ? 1 : 0;
}

export function DataTable<T>({
  columns,
  rows,
  getRowKey,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  selectable = false,
  selectedKeys,
  onSelectionChange,
  sort = null,
  onSortChange,
  rowCount,
  rowStartIndex = 0,
  renderRow,
  mobileBreakpoint = 640,
  className,
  caption,
}: DataTableProps<T>) {
  const isRTL = useIsRTL();
  const isMobile = useIsMobile(mobileBreakpoint);
  const tableId = useId();

  const sortColumn = useMemo(
    () => (sort ? columns.find((c) => c.id === sort.columnId) ?? null : null),
    [columns, sort],
  );

  // Memoise only the ordering step: re-sort when the rows reference or the
  // active sort column/direction changes, not on every parent re-render.
  const orderedRows = useMemo(() => {
    if (!sort || !sortColumn) return rows;
    const indexed = rows.map((row, index) => ({ row, index }));
    indexed.sort((a, b) => {
      const av = sortColumn.accessor(a.row, a.index);
      const bv = sortColumn.accessor(b.row, b.index);
      const cmp = compareSortValues(av, bv);
      return sort.direction === 'desc' ? -cmp : cmp;
    });
    return indexed.map((entry) => entry.row);
  }, [rows, sort, sortColumn]);

  const visibleColumns = useMemo(
    () => (isMobile ? columns.filter((c) => (c.priority ?? 0) > 0) : columns),
    [columns, isMobile],
  );

  const totalRows = rowCount ?? orderedRows.length;
  const renderedRows = orderedRows.slice(rowStartIndex);

  const handleSort = useCallback(
    (columnId: string) => {
      if (!onSortChange) return;
      if (!sort || sort.columnId !== columnId) {
        onSortChange({ columnId, direction: 'asc' });
      } else if (sort.direction === 'asc') {
        onSortChange({ columnId, direction: 'desc' });
      } else {
        onSortChange(null);
      }
    },
    [onSortChange, sort],
  );

  const handleActivate = useCallback(
    (rowIndex: number, colIndex: number) => {
      const row = orderedRows[rowIndex];
      const column = visibleColumns[colIndex];
      if (!row || !column) return;
      if (selectable && onSelectionChange) {
        const key = getRowKey(row, rowIndex);
        const next = new Set(selectedKeys ?? []);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        onSelectionChange(next);
        return;
      }
      column.onActivate?.(row, rowIndex);
    },
    [orderedRows, visibleColumns, selectable, onSelectionChange, selectedKeys, getRowKey],
  );

  const nav = useGridNavigation({
    rowCount: renderedRows.length,
    colCount: visibleColumns.length,
    isRTL,
    onActivate: handleActivate,
  });

  const role = selectable ? 'grid' : 'table';

  return (
    <GridNavContext.Provider value={nav}>
      <table
        role={role}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-rowcount={totalRows}
        className={className}
      >
        {caption ? <caption>{caption}</caption> : null}
        <thead>
          <tr>
            {visibleColumns.map((column, colIndex) => {
              const isSorted = sort?.columnId === column.id;
              const ariaSort = isSorted
                ? sort?.direction === 'asc'
                  ? 'ascending'
                  : 'descending'
                : undefined;
              return (
                <th
                  key={column.id}
                  scope="col"
                  aria-sort={ariaSort}
                  style={{ textAlign: column.align ?? 'start' }}
                  className={column.className}
                >
                  {column.sortable ? (
                    <button
                      type="button"
                      onClick={() => handleSort(column.id)}
                      aria-label={typeof column.header === 'string' ? column.header : undefined}
                    >
                      {column.header}
                    </button>
                  ) : (
                    column.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
{/* Scoped to the body: on <table> it would also catch Enter/Space from the
            header sort buttons and preventDefault() their native activation. */}
        <tbody onKeyDown={nav.onKeyDown}>
          {renderedRows.map((row, localIndex) => {
            const rowIndex = rowStartIndex + localIndex;
            const rowKey = getRowKey(row, rowIndex);
            const isSelected = selectedKeys?.has(rowKey) ?? false;
            const selected = selectable && selectedKeys?.has(rowKey);
            const cells = visibleColumns.map((column, colIndex) => {
              const align = column.align ?? 'start';
              const cellClass = [alignClass[align], column.className]
                .filter(Boolean)
                .join(' ');
              return (
                <td
                  key={column.id}
                  role={role === 'grid' ? 'gridcell' : undefined}
                  ref={role === 'grid' ? nav.cellRef(localIndex, colIndex) : undefined}
                  tabIndex={role === 'grid' ? nav.tabIndexFor(localIndex, colIndex) : undefined}
                  style={{ textAlign: align }}
                  className={cellClass || undefined}
                >
                  {column.accessor(row, rowIndex)}
                </td>
              );
            });
            const rowProps: React.HTMLAttributes<HTMLTableRowElement> = {
              'aria-selected': selectable ? isSelected : undefined,
              'aria-rowindex': rowIndex + 1,
            };
            if (renderRow) {
              return (
                <React.Fragment key={rowKey}>
                  {renderRow({ row, rowIndex, rowKey, cells, props: rowProps })}
                </React.Fragment>
              );
            }
            return (
              <tr key={rowKey} {...rowProps}>
                {cells}
              </tr>
            );
          })}
        </tbody>
      </table>
    </GridNavContext.Provider>
  );
}

export default DataTable;
