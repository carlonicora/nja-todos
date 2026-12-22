import type {
  AppLoggingService,
  BaseConfigInterface,
  EmailService,
  NotificationServices,
  PushService,
  User,
  UserService,
  WebSocketService,
} from "@carlonicora/nestjs-neo4jsonapi";
import type { ConfigService } from "@nestjs/config";
import type { ClsService } from "nestjs-cls";
import type { I18nService } from "nestjs-i18n";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Mocked } from "vitest";
import type { TodosModuleConfig } from "../config/todos.config";
import type { TaskService } from "../task/services/task.service";
import type { TaskCommentService } from "../taskcomment/services/taskcomment.service";
import { TodosNotificationProcessor } from "./todos.notification.processor";

/** A recipient fixture: only the fields the processor reads. */
const user = (id: string): User =>
  ({
    id,
    name: `Name ${id}`,
    email: `${id}@x.test`,
    language: id === "owner" ? undefined : "it",
  }) as unknown as User;

describe("TodosNotificationProcessor", () => {
  let logger: Mocked<Pick<AppLoggingService, "log" | "debug" | "warn" | "error">>;
  let cls: Mocked<Pick<ClsService, "run" | "set">>;
  let config: Mocked<Pick<ConfigService, "get">>;
  let i18n: Mocked<Pick<I18nService, "t">>;
  let taskService: Mocked<Pick<TaskService, "findTaskEntity" | "isTaskVisibleTo">>;
  let taskCommentService: Mocked<Pick<TaskCommentService, "findByTask">>;
  let userService: Mocked<Pick<UserService, "findRecordByUserId">>;
  let notificationServices: Mocked<Pick<NotificationServices, "createIdempotentOrThrow" | "findByIdForUser">>;
  let webSocketService: Mocked<Pick<WebSocketService, "sendMessageToUser">>;
  let pushService: Mocked<Pick<PushService, "findByUserId" | "sendNotification">>;
  let emailService: Mocked<Pick<EmailService, "sendEmail">>;
  let todosConfig: TodosModuleConfig;
  let processor: TodosNotificationProcessor;
  let task: any;
  let comments: any[];
  const order: string[] = [];

  beforeEach(() => {
    order.length = 0;
    task = {
      id: "t1",
      name: "Print the handouts",
      owner: { id: "owner" },
      assignee: { id: "a1" },
      project: { id: "p1" },
    };
    comments = [{ owner: { id: "c1" } }, { owner: { id: "owner" } }, { owner: undefined }];

    logger = { log: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() } as unknown as Mocked<
      Pick<AppLoggingService, "log" | "debug" | "warn" | "error">
    >;
    cls = {
      run: vi.fn((fn: () => unknown) => fn()),
      set: vi.fn((key: string) => order.push(`cls:${key}`)),
    } as unknown as Mocked<Pick<ClsService, "run" | "set">>;
    config = {
      get: vi.fn((key: string) =>
        key === "app" ? { url: "https://app.test/" } : key === "email" ? { defaultLocale: "en" } : undefined,
      ),
    } as unknown as Mocked<Pick<ConfigService, "get">>;
    i18n = {
      t: vi.fn((key: string, opts: unknown) => `${key}|${JSON.stringify(opts)}`),
    } as unknown as Mocked<Pick<I18nService, "t">>;
    taskService = {
      findTaskEntity: vi.fn(async () => {
        order.push("findTask");
        return task;
      }),
      isTaskVisibleTo: vi.fn(async () => true),
    } as unknown as Mocked<Pick<TaskService, "findTaskEntity" | "isTaskVisibleTo">>;
    // The service answers a JSON:API list document; the author is the `owner` relationship.
    taskCommentService = {
      findByTask: vi.fn(async () => ({
        data: comments.map((comment, index) => ({
          type: "taskcomments",
          id: `cm${index}`,
          relationships: comment.owner ? { owner: { data: { type: "users", id: comment.owner.id } } } : {},
        })),
      })),
    } as unknown as Mocked<Pick<TaskCommentService, "findByTask">>;
    userService = {
      findRecordByUserId: vi.fn(async ({ userId }: { userId: string }) => user(userId)),
    } as unknown as Mocked<Pick<UserService, "findRecordByUserId">>;
    notificationServices = {
      createIdempotentOrThrow: vi.fn(async ({ userId }: { userId: string }) => ({ created: true, id: `n-${userId}` })),
      findByIdForUser: vi.fn(async ({ notificationId }: { notificationId: string }) => ({
        data: { id: notificationId },
      })),
    } as unknown as Mocked<Pick<NotificationServices, "createIdempotentOrThrow" | "findByIdForUser">>;
    webSocketService = { sendMessageToUser: vi.fn(async () => undefined) } as unknown as Mocked<
      Pick<WebSocketService, "sendMessageToUser">
    >;
    pushService = {
      findByUserId: vi.fn(async ({ userId }: { userId: string }) => (userId === "a1" ? [{ subscription: {} }] : [])),
      sendNotification: vi.fn(async () => undefined),
    } as unknown as Mocked<Pick<PushService, "findByUserId" | "sendNotification">>;
    emailService = { sendEmail: vi.fn(async () => undefined) } as unknown as Mocked<Pick<EmailService, "sendEmail">>;
    todosConfig = {
      relationships: [],
      taskPath: (t: any) => `/projects/${t.project.id}/tasks?task=${t.id}`,
    };

    processor = new TodosNotificationProcessor(
      logger as unknown as AppLoggingService,
      cls as unknown as ClsService,
      config as unknown as ConfigService<BaseConfigInterface>,
      i18n as unknown as I18nService,
      taskService as unknown as TaskService,
      taskCommentService as unknown as TaskCommentService,
      userService as unknown as UserService,
      notificationServices as unknown as NotificationServices,
      webSocketService as unknown as WebSocketService,
      pushService as unknown as PushService,
      emailService as unknown as EmailService,
      todosConfig,
    );
  });

  const recipientsOf = () => notificationServices.createIdempotentOrThrow.mock.calls.map(([p]: any[]) => p.userId);

  it("rejects a job name it does not handle", async () => {
    await expect(processor.process({ name: "other", id: "x", data: {} } as any)).rejects.toThrow(
      /not handled by TodosNotificationProcessor/,
    );
  });

  it("reads the task through TaskService (the read rule), never a repository", async () => {
    await processor.process({
      name: "task_assigned",
      id: "task_assigned-r1",
      data: { taskId: "t1", actorId: "owner", companyId: "c1", recipientId: "a1" },
    } as any);
    expect(taskService.findTaskEntity).toHaveBeenCalledWith({ taskId: "t1" });
  });

  it("sets the CLS company, actor and automated flag before reading the task", async () => {
    await processor.process({
      name: "task_assigned",
      id: "task_assigned-u1",
      data: { taskId: "t1", actorId: "owner", companyId: "c1", recipientId: "a1" },
    } as any);

    expect(cls.set).toHaveBeenCalledWith("companyId", "c1");
    expect(cls.set).toHaveBeenCalledWith("userId", "owner");
    expect(cls.set).toHaveBeenCalledWith("isAutomatedJob", true);
    // no language on the payload: the email default locale
    expect(cls.set).toHaveBeenCalledWith("language", "en");
    const findIndex = order.indexOf("findTask");
    for (const key of ["cls:companyId", "cls:userId", "cls:isAutomatedJob", "cls:language"]) {
      expect(order.indexOf(key)).toBeGreaterThanOrEqual(0);
      expect(order.indexOf(key)).toBeLessThan(findIndex);
    }
  });

  it("sets the payload's language in CLS", async () => {
    await processor.process({
      name: "task_assigned",
      id: "task_assigned-u1",
      data: { taskId: "t1", actorId: "owner", companyId: "c1", recipientId: "a1", language: "it" },
    } as any);

    expect(cls.set).toHaveBeenCalledWith("language", "it");
  });

  it("each recipient's saved language wins over the payload's; the payload's replaces the default", async () => {
    await processor.process({
      name: "task_completed",
      id: "task_completed-l1",
      data: { taskId: "t1", actorId: "a1", companyId: "c1", language: "fr" },
    } as any);

    const locales = Object.fromEntries(emailService.sendEmail.mock.calls.map(([, p, l]: any[]) => [p.to, l]));
    // owner has no saved language: the actor's request language; c1 keeps its saved "it"
    expect(locales).toEqual({ "owner@x.test": "fr", "c1@x.test": "it" });
  });

  it("reads the comment authors through the comment service, every comment", async () => {
    await processor.process({
      name: "task_completed",
      id: "task_completed-s1",
      data: { taskId: "t1", actorId: "a1", companyId: "c1" },
    } as any);

    expect(taskCommentService.findByTask).toHaveBeenCalledWith({ taskId: "t1", query: {}, fetchAll: true });
  });

  it("task_assigned notifies the assignee on every channel", async () => {
    await processor.process({
      name: "task_assigned",
      id: "task_assigned-u1",
      data: { taskId: "t1", actorId: "owner", companyId: "c1", recipientId: "a1" },
    } as any);

    const link = "https://app.test/projects/p1/tasks?task=t1";
    const args = { task: "Print the handouts", actor: "Name owner" };
    expect(notificationServices.createIdempotentOrThrow).toHaveBeenCalledTimes(1);
    expect(notificationServices.createIdempotentOrThrow).toHaveBeenCalledWith({
      notificationType: "task_assigned",
      userId: "a1",
      actorId: "owner",
      targets: [{ id: "t1", label: "Task" }],
      message: "Print the handouts",
      actionUrl: "/projects/p1/tasks?task=t1",
      idempotencyKey: "todos-task_assigned-u1-a1",
    });
    expect(webSocketService.sendMessageToUser).toHaveBeenCalledWith("a1", "notification", { data: { id: "n-a1" } });
    expect(pushService.sendNotification).toHaveBeenCalledWith({
      pushSubscriptions: [{ subscription: {} }],
      title: `todos.notification.task_assigned.title|${JSON.stringify({ lang: "it" })}`,
      message: `todos.notification.task_assigned.message|${JSON.stringify({ lang: "it", args })}`,
      url: link,
    });
    expect(emailService.sendEmail).toHaveBeenCalledWith(
      "taskAssigned",
      {
        to: "a1@x.test",
        subject: `todos.email.taskAssigned.subject|${JSON.stringify({ lang: "it", args })}`,
        name: "Name a1",
        actorName: "Name owner",
        taskName: "Print the handouts",
        taskLink: link,
      },
      "it",
    );
  });

  it("task_assigned to the actor sends nothing", async () => {
    await processor.process({
      name: "task_assigned",
      id: "task_assigned-u2",
      data: { taskId: "t1", actorId: "a1", companyId: "c1", recipientId: "a1" },
    } as any);

    expect(notificationServices.createIdempotentOrThrow).not.toHaveBeenCalled();
    expect(webSocketService.sendMessageToUser).not.toHaveBeenCalled();
    expect(pushService.sendNotification).not.toHaveBeenCalled();
    expect(emailService.sendEmail).not.toHaveBeenCalled();
  });

  it("task_completed tells the creator and the comment authors, never the actor, each once", async () => {
    await processor.process({
      name: "task_completed",
      id: "task_completed-u3",
      data: { taskId: "t1", actorId: "a1", companyId: "c1" },
    } as any);

    expect(recipientsOf()).toEqual(["owner", "c1"]);
    expect(webSocketService.sendMessageToUser).toHaveBeenCalledTimes(2);
    expect(emailService.sendEmail).toHaveBeenCalledTimes(2);
    expect(pushService.sendNotification).not.toHaveBeenCalled();
    const ownerEmail = emailService.sendEmail.mock.calls.find(([, p]: any[]) => p.to === "owner@x.test");
    expect(ownerEmail?.[0]).toBe("taskCompleted");
    expect(ownerEmail?.[2]).toBe("en");
  });

  it("task_commented_on tells the assignee and the creator", async () => {
    await processor.process({
      name: "task_commented_on",
      id: "task_commented_on-u4",
      data: { taskId: "t1", actorId: "c1", companyId: "c1", commentId: "cm1" },
    } as any);

    expect(recipientsOf()).toEqual(["a1", "owner"]);
    expect(emailService.sendEmail.mock.calls.map(([template]: any[]) => template)).toEqual([
      "taskCommented",
      "taskCommented",
    ]);
  });

  it("a task with no assignee, no creator and no other commenter notifies nobody", async () => {
    task = { id: "t1", name: "Print the handouts", project: { id: "p1" } };
    comments = [{ owner: { id: "c1" } }];

    await expect(
      processor.process({
        name: "task_completed",
        id: "task_completed-u5",
        data: { taskId: "t1", actorId: "c1", companyId: "c1" },
      } as any),
    ).resolves.toBeUndefined();
    expect(notificationServices.createIdempotentOrThrow).not.toHaveBeenCalled();
  });

  it("a deleted task sends nothing and does not throw", async () => {
    taskService.findTaskEntity.mockResolvedValue(null);

    await expect(
      processor.process({
        name: "task_completed",
        id: "task_completed-u6",
        data: { taskId: "t1", actorId: "a1", companyId: "c1" },
      } as any),
    ).resolves.toBeUndefined();
    expect(notificationServices.createIdempotentOrThrow).not.toHaveBeenCalled();
    expect(emailService.sendEmail).not.toHaveBeenCalled();
  });

  it("a task_completed job delivered twice notifies each recipient once", async () => {
    notificationServices.createIdempotentOrThrow
      .mockResolvedValueOnce({ created: true, id: "n-owner" })
      .mockResolvedValueOnce({ created: true, id: "n-c1" })
      .mockResolvedValue({ created: false, id: "existing" });
    const job = {
      name: "task_completed",
      id: "task_completed-u9",
      data: { taskId: "t1", actorId: "a1", companyId: "c1" },
    } as any;
    await processor.process(job);
    await processor.process(job);
    const keys = notificationServices.createIdempotentOrThrow.mock.calls.map(([p]: any[]) => p.idempotencyKey);
    expect(keys).toEqual([
      "todos-task_completed-u9-owner",
      "todos-task_completed-u9-c1",
      "todos-task_completed-u9-owner",
      "todos-task_completed-u9-c1",
    ]);
    expect(webSocketService.sendMessageToUser).toHaveBeenCalledTimes(2);
    expect(emailService.sendEmail).toHaveBeenCalledTimes(2);
  });

  it.each(["task_assigned", "task_completed", "task_commented_on"])(
    "%s: skips a recipient who cannot see the task",
    async (name) => {
      taskService.isTaskVisibleTo.mockResolvedValue(false);
      await processor.process({
        name,
        id: `${name}-v1`,
        data: { taskId: "t1", actorId: "owner", companyId: "c1", recipientId: "a1" },
      } as any);

      expect(taskService.isTaskVisibleTo).toHaveBeenCalledWith({ taskId: "t1", userId: "a1" });
      expect(notificationServices.createIdempotentOrThrow).not.toHaveBeenCalled();
      expect(webSocketService.sendMessageToUser).not.toHaveBeenCalled();
      expect(pushService.sendNotification).not.toHaveBeenCalled();
      expect(emailService.sendEmail).not.toHaveBeenCalled();
    },
  );

  it("tells the others when one recipient's check fails", async () => {
    task = { ...task, assignee: { id: "u2" }, owner: { id: "u3" } };
    comments = [];
    taskService.isTaskVisibleTo.mockImplementation(async ({ userId }) => {
      if (userId === "u2") throw new Error("roles not loaded");
      return true;
    });

    await processor.process({
      name: "task_completed",
      id: "task_completed-v2",
      data: { taskId: "t1", actorId: "u1", companyId: "c1" },
    } as any);

    expect(recipientsOf()).toEqual(["u3"]);
    expect(webSocketService.sendMessageToUser.mock.calls.map(([id]: any[]) => id)).toEqual(["u3"]);
    expect(emailService.sendEmail.mock.calls.map(([, p]: any[]) => p.to)).toEqual(["u3@x.test"]);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("a failed in-app notification skips that recipient only", async () => {
    notificationServices.createIdempotentOrThrow.mockImplementation(async ({ userId }: { userId: string }) => {
      if (userId === "owner") throw new Error("neo4j down");
      return { created: true, id: `n-${userId}` };
    });

    await expect(
      processor.process({
        name: "task_completed",
        id: "task_completed-u7",
        data: { taskId: "t1", actorId: "a1", companyId: "c1" },
      } as any),
    ).resolves.toBeUndefined();
    expect(webSocketService.sendMessageToUser.mock.calls.map(([id]: any[]) => id)).toEqual(["c1"]);
    expect(emailService.sendEmail.mock.calls.map(([, p]: any[]) => p.to)).toEqual(["c1@x.test"]);
  });

  it("an email failure is logged and process resolves", async () => {
    emailService.sendEmail.mockRejectedValue(new Error("smtp down"));

    await expect(
      processor.process({
        name: "task_assigned",
        id: "task_assigned-u8",
        data: { taskId: "t1", actorId: "owner", companyId: "c1", recipientId: "a1" },
      } as any),
    ).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalled();
  });

  it("an unreadable actor is named with the unknown-actor text", async () => {
    userService.findRecordByUserId.mockImplementation(async ({ userId }: { userId: string }) => {
      if (userId === "owner") throw new Error("gone");
      return user(userId);
    });

    await processor.process({
      name: "task_assigned",
      id: "task_assigned-u10",
      data: { taskId: "t1", actorId: "owner", companyId: "c1", recipientId: "a1" },
    } as any);

    const unknown = `todos.notification.unknown_actor|${JSON.stringify({ lang: "it" })}`;
    expect(i18n.t).toHaveBeenCalledWith("todos.notification.unknown_actor", { lang: "it" });
    expect(emailService.sendEmail.mock.calls[0][1].actorName).toBe(unknown);
  });

  it("the failed handler logs and never throws", () => {
    expect(() => processor.onError(undefined)).not.toThrow();
    expect(() => processor.onError({ name: "task_completed", id: "j1", failedReason: "boom" } as any)).not.toThrow();
    logger.error.mockImplementation(() => {
      throw new Error("logger down");
    });
    expect(() => processor.onError({ name: "task_completed", id: "j1" } as any)).not.toThrow();
  });

  it("runs on the nja-todos queue with no retries", () => {
    expect(Reflect.getMetadata("bullmq:worker_metadata", TodosNotificationProcessor)).toEqual({
      concurrency: 5,
      lockDuration: 60000,
      maxStalledCount: 0,
    });
    expect(Reflect.getMetadata("bullmq:processor_metadata", TodosNotificationProcessor)).toEqual(
      expect.objectContaining({ name: "nja-todos" }),
    );
  });
});
