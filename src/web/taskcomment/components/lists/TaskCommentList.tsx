"use client";

import {
  BlockNoteEditorContainer,
  Button,
  CommonDeleter,
  errorToast,
  SectionHeader,
  UserAvatar,
} from "@carlonicora/nextjs-jsonapi/components";
import { useCurrentUserContext, useDateFormatter, useMountedNow } from "@carlonicora/nextjs-jsonapi/contexts";
import { Action } from "@carlonicora/nextjs-jsonapi/core";
import { PencilIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { useTodosEditorProps } from "../../../config/todos.ui.config";
import { useTaskContext } from "../../../task/contexts/TaskContext";
import { TodosModules } from "../../../todos.modules";
import { useTaskCommentContext } from "../../contexts/TaskCommentContext";
import { TaskCommentInterface } from "../../data/TaskCommentInterface";
import { TaskCommentService } from "../../data/TaskCommentService";

/** The comment's age ("2 hours ago"). A leaf: the formatter may suspend, and the text renders only after mount,
 *  so the clock is never read during render. */
function CommentAge({ date }: { date: Date }) {
  const { relative } = useDateFormatter();
  const now = useMountedNow();
  return <>{now ? relative(date, { now }) : ""}</>;
}

export function TaskCommentList() {
  const { task, comments, updateComment, removeComment } = useTaskCommentContext();
  const { scope } = useTaskContext();
  const { currentUser, hasPermissionToModule } = useCurrentUserContext();
  const t = useTranslations();
  // A hook of the app (the display needs its mention name resolver too): called before the permission return.
  const editorProps = useTodosEditorProps({ task, scope });
  const bottomRef = useRef<HTMLDivElement>(null);
  const firstLoad = useRef(true);
  const prevCommentCount = useRef<number>(comments.length);

  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [draft, setDraft] = useState<any>(undefined);
  const [draftEmpty, setDraftEmpty] = useState<boolean>(false);

  useEffect(() => {
    if (comments.length === 0) return;

    if (firstLoad.current) {
      firstLoad.current = false;
      prevCommentCount.current = comments.length;
      return;
    }

    if (comments.length > prevCommentCount.current) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }

    prevCommentCount.current = comments.length;
  }, [comments]);

  if (!hasPermissionToModule({ module: TodosModules.TaskComment, action: Action.Read })) return null;

  const canUpdate = hasPermissionToModule({ module: TodosModules.TaskComment, action: Action.Update });
  const canDelete = hasPermissionToModule({ module: TodosModules.TaskComment, action: Action.Delete });

  const startEditing = (comment: TaskCommentInterface) => {
    setDraft(comment.content);
    setDraftEmpty(false);
    setEditingId(comment.id);
  };

  const stopEditing = () => {
    setEditingId(undefined);
    setDraft(undefined);
  };

  const saveEdit = async (comment: TaskCommentInterface) => {
    // PUT names the comment's task; comments are only listed inside a task's editor.
    if (!task) return;
    try {
      const saved = await TaskCommentService.update({ id: comment.id, content: draft, taskId: task.id });
      updateComment(saved);
      stopEditing();
    } catch (error) {
      errorToast({ title: t("taskcomment.errors.save"), error });
    }
  };

  return (
    <div className="border-primary my-2 flex w-full flex-col gap-y-2 border-t pt-4">
      <div className="flex w-full items-center justify-between gap-x-2 ps-2">
        <SectionHeader level={3}>{t(`entities.taskcomments`, { count: comments.length })}</SectionHeader>
      </div>
      {comments.map((comment: TaskCommentInterface) => {
        const isAuthor = !!comment.owner && comment.owner.id === currentUser?.id;
        const isEditing = editingId === comment.id;

        return (
          <div className="flex w-full flex-col" key={comment.id} data-testid={`task-comment-${comment.id}`}>
            <div className="flex w-full items-center justify-between gap-x-2 ps-2">
              {comment.owner && <UserAvatar user={comment.owner} showLink={false} />}
              <span className="flex w-full items-center text-sm font-semibold">{comment.owner?.name ?? ""}</span>
              <span className="text-muted-foreground text-xs pe-2 whitespace-nowrap">
                <CommentAge date={comment.createdAt} />
              </span>
              {isAuthor && canUpdate && !isEditing && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  data-testid="task-comment-edit"
                  aria-label={t("taskcomment.buttons.edit")}
                  onClick={() => startEditing(comment)}
                >
                  <PencilIcon />
                </Button>
              )}
              {isAuthor && canDelete && (
                <CommonDeleter
                  testId="task-comment-delete"
                  title={t("taskcomment.delete.title")}
                  subtitle={t("taskcomment.delete.subtitle")}
                  description={
                    <div className="text-destructive p-4 text-sm">{t("taskcomment.delete.description")}</div>
                  }
                  deleteFunction={() => TaskCommentService.delete({ id: comment.id })}
                  onSuccess={() => removeComment(comment.id)}
                />
              )}
            </div>
            <div className="flex w-full flex-col ps-10">
              {isEditing ? (
                <div className="flex flex-col gap-y-2">
                  <div data-testid="task-comment-edit-input">
                    <BlockNoteEditorContainer
                      key={`${comment.id}-edit`}
                      id={comment.id}
                      type="taskcomment"
                      initialContent={comment.content}
                      onChange={(content: any, isEmpty: boolean) => {
                        setDraft(content);
                        setDraftEmpty(isEmpty);
                      }}
                      size="sm"
                      {...editorProps}
                    />
                  </div>
                  <div className="flex justify-end gap-x-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      data-testid="task-comment-cancel"
                      onClick={stopEditing}
                    >
                      {t("taskcomment.buttons.cancel")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      data-testid="task-comment-edit-save"
                      disabled={draftEmpty}
                      onClick={() => saveEdit(comment)}
                    >
                      {t("taskcomment.buttons.save")}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="group relative flex flex-col">
                  <BlockNoteEditorContainer
                    id={comment.id}
                    type="taskcomment"
                    initialContent={comment.content}
                    size="sm"
                    {...editorProps}
                  />
                </div>
              )}
            </div>
          </div>
        );
      })}
      <div ref={bottomRef} />
    </div>
  );
}
