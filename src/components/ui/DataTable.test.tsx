import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DataTable, type ColumnDef, type DataTableProps, type SortDirection } from "./DataTable";

type Row = { id: string; name: string; count: number };
const rows: Row[] = [
  { id: "a", name: "Alpha", count: 2 },
  { id: "b", name: "Beta", count: 1 },
];
const columns: ColumnDef<Row>[] = [
  { id: "name", header: "Name", sortable: true, accessor: (r) => r.name },
  { id: "count", header: "Count", accessor: (r) => r.count },
];

type HarnessProps = Pick<DataTableProps<Row>, "selectable" | "onSelectionChange">;

function Harness(props: HarnessProps) {
  const [sort, setSort] = useState<{ columnId: string; direction: SortDirection } | null>(null);
  return (
    <DataTable
      aria-label="Rows"
      columns={columns}
      rows={rows}
      getRowKey={(r) => r.id}
      sort={sort}
      onSortChange={setSort}
      {...props}
    />
  );
}

describe("ui/DataTable sortable headers", () => {
  it.each([false, true])("sorts from the keyboard with Enter and Space (selectable: %s)", async (selectable) => {
    const user = userEvent.setup();
    const onSelectionChange = vi.fn();
    render(<Harness selectable={selectable} onSelectionChange={onSelectionChange} />);
    const header = screen.getByRole("columnheader", { name: "Name" });
    expect(header).toHaveAttribute("aria-sort", "none");

    await user.tab();
    expect(screen.getByRole("button", { name: "Name" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(header).toHaveAttribute("aria-sort", "ascending");
    await user.keyboard(" ");
    expect(header).toHaveAttribute("aria-sort", "descending");
    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  it("gives non-sortable headers no aria-sort and no tab stop", () => {
    render(<Harness />);
    const header = screen.getByRole("columnheader", { name: "Count" });
    expect(header).not.toHaveAttribute("aria-sort");
    expect(header).not.toHaveAttribute("tabindex");
    expect(header.querySelector("button")).toBeNull();
  });

  it("keeps grid keyboard navigation and selection in the body", async () => {
    const user = userEvent.setup();
    const onSelectionChange = vi.fn();
    render(<Harness selectable onSelectionChange={onSelectionChange} />);
    const cells = screen.getAllByRole("gridcell");
    cells[0]!.focus();
    await user.keyboard("{ArrowDown}");
    expect(cells[2]).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onSelectionChange).toHaveBeenCalledWith(new Set(["b"]));
  });
});
