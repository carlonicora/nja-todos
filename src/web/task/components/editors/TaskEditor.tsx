"use client";

import { useDebounce } from "@carlonicora/nextjs-jsonapi/client";
import {
  BlockNoteEditorContainer,
  Button,
  EditorSheet,
  errorToast,
  FormDate,
  FormDateTime,
  FormFieldWrapper,
  FormInput,
  FormSelect,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  UserSelector,
} from "@carlonicora/nextjs-jsonapi/components";
import { useCurrentUserContext } from "@carlonicora/nextjs-jsonapi/contexts";
import {
  Action,
  cn,
  entityObjectSchema,
  showToast,
  UserInterface,
  userObjectSchema,
} from "@carlonicora/nextjs-jsonapi/core";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckIcon, LinkIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { v4 } from "uuid";
import { z } from "zod";
import type { TaskPriority } from "../../../../shared/task.priority";
import { getLinkedLabel, getTodosConfig, TodosWebRelationshipConfig } from "../../../config/todos.config";
import { getTodosUiConfig, TaskLinkValue, useTodosEditorProps } from "../../../config/todos.ui.config";
import { TaskCommentEditor } from "../../../taskcomment/components/forms/TaskCommentEditor";
import { TaskCommentList } from "../../../taskcomment/components/lists/TaskCommentList";
import { TaskCommentProvider } from "../../../taskcomment/contexts/TaskCommentContext";
import { TodosModules } from "../../../todos.modules";
import { isNotFoundError, isTaskGoneError } from "../../../utils/isNotFoundError";
import { useTaskContext } from "../../contexts/TaskContext";
import { TaskInterface } from "../../data/TaskInterface";
import { TaskService } from "../../data/TaskService";
import { getTaskPrioritiesSelectOptions } from "../../lib/task.priority.options";
import { dueDateAsLocal } from "../../utils/dueDate";
import { getEisenhowerQuadrant } from "../../utils/getEisenhowerQuadrant";
import { changeSlot, slotOf, TaskSlot } from "../../utils/taskSlot";
import { EisenhowerIcon } from "../EisenhowerIcon";
import { TaskDeleter } from "../forms/TaskDeleter";

type EntityValue = { id: string; name?: string };
type RelatedValues = Record<string, EntityValue | EntityValue[] | undefined>;

type TaskEditorProps = {
  extraTabs?: Array<{ key: string; label: string; content: (task: TaskInterface) => ReactNode }>;
  /** Links a new task starts with, by relationship key. Unlike the scope, their selectors stay shown and editable. */
  newTaskLinks?: Record<string, EntityValue>;
};

/** The ids the API expects for every link the editor can write. The scope's and the immutable links are
 *  always included with their current value: the route removes what is left out. */
function toRelatedIds(
  relationships: TodosWebRelationshipConfig[],
  related: RelatedValues | undefined,
): Record<string, string | string[] | undefined> {
  const response: Record<string, string | string[] | undefined> = {};
  for (const relationship of relationships) {
    const value = related?.[relationship.key];
    if (relationship.cardinality === "many")
      response[relationship.key] = ((value as EntityValue[]) ?? []).map((e) => e.id);
    else response[relationship.key] = (value as EntityValue | undefined)?.id;
  }
  return response;
}

export function TaskEditor({ extraTabs, newTaskLinks }: TaskEditorProps) {
  const { task, scope, newTaskDefaults, setCurrentTask, taskEditorShown, setTaskEditorShown, hideTaskEditor } =
    useTaskContext();
  const { currentUser, hasPermissionToModule } = useCurrentUserContext();
  const t = useTranslations();
  // A hook of the app: called on every render, unconditionally.
  const editorProps = useTodosEditorProps({ task, scope });

  const config = getTodosConfig();
  const relationships = config.relationships.filter((relationship) => !relationship.readOnly);
  const { linkPicker: LinkPicker, selectors = {} } = getTodosUiConfig();

  // A new task is always editable (its creation is checked by the API); a saved one needs Update on it.
  const canEdit = !task || hasPermissionToModule({ module: TodosModules.Task, action: Action.Update, data: task });

  const taskPriority = getTaskPrioritiesSelectOptions((key, values) => t(key, values as any));

  const [isContentEmpty, setIsContentEmpty] = useState<boolean>(
    !task?.content || (Array.isArray(task.content) && task.content.length === 0),
  );

  /** One link of a saved task, as the form holds it. */
  const linkValueOf = (saved: TaskInterface, relationship: TodosWebRelationshipConfig) => {
    const toValue = (entity: any) => ({ id: entity.id, name: getLinkedLabel(relationship, entity) });
    if (relationship.cardinality === "many") return saved.relatedMany(relationship.key).map(toValue);
    const entity = saved.related(relationship.key);
    return entity ? toValue(entity) : undefined;
  };

  const defaultValues = useMemo(() => {
    const related: RelatedValues = {};
    for (const relationship of relationships) {
      const key = relationship.key;
      if (task) {
        related[key] = linkValueOf(task, relationship);
      } else if (scope?.key === key) {
        const value = { id: scope.id, name: "" };
        related[key] = relationship.cardinality === "many" ? [value] : value;
      } else if (newTaskLinks?.[key]) {
        const value = newTaskLinks[key];
        related[key] = relationship.cardinality === "many" ? [value] : value;
      } else {
        related[key] = relationship.cardinality === "many" ? [] : undefined;
      }
    }

    const toUser = (user: UserInterface) => ({ id: user.id, name: user.name, avatar: user.avatar });

    return {
      id: task?.id ?? v4(),
      name: task?.name || "",
      completed: task?.completed || false,
      // The picker works in local time: hand it the due date's own calendar day at local midnight.
      dueDate: task?.dueDate ? dueDateAsLocal(task.dueDate) : newTaskDefaults?.dueDate,
      startsAt: task?.startsAt,
      endsAt: task?.endsAt,
      priority: task?.priority ?? undefined,
      content: task?.content ?? [],
      assignee: task
        ? task.assignee
          ? toUser(task.assignee)
          : undefined
        : currentUser
          ? toUser(currentUser)
          : undefined,
      related: related,
    };
  }, [task, currentUser, scope, newTaskLinks, newTaskDefaults]);

  const relatedSchema: Record<string, z.ZodTypeAny> = {};
  for (const relationship of relationships) {
    if (relationship.cardinality === "many") relatedSchema[relationship.key] = z.array(entityObjectSchema);
    else if (relationship.required)
      relatedSchema[relationship.key] = entityObjectSchema.optional().refine((value) => value !== undefined, {
        message: t("task.fields.related.required"),
      });
    else relatedSchema[relationship.key] = entityObjectSchema.optional();
  }

  // `FormDateTime` writes "" when it is cleared: any empty value is no date. The parameter's type gives the
  // form its field type.
  const slotDateSchema = z.preprocess((value: Date | undefined) => value || undefined, z.date().optional());

  const formSchema = z.object({
    id: z.uuidv4(),
    name: z.string().min(1, { message: t(`task.fields.name.error`) }),
    assignee: userObjectSchema.optional(),
    dueDate: z.date().optional(),
    startsAt: slotDateSchema,
    endsAt: slotDateSchema,
    priority: z.string().optional(),
    completed: z.boolean(),
    content: z.any().optional(),
    related: z.object(relatedSchema),
  });

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: defaultValues,
  });

  // The slot the two fields show. Kept here because `FormDateTime` writes a new value into the form before it
  // calls `onChange`: read from the form, the previous pair would already be changed.
  const slotRef = useRef<TaskSlot>(slotOf(task ?? {}));
  const [endError, setEndError] = useState<boolean>(false);

  // Re-seed only when the edited task changes identity or the editor opens (a new task has no id), never on
  // every task change, so typing is never clobbered by an autosave pushing the task back.
  useEffect(() => {
    // Each opening is a new task with its own id: the default values can be those of the task created before it.
    form.reset({ ...defaultValues, id: task?.id ?? v4() });
    slotRef.current = slotOf(defaultValues);
    setEndError(false);
    setIsContentEmpty(!task?.content || (Array.isArray(task.content) && task.content.length === 0));
  }, [task?.id, taskEditorShown]);

  const pending = useRef<{ name?: string; content?: unknown }>({});

  // The task the editor shows now: a save can resolve after the editor moved on to another one.
  const shownTaskId = useRef(task?.id);
  shownTaskId.current = task?.id;

  const closeLostTask = () => {
    if (shownTaskId.current !== task?.id) return;
    save.cancel();
    pending.current = {};
    hideTaskEditor();
  };

  // A save answers undefined when the user can no longer see the task: the editor closes, with no message.
  const applySaved = (updated?: TaskInterface) => {
    if (updated) setCurrentTask(updated);
    else closeLostTask();
  };

  // Only a task that is gone (404) closes the editor; any other failure keeps it open with the typed values.
  const handleSaveError = (error: unknown) => {
    errorToast({ title: t("task.errors.save"), error });
    if (isTaskGoneError(error)) closeLostTask();
  };

  /** The field saves that have not answered yet. Closing waits for them, so the view behind reads what they wrote. */
  const runningSaves = useRef(new Set<Promise<unknown>>());
  const tracked = <T,>(running: Promise<T>): Promise<T> => {
    runningSaves.current.add(running);
    const forget = () => void runningSaves.current.delete(running);
    running.then(forget, forget);
    return running;
  };

  const flush = async () => {
    const changes = pending.current;
    pending.current = {};
    if (!task || (changes.name === undefined && changes.content === undefined)) return;
    try {
      const updated = await tracked(TaskService.patch({ id: task.id, ...changes }));
      // Only a name change goes back into the context, so the notes editor is never re-seeded while typing.
      if (!updated || changes.name !== undefined) applySaved(updated);
    } catch (error) {
      handleSaveError(error);
    }
  };

  const save = useDebounce(flush, 500);

  const onNameChange = async (value: string | number) => {
    if (!task || !canEdit) return;
    const name = String(value);
    // An emptied name is never queued: the task keeps its last saved name.
    if (name.trim() !== "") pending.current.name = name;
    else delete pending.current.name;
    save();
  };

  const onContentChange = canEdit
    ? (content: any, isEmpty: boolean) => {
        if (!task) {
          form.setValue("content", content, { shouldDirty: !isEmpty });
          setIsContentEmpty(isEmpty);
          return;
        }
        pending.current.content = content;
        save();
      }
    : undefined;

  const updateDueDate = async (date?: Date) => {
    if (!task || !canEdit) return;
    try {
      applySaved(await tracked(TaskService.patch({ id: task.id, dueDate: date ?? null })));
    } catch (error) {
      handleSaveError(error);
    }
  };

  const updateSlot = (field: "startsAt" | "endsAt") => async (value?: Date) => {
    if (!canEdit) return;
    const { slot, endError: hasEndError } = changeSlot({
      previous: slotRef.current,
      field,
      value,
      endInError: endError,
    });
    slotRef.current = slot;
    // A cleared field empties itself after this handler.
    if (value || field !== "startsAt") form.setValue("startsAt", slot.startsAt);
    if (value || field !== "endsAt") form.setValue("endsAt", slot.endsAt);
    setEndError(hasEndError);
    if (hasEndError) form.setError("endsAt", { message: t("task.fields.ends_at.error") });
    else form.clearErrors("endsAt");

    if (!task || hasEndError) return;
    try {
      applySaved(
        await tracked(TaskService.patch({ id: task.id, startsAt: slot.startsAt ?? null, endsAt: slot.endsAt ?? null })),
      );
    } catch (error) {
      handleSaveError(error);
    }
  };

  const updatePriority = async (value: string | null) => {
    if (!task || !canEdit) return;
    try {
      // An empty or null value clears it: Base UI Select can emit null.
      applySaved(await tracked(TaskService.patch({ id: task.id, priority: (value || null) as TaskPriority | null })));
    } catch (error) {
      handleSaveError(error);
    }
  };

  const updateAssignee = async (user?: UserInterface) => {
    if (!task || !canEdit) return;
    try {
      if (user) {
        applySaved(await tracked(TaskService.changeAssignee({ taskId: task.id, assigneeId: user.id })));
        return;
      }
      await tracked(TaskService.clearAssignee({ taskId: task.id }));
      // Clearing answers with no task: read it again. "Not found" means the user could see it only as assignee.
      applySaved(
        await TaskService.findOne({ id: task.id }).catch((error: unknown) => {
          if (isNotFoundError(error)) return undefined;
          throw error;
        }),
      );
    } catch (error) {
      handleSaveError(error);
    }
  };

  const toggleCompleted = async () => {
    if (!task || !canEdit) return;
    try {
      applySaved(await tracked(TaskService.toggleComplete({ taskId: task.id, completed: !task.completed })));
    } catch (error) {
      handleSaveError(error);
    }
  };

  const onRelatedChange = async () => {
    if (!task || !canEdit) return;
    try {
      applySaved(
        await tracked(
          TaskService.patchRelationships({
            id: task.id,
            related: toRelatedIds(relationships, form.getValues("related") as RelatedValues),
          }),
        ),
      );
    } catch (error) {
      if (isTaskGoneError(error)) await handleLinkNotFound(error);
      else handleSaveError(error);
    }
  };

  // "Not found" on a link save is either the task or the record just chosen, deleted or hidden meanwhile.
  // Reading the task tells them apart: while it is there, the editor stays open with the links as stored.
  const handleLinkNotFound = async (error: unknown) => {
    if (!task) return;
    let stored: TaskInterface;
    try {
      stored = await TaskService.findOne({ id: task.id });
    } catch (readError) {
      handleSaveError(isNotFoundError(readError) ? error : readError);
      return;
    }
    errorToast({ title: t("task.errors.save"), error });
    if (shownTaskId.current !== task.id) return;
    setCurrentTask(stored);
    form.setValue(
      "related",
      Object.fromEntries(
        relationships.map((relationship) => [relationship.key, linkValueOf(stored, relationship)]),
      ) as any,
    );
  };

  // The app may have no page for a task (no taskPath, or none for this task): then there is no link to copy.
  const taskLink = task ? config.taskPath?.(task) : undefined;

  const copyLink = () => {
    if (!taskLink) return;
    // `navigator.clipboard` is undefined on any non-secure origin: guard it instead of throwing on click.
    if (!navigator.clipboard) {
      errorToast({ title: t("task.errors.copy_link"), error: new Error("Clipboard API unavailable") });
      return;
    }
    navigator.clipboard.writeText(`${window.location.origin}${taskLink}`).catch((error) => {
      errorToast({ title: t("task.errors.copy_link"), error });
    });
  };

  const onSubmit = async (values: z.infer<typeof formSchema>): Promise<void> => {
    if (task) return;
    const created = await TaskService.create({
      id: values.id,
      name: values.name,
      content: isContentEmpty ? undefined : values.content,
      priority: (values.priority || undefined) as TaskPriority | undefined,
      dueDate: values.dueDate,
      startsAt: values.startsAt,
      endsAt: values.endsAt,
      assigneeId: values.assignee?.id,
      related: toRelatedIds(relationships, values.related as RelatedValues),
    });
    showToast(t("task.messages.saved_title"), {
      description: t("task.messages.saved_description", { name: created.name }),
    });
  };

  const onDialogOpenChange = async (open: boolean) => {
    // The sheet reports its state on mount too: only a real change is passed on.
    if (open === taskEditorShown) return;
    if (!open) {
      save.cancel();
      await flush();
      await Promise.allSettled(runningSaves.current);
    }
    setTaskEditorShown(open);
  };

  const visibleSelectors = LinkPicker
    ? []
    : relationships.filter((relationship) => selectors[relationship.key] && relationship.key !== scope?.key);

  // The links the picker may change: an immutable one is fixed once the task is saved, and a `one` link of the
  // page's own type holds the page's own record.
  const pickerRelationships = LinkPicker
    ? relationships.filter(
        (relationship) =>
          !(task && relationship.immutable) && !(relationship.cardinality === "one" && relationship.key === scope?.key),
      )
    : [];

  // A new task cannot be created until every required `one` link it can pick has a value (the API refuses it).
  const watchedRelated = form.watch("related") as RelatedValues | undefined;
  const missingRequired =
    !task &&
    [...visibleSelectors, ...pickerRelationships].some(
      (relationship) =>
        relationship.required && relationship.cardinality === "one" && !watchedRelated?.[relationship.key],
    );

  const isOwnRecord = (key: string, id: string) => key === scope?.key && id === scope.id;

  const pickerValue: Record<string, TaskLinkValue[]> = {};
  for (const { key } of pickerRelationships) {
    const value = watchedRelated?.[key];
    pickerValue[key] = (Array.isArray(value) ? value : value ? [value] : [])
      .filter((link) => !isOwnRecord(key, link.id))
      .map((link) => ({ id: link.id, name: link.name ?? "" }));
  }

  const onPickerChange = (value: Record<string, TaskLinkValue[]>) => {
    for (const { key, cardinality } of pickerRelationships) {
      const links = value[key];
      if (!links) continue;
      if (cardinality === "many") {
        const current = (form.getValues(`related.${key}`) as EntityValue[] | undefined) ?? [];
        const own = current.filter((link) => isOwnRecord(key, link.id));
        // By id: the picker does not know the page's own record, so its search can add it again.
        const merged = new Map([...own, ...links].map((link) => [link.id, link]));
        form.setValue(`related.${key}`, [...merged.values()], { shouldDirty: true });
        // A `one` link holds one record: the last chosen replaces the one before.
      } else form.setValue(`related.${key}`, links.at(-1), { shouldDirty: true });
    }
    onRelatedChange();
  };

  const headerActions = task ? (
    <>
      {!task.completed && (
        <EisenhowerIcon
          quadrant={getEisenhowerQuadrant(form.watch("priority") || undefined, task.dueDate, new Date())}
          className="h-6 w-6"
        />
      )}
      {taskLink && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                data-testid="task-editor-copy-link"
                aria-label={t("task.actions.copy_link")}
                onClick={copyLink}
              />
            }
          >
            <LinkIcon className="h-4 w-4" />
          </TooltipTrigger>
          <TooltipContent>{t("task.actions.copy_link")}</TooltipContent>
        </Tooltip>
      )}
      {canEdit && (
        <Button
          type="button"
          size="sm"
          variant={task.completed ? "secondary" : "outline"}
          className="text-xs"
          data-testid="task-editor-complete"
          onClick={toggleCompleted}
        >
          <CheckIcon className="h-4 w-4" />
          {t(task.completed ? "task.buttons.completed" : "task.buttons.mark_complete")}
        </Button>
      )}
      {canEdit && (
        <TaskDeleter
          task={task}
          onDeleted={() => {
            save.cancel();
            pending.current = {};
            hideTaskEditor();
          }}
        />
      )}
    </>
  ) : undefined;

  return (
    <TaskCommentProvider task={task} open={taskEditorShown}>
      <EditorSheet
        form={form}
        onSubmit={onSubmit}
        onBeforeSubmit={() => !endError}
        // 06-blocknote "Dirty state inside EditorSheet": re-seed the notes' emptiness flag with the values.
        onReset={() => {
          setIsContentEmpty(!task?.content || (Array.isArray(task.content) && task.content.length === 0));
          return defaultValues;
        }}
        // Approved exception to 06-blocknote "Dirty state inside EditorSheet": the spec (2026-11-26-nja-todos-design.md:111)
        // says closing an unsaved new task discards it without asking, and a saved task autosaves, so never dirty.
        isFormDirty={() => false}
        entityType={t(`entities.tasks`, { count: 1 })}
        entityName={task?.name}
        title={task ? t(`task.edit`) : t(`task.create`)}
        isEdit={!!task}
        module={TodosModules.Task}
        dialogOpen={taskEditorShown}
        onDialogOpenChange={onDialogOpenChange}
        size="lg"
        disabled={!form.watch("name")?.trim() || missingRequired || endError}
        actions={headerActions}
        renderFooter={task ? () => <TaskCommentEditor /> : undefined}
      >
        <div data-testid="task-editor" className="flex w-full flex-col gap-y-2">
          {task && !canEdit && <p className="text-muted-foreground text-xs/relaxed">{t("task.read_only")}</p>}
          <fieldset
            data-testid="task-editor-fields"
            disabled={!canEdit}
            className={cn("contents", !canEdit && "pointer-events-none")}
          >
            <FormInput
              autoFocus
              form={form}
              id="name"
              name={t("task.fields.name.label")}
              placeholder={t("task.fields.name.placeholder")}
              onChange={onNameChange}
              testId="task-editor-name"
            />

            <div className="grid grid-cols-3 gap-x-4">
              <div data-testid="task-editor-assignee">
                <UserSelector
                  form={form}
                  id="assignee"
                  label={t("task.fields.assignee.label")}
                  placeholder={t("task.fields.assignee.placeholder")}
                  onChange={updateAssignee}
                />
              </div>
              <div data-testid="task-editor-due-date">
                <FormDate
                  form={form}
                  id="dueDate"
                  name={t("task.fields.due_date.label")}
                  placeholder={t("task.fields.due_date.placeholder")}
                  onChange={updateDueDate}
                />
              </div>
              <FormSelect
                form={form}
                id="priority"
                name={t("task.fields.priority.label")}
                placeholder={t("task.fields.priority.none")}
                values={taskPriority}
                allowEmpty
                testId="task-editor-priority"
                onChange={updatePriority}
              />
            </div>

            {config.timeline && (
              <div className="grid grid-cols-2 gap-x-4 max-md:grid-cols-1">
                <div data-testid="task-editor-starts-at">
                  <FormDateTime
                    form={form}
                    id="startsAt"
                    name={t("task.fields.starts_at.label")}
                    placeholder={t("task.fields.starts_at.placeholder")}
                    allowEmpty
                    onChange={updateSlot("startsAt")}
                  />
                </div>
                <div data-testid="task-editor-ends-at">
                  <FormDateTime
                    form={form}
                    id="endsAt"
                    name={t("task.fields.ends_at.label")}
                    placeholder={t("task.fields.ends_at.placeholder")}
                    allowEmpty
                    onChange={updateSlot("endsAt")}
                  />
                </div>
              </div>
            )}

            {/* FormFieldWrapper owns the label (05-typography rule 7). The container is used directly, not through
                FormBlockNote, because a saved task autosaves through onContentChange (06-blocknote "container used
                directly inside a form") and the notes stay read-only without Update. */}
            <FormFieldWrapper form={form} name="content" label={t("task.fields.description.label")} className="pt-2">
              {() => (
                <div data-testid="task-editor-notes" className="flex w-full flex-col rounded border py-2">
                  <BlockNoteEditorContainer
                    id={form.getValues("id")}
                    type="task"
                    initialContent={task?.content}
                    onChange={onContentChange}
                    size="sm"
                    className="min-h-40"
                    {...editorProps}
                  />
                </div>
              )}
            </FormFieldWrapper>

            {LinkPicker && pickerRelationships.length > 0 && (
              <FormFieldWrapper
                form={form}
                name="related"
                label={t("task.fields.relationships.label")}
                className="mt-2 border-t pt-2"
                testId="task-editor-links"
              >
                {() => (
                  <LinkPicker
                    value={pickerValue}
                    relationships={pickerRelationships}
                    disabled={!canEdit}
                    onChange={onPickerChange}
                  />
                )}
              </FormFieldWrapper>
            )}

            {visibleSelectors.length > 0 && (
              <div className="mt-2 grid grid-cols-2 gap-x-4 border-t pt-2">
                {visibleSelectors.map((relationship) => {
                  const Selector = selectors[relationship.key];
                  return (
                    <FormFieldWrapper
                      key={relationship.key}
                      form={form}
                      name={`related.${relationship.key}`}
                      label={t(`entities.${relationship.module().name}`, {
                        count: relationship.cardinality === "many" ? 2 : 1,
                      })}
                      testId={`task-editor-related-${relationship.key}`}
                    >
                      {() => (
                        <Selector
                          form={form}
                          id={`related.${relationship.key}`}
                          relationship={relationship}
                          disabled={!canEdit || (!!task && relationship.immutable)}
                          onChange={() => onRelatedChange()}
                        />
                      )}
                    </FormFieldWrapper>
                  );
                })}
              </div>
            )}
          </fieldset>

          {task?.hasHiddenLinks && (
            <p data-testid="task-editor-hidden-links" className="text-muted-foreground text-xs/relaxed">
              {t("task.fields.related.hidden")}
            </p>
          )}

          {task && taskEditorShown && (
            <Tabs defaultValue="comments" className="mt-4">
              <TabsList>
                <TabsTrigger value="comments">{t("task.tabs.comments")}</TabsTrigger>
                {extraTabs?.map((entry) => (
                  <TabsTrigger key={entry.key} value={entry.key}>
                    {entry.label}
                  </TabsTrigger>
                ))}
              </TabsList>
              <TabsContent value="comments">
                <TaskCommentList />
              </TabsContent>
              {extraTabs?.map((entry) => (
                <TabsContent key={entry.key} value={entry.key}>
                  {entry.content(task)}
                </TabsContent>
              ))}
            </Tabs>
          )}
        </div>
      </EditorSheet>
    </TaskCommentProvider>
  );
}
