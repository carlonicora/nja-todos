"use client";

import { BlockNoteEditorContainer, Button, errorToast, Form, UserAvatar } from "@carlonicora/nextjs-jsonapi/components";
import { useCurrentUserContext } from "@carlonicora/nextjs-jsonapi/contexts";
import { Action } from "@carlonicora/nextjs-jsonapi/core";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { SubmitHandler, useForm } from "react-hook-form";
import { v4 } from "uuid";
import { z } from "zod";
import { useTodosEditorProps } from "../../../config/todos.ui.config";
import { useTaskContext } from "../../../task/contexts/TaskContext";
import { TodosModules } from "../../../todos.modules";
import { useTaskCommentContext } from "../../contexts/TaskCommentContext";
import { TaskCommentInput } from "../../data/TaskCommentInterface";
import { TaskCommentService } from "../../data/TaskCommentService";

export function TaskCommentEditor() {
  const { currentUser, hasPermissionToModule } = useCurrentUserContext();
  const { task, addComment } = useTaskCommentContext();
  const { scope } = useTaskContext();
  const t = useTranslations();
  // A hook of the app: called on every render, before any early return.
  const editorProps = useTodosEditorProps({ task, scope });
  const [editorKey, setEditorKey] = useState<string>(v4());
  const [hasContent, setHasContent] = useState<boolean>(false);

  const formSchema = z.object({
    id: z.uuidv4(),
    // The value is a blocks array (06-blocknote "Editing — inside a form"), so it is never string-validated.
    content: z.any(),
  });

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      id: v4(),
      content: [],
    },
  });

  if (!currentUser || !task || !hasPermissionToModule({ module: TodosModules.TaskComment, action: Action.Create }))
    return null;

  const resetForm = () => {
    form.reset({
      id: v4(),
      content: [],
    });
    setEditorKey(v4());
  };

  // The form holds the blocks; emptiness comes from the editor, never from inspecting them.
  const onChange = async (content: any, isEmpty: boolean) => {
    form.setValue("content", content, { shouldDirty: !isEmpty });
    setHasContent(!isEmpty);
  };

  const onSubmit: SubmitHandler<z.infer<typeof formSchema>> = async (values: z.infer<typeof formSchema>) => {
    // An empty comment is never sent, even if the submit is reached without the (disabled) button.
    if (!hasContent) return;
    const payload: TaskCommentInput = {
      id: values.id,
      taskId: task.id,
      content: values.content,
    };

    try {
      const updatedTaskComment = await TaskCommentService.create(payload);
      addComment(updatedTaskComment);
      resetForm();
    } catch (error) {
      errorToast({ title: t(`taskcomment.errors.save`), error });
    }
    setHasContent(false);
  };

  const handleSubmit = () => {
    form.handleSubmit(onSubmit)();
  };

  return (
    <Form {...form}>
      <div className="flex w-full flex-row justify-between gap-x-2">
        <UserAvatar user={currentUser} showLink={false} />
        <div data-testid="task-comment-input" className="text-foreground flex w-full flex-col gap-y-2 rounded border">
          <div className="group relative flex flex-col">
            <BlockNoteEditorContainer
              key={editorKey}
              id={form.getValues("id")}
              type="taskcomment"
              placeholder={t("taskcomment.placeholder")}
              onChange={onChange}
              size="sm"
              className="min-h-8 group-focus-within:min-h-32"
              {...editorProps}
            />

            <div
              className={`pointer-events-none absolute end-2 bottom-2 opacity-0 transition-opacity duration-150 group-focus-within:pointer-events-auto group-focus-within:opacity-100 ${hasContent ? "pointer-events-auto opacity-100" : ""}`}
            >
              <Button
                data-testid="task-comment-submit"
                disabled={!hasContent}
                size="sm"
                onClick={(e) => {
                  e.preventDefault();
                  handleSubmit();
                }}
              >
                {t(`taskcomment.buttons.comment`)}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </Form>
  );
}
