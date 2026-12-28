import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TaskListFilters } from "./TaskListFilters";

function makeData() {
  return {
    addAdditionalParameter: vi.fn(),
    removeAdditionalParameter: vi.fn(),
  };
}

describe("TaskListFilters", () => {
  it("turning Overdue on sets completedFilter=overdue and reports true", () => {
    const data = makeData();
    const onOverdueChange = vi.fn();
    render(<TaskListFilters data={data as any} overdue={false} onOverdueChange={onOverdueChange} />);

    fireEvent.click(screen.getByTestId("task-filter-overdue"));

    expect(data.addAdditionalParameter).toHaveBeenCalledWith("completedFilter", "overdue");
    expect(onOverdueChange).toHaveBeenCalledWith(true);
  });

  it("turning Overdue off removes the parameter and reports false", () => {
    const data = makeData();
    const onOverdueChange = vi.fn();
    render(<TaskListFilters data={data as any} overdue={true} onOverdueChange={onOverdueChange} />);

    fireEvent.click(screen.getByTestId("task-filter-overdue"));

    expect(data.removeAdditionalParameter).toHaveBeenCalledWith("completedFilter");
    expect(onOverdueChange).toHaveBeenCalledWith(false);
  });

  it("turning Completed on while Overdue is on switches Overdue off in one request", () => {
    const data = makeData();
    const onOverdueChange = vi.fn();
    render(<TaskListFilters data={data as any} overdue={true} onOverdueChange={onOverdueChange} />);

    fireEvent.click(screen.getByTestId("task-filter-completed"));

    expect(onOverdueChange).toHaveBeenCalledWith(false);
    expect(data.addAdditionalParameter).toHaveBeenCalledTimes(1);
    expect(data.addAdditionalParameter).toHaveBeenCalledWith("completedFilter", "completed");
    expect(data.removeAdditionalParameter).not.toHaveBeenCalled();
  });

  it("turning Overdue on while Completed is on switches Completed off", () => {
    const data = makeData();
    const onOverdueChange = vi.fn();
    render(<TaskListFilters data={data as any} overdue={false} onOverdueChange={onOverdueChange} />);

    fireEvent.click(screen.getByTestId("task-filter-completed"));
    expect(screen.getByTestId("task-filter-completed").getAttribute("aria-checked")).toBe("true");

    fireEvent.click(screen.getByTestId("task-filter-overdue"));

    expect(screen.getByTestId("task-filter-completed").getAttribute("aria-checked")).toBe("false");
    expect(data.addAdditionalParameter).toHaveBeenLastCalledWith("completedFilter", "overdue");
  });

  it("shows the overdue switch checked when overdue is true", () => {
    render(<TaskListFilters data={makeData() as any} overdue={true} onOverdueChange={vi.fn()} />);

    expect(screen.getByTestId("task-filter-overdue").getAttribute("aria-checked")).toBe("true");
  });

  it("clicking a switch's label text toggles the switch", () => {
    const data = makeData();
    render(<TaskListFilters data={data as any} overdue={false} onOverdueChange={vi.fn()} />);

    const label = screen.getByText("task.filter.completed");
    expect(label.tagName).toBe("LABEL");
    expect(label.className).toBe("text-muted-foreground cursor-pointer text-xs");
    fireEvent.click(label);

    expect(screen.getByTestId("task-filter-completed").getAttribute("aria-checked")).toBe("true");
    expect(data.addAdditionalParameter).toHaveBeenCalledWith("completedFilter", "completed");
  });

  it.each(["task-filter-completed", "task-filter-overdue"])("the row of %s is 44 px tall on phones", (testId) => {
    render(<TaskListFilters data={makeData() as any} overdue={false} onOverdueChange={vi.fn()} />);

    expect(screen.getByTestId(testId).parentElement?.className.split(" ")).toContain("max-md:min-h-[44px]");
  });

  it("the selected-priority count is a Badge", async () => {
    render(<TaskListFilters data={makeData() as any} overdue={false} onOverdueChange={vi.fn()} />);

    fireEvent.click(screen.getByTestId("task-filter-priority"));
    const [high] = await screen.findAllByRole("checkbox");
    fireEvent.click(high);

    const count = screen.getByTestId("task-filter-priority-count");
    expect(count.textContent).toBe("1");
    expect(count.getAttribute("data-slot")).toBe("badge");
  });

  it("the priority menu items are UI chrome text (05-typography role 8)", async () => {
    render(<TaskListFilters data={makeData() as any} overdue={false} onOverdueChange={vi.fn()} />);

    fireEvent.click(screen.getByTestId("task-filter-priority"));
    const checkboxes = await screen.findAllByRole("checkbox");

    for (const checkbox of checkboxes) {
      const text = checkbox.closest("label")?.querySelector("span:last-child") as HTMLElement;
      expect(text.className).toBe("text-xs");
    }
  });

  it("the priority filter trigger carries its test id", () => {
    render(<TaskListFilters data={makeData() as any} overdue={false} onOverdueChange={vi.fn()} />);

    expect(screen.getByTestId("task-filter-priority")).toBeInTheDocument();
  });
});
