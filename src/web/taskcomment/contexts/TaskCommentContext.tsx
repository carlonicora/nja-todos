"use client";

import { errorToast } from "@carlonicora/nextjs-jsonapi/components";
import { useTranslations } from "next-intl";
import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { TaskInterface } from "../../task/data/TaskInterface";
import { TaskCommentInterface } from "../data/TaskCommentInterface";
import { TaskCommentService } from "../data/TaskCommentService";

interface TaskCommentContextType {
  task?: TaskInterface;
  comments: TaskCommentInterface[];
  setComments: (comments: TaskCommentInterface[]) => void;
  addComment: (comment: TaskCommentInterface) => void;
  updateComment: (comment: TaskCommentInterface) => void;
  removeComment: (id: string) => void;
}

const TaskCommentContext = createContext<TaskCommentContextType | undefined>(undefined);

type TaskCommentProviderProps = {
  task?: TaskInterface;
  /** Whether the editor showing the comments is open: each opening reads the comments again, so a comment
   *  added by someone else shows the next time the editor opens. Left out, the provider counts as open. */
  open?: boolean;
  children: ReactNode;
};

export function TaskCommentProvider({ task, open = true, children }: TaskCommentProviderProps) {
  const t = useTranslations();
  const [comments, setComments] = useState<TaskCommentInterface[]>([]);

  // Keyed on the task id and the opening, never on the task object: an autosave pushes a new task object
  // with the same id, which must not refetch.
  useEffect(() => {
    if (!task || !open) return;
    let cancelled = false;
    TaskCommentService.findMany({ taskId: task.id, fetchAll: true })
      .then((loaded) => {
        if (!cancelled) setComments(loaded);
      })
      .catch((error) => {
        if (!cancelled) errorToast({ title: t("task.errors.load"), error });
      });
    return () => {
      cancelled = true;
    };
  }, [task?.id, open]);

  const addComment = (comment: TaskCommentInterface) => {
    setComments((prev) => [...prev, comment]);
  };

  const updateComment = (comment: TaskCommentInterface) => {
    setComments((prev) => prev.map((existing) => (existing.id === comment.id ? comment : existing)));
  };

  const removeComment = (id: string) => {
    setComments((prev) => prev.filter((existing) => existing.id !== id));
  };

  return (
    <TaskCommentContext.Provider
      value={{
        task: task,
        comments: comments,
        setComments: setComments,
        addComment: addComment,
        updateComment: updateComment,
        removeComment: removeComment,
      }}
    >
      {children}
    </TaskCommentContext.Provider>
  );
}

export function useTaskCommentContext(): TaskCommentContextType {
  const context = useContext(TaskCommentContext);
  if (context === undefined) {
    throw new Error("useTaskCommentContext must be used within a TaskCommentProvider");
  }
  return context;
}
