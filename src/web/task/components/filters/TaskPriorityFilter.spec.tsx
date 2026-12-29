import type { DataListRetriever } from "@carlonicora/nextjs-jsonapi/client";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { TaskInterface } from "../../data/TaskInterface";
import { TaskPriorityFilter } from "./TaskPriorityFilter";

function makeData() {
  const addAdditionalParameter = vi.fn();
  const removeAdditionalParameter = vi.fn();
  const data = { addAdditionalParameter, removeAdditionalParameter } as unknown as DataListRetriever<TaskInterface>;
  return { data, addAdditionalParameter, removeAdditionalParameter };
}

const openMenu = async () => {
  fireEvent.click(screen.getByTestId("task-filter-priority"));
  await screen.findAllByRole("checkbox");
};

/** The test translator returns the key, so the three boxes are told apart by their order: high, medium, low. */
const box = (priority: "high" | "medium" | "low") =>
  screen.getAllByRole("checkbox")[["high", "medium", "low"].indexOf(priority)];

const ticked = () => screen.getAllByRole("checkbox").map((element) => element.getAttribute("aria-checked"));

describe("TaskPriorityFilter", () => {
  it("ticking and unticking priorities sets and removes filterPriority", async () => {
    const { data, addAdditionalParameter, removeAdditionalParameter } = makeData();
    render(<TaskPriorityFilter data={data} />);
    await openMenu();

    fireEvent.click(box("high"));
    expect(addAdditionalParameter).toHaveBeenLastCalledWith("filterPriority", "high");

    fireEvent.click(box("low"));
    expect(addAdditionalParameter).toHaveBeenLastCalledWith("filterPriority", "high,low");
    expect(screen.getByTestId("task-filter-priority-count").textContent).toBe("2");
    expect(removeAdditionalParameter).not.toHaveBeenCalled();

    fireEvent.click(box("high"));
    expect(addAdditionalParameter).toHaveBeenLastCalledWith("filterPriority", "low");
    fireEvent.click(box("low"));

    expect(removeAdditionalParameter).toHaveBeenCalledTimes(1);
    expect(removeAdditionalParameter).toHaveBeenCalledWith("filterPriority");
    expect(screen.queryByTestId("task-filter-priority-count")).not.toBeInTheDocument();
  });

  it("Clear filters removes the parameter and unticks every box", async () => {
    const { data, removeAdditionalParameter } = makeData();
    render(<TaskPriorityFilter data={data} />);
    await openMenu();
    fireEvent.click(box("high"));

    fireEvent.click(screen.getByText("task.filter.clear"));

    expect(removeAdditionalParameter).toHaveBeenCalledWith("filterPriority");
    expect(ticked()).toEqual(["false", "false", "false"]);
  });

  it("shows its text by default", () => {
    render(<TaskPriorityFilter data={makeData().data} />);

    expect(screen.getByTestId("task-filter-priority").textContent).toBe("task.filter.priority");
  });

  it("iconOnly: no text, the name is the aria-label, and the count still shows", () => {
    const { data } = makeData();
    const { rerender } = render(<TaskPriorityFilter data={data} iconOnly />);

    const trigger = screen.getByTestId("task-filter-priority");
    expect(trigger.textContent).toBe("");
    expect(trigger.getAttribute("aria-label")).toBe("task.filter.priority");

    rerender(<TaskPriorityFilter data={data} iconOnly value="high" />);

    expect(trigger).toContainElement(screen.getByTestId("task-filter-priority-count"));
    expect(trigger.textContent).toBe("1");
  });

  it("value: the ticked boxes come from it, and an empty or withdrawn value ticks none", async () => {
    const { data } = makeData();
    const { rerender } = render(<TaskPriorityFilter data={data} value="high,low" />);
    await openMenu();

    expect(ticked()).toEqual(["true", "false", "true"]);
    expect(screen.getByTestId("task-filter-priority-count").textContent).toBe("2");

    rerender(<TaskPriorityFilter data={data} value="" />);
    expect(ticked()).toEqual(["false", "false", "false"]);

    rerender(<TaskPriorityFilter data={data} value="high,low" />);
    rerender(<TaskPriorityFilter data={data} value={undefined} />);
    expect(ticked()).toEqual(["false", "false", "false"]);
    expect(screen.queryByTestId("task-filter-priority-count")).not.toBeInTheDocument();
  });

  it("value: a tick is computed from it, not from the component's own state", async () => {
    const { data, addAdditionalParameter, removeAdditionalParameter } = makeData();
    const { rerender } = render(<TaskPriorityFilter data={data} value="high" />);
    await openMenu();

    fireEvent.click(box("low"));
    expect(addAdditionalParameter).toHaveBeenLastCalledWith("filterPriority", "high,low");

    // The owner put the filter back (a failed load): the next tick starts from what it shows.
    rerender(<TaskPriorityFilter data={data} value="medium" />);
    fireEvent.click(box("medium"));
    expect(removeAdditionalParameter).toHaveBeenCalledWith("filterPriority");
  });
});
