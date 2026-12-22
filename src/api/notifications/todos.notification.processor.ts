import {
  AppLoggingService,
  BaseConfigInterface,
  ConfigAppInterface,
  ConfigEmailInterface,
  EmailService,
  NotificationServices,
  PushService,
  User,
  UserService,
  WebSocketService,
} from "@carlonicora/nestjs-neo4jsonapi";
import { OnWorkerEvent, Processor, WorkerHost } from "@nestjs/bullmq";
import { Inject } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Job } from "bullmq";
import { ClsService } from "nestjs-cls";
import { I18nService } from "nestjs-i18n";
import { TODOS_CONFIG, TodosModuleConfig } from "../config/todos.config";
import { Task } from "../task/entities/task";
import { taskMeta } from "../task/entities/task.meta";
import { TaskService } from "../task/services/task.service";
import { TaskCommentService } from "../taskcomment/services/taskcomment.service";
import { TODOS_QUEUE, TodosJobName, TodosJobNameValue, TodosNotificationJobData } from "./todos.queue";

const EMAIL_TEMPLATES: Record<TodosJobNameValue, string> = {
  task_assigned: "taskAssigned",
  task_completed: "taskCompleted",
  task_commented_on: "taskCommented",
};

/**
 * Sends the three task notifications (assigned, completed, commented on): in-app notification,
 * websocket, web push, email. No retries (attempts 1, maxStalledCount 0): the job notifies.
 * The guard against a job delivered twice is the notification's idempotency key
 * `todos-<job.id>-<recipientId>` (job ids are `<name>-<uuid>`, made by the service): a second
 * delivery finds the notification and sends nothing on any channel. Every failure is caught
 * per recipient and per channel and logged; process() never rethrows. A recipient who can no longer
 * see the task, or whose check fails, is told nothing.
 *
 * Calls services only (tasks, users, notifications, push, comments), never a repository. Each recipient is written to in their
 * saved language; without one, the request language the job carries, then the email default.
 */
@Processor(TODOS_QUEUE, { concurrency: 5, lockDuration: 1000 * 60, maxStalledCount: 0 })
export class TodosNotificationProcessor extends WorkerHost {
  constructor(
    private readonly logger: AppLoggingService,
    private readonly cls: ClsService,
    private readonly config: ConfigService<BaseConfigInterface>,
    private readonly i18n: I18nService,
    private readonly taskService: TaskService,
    private readonly taskCommentService: TaskCommentService,
    private readonly userService: UserService,
    private readonly notificationServices: NotificationServices,
    private readonly webSocketService: WebSocketService,
    private readonly pushService: PushService,
    private readonly emailService: EmailService,
    @Inject(TODOS_CONFIG) private readonly todosConfig: TodosModuleConfig,
  ) {
    super();
  }

  @OnWorkerEvent("active")
  onActive(job: Job) {
    this.logger.debug(`Processing ${job?.name} job`);
  }

  @OnWorkerEvent("failed")
  onError(job?: Job): void {
    try {
      this.logger.error(`Error processing ${job?.name} job (ID: ${job?.id}). Reason: ${job?.failedReason}`);
    } catch {
      // never throws: there is no run record to fail
    }
  }

  @OnWorkerEvent("completed")
  onCompleted(job: Job) {
    this.logger.debug(`Completed ${job?.name} job (ID: ${job?.id})`);
  }

  async process(job: Job<TodosNotificationJobData>): Promise<void> {
    if (!(Object.values(TodosJobName) as string[]).includes(job.name)) {
      throw new Error(`Job ${job.name} not handled by TodosNotificationProcessor`);
    }
    const name = job.name as TodosJobNameValue;

    return this.cls.run(async () => {
      this.cls.set("companyId", job.data.companyId);
      this.cls.set("userId", job.data.actorId);
      this.cls.set("isAutomatedJob", true);
      this.cls.set("language", job.data.language ?? this.defaultLocale);

      try {
        const task = await this.taskService.findTaskEntity({ taskId: job.data.taskId });
        if (!task) {
          this.logger.log(`Task ${job.data.taskId} of job ${job.id} not found; nothing to notify`);
          return;
        }

        const recipients = await this.recipients(name, job.data, task);
        if (!recipients.length) return;

        const actorName = (
          await this.userService.findRecordByUserId({ userId: job.data.actorId }).catch((): null => null)
        )?.name;
        const path = this.todosConfig.taskPath(task);
        const appUrl = this.config.get<ConfigAppInterface>("app")?.url ?? "";
        const link = appUrl.replace(/\/$/, "") + path;

        for (const userId of recipients) {
          if (!(await this.canSeeTask({ job, taskId: task.id, userId }))) continue;
          await this.notifyRecipient({ job, name, task, userId, actorName, path, link });
        }
      } catch (error) {
        this.logger.error(
          `Job ${job.name} (ID: ${job.id}) failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    });
  }

  /** Who is told: the assignee for an assignment; assignee, creator and comment authors otherwise. Never the actor, each once. */
  private async recipients(name: TodosJobNameValue, data: TodosNotificationJobData, task: Task): Promise<string[]> {
    let candidates: Array<string | undefined>;
    if (name === TodosJobName.TaskAssigned) {
      candidates = [data.recipientId];
    } else {
      const comments = await this.taskCommentService.findByTask({ taskId: task.id, query: {}, fetchAll: true });
      const authors = (comments.data ?? []).map((comment) => this.relatedId(comment.relationships?.owner));
      candidates = [task.assignee?.id, task.owner?.id, ...authors];
    }
    const out: string[] = [];
    for (const id of candidates) {
      if (!id || id === data.actorId || out.includes(id)) continue;
      out.push(id);
    }
    return out;
  }

  /** The task read rule as this recipient, with their roles. A failed check counts as "cannot see". */
  private async canSeeTask(params: {
    job: Job<TodosNotificationJobData>;
    taskId: string;
    userId: string;
  }): Promise<boolean> {
    const { job, taskId, userId } = params;
    try {
      return await this.taskService.isTaskVisibleTo({ taskId, userId });
    } catch (error) {
      this.logger.warn(`[${job.name} ${job.id} → ${userId}] task access not checked: ${this.message(error)}`);
      return false;
    }
  }

  private async notifyRecipient(params: {
    job: Job<TodosNotificationJobData>;
    name: TodosJobNameValue;
    task: Task;
    userId: string;
    actorName: string | undefined;
    path: string;
    link: string;
  }): Promise<void> {
    const { job, name, task, userId, path, link } = params;
    const tag = `[${name} ${job.id} → ${userId}]`;

    let user: User | null;
    try {
      user = await this.userService.findRecordByUserId({ userId });
    } catch (error) {
      this.logger.warn(`${tag} recipient not readable: ${this.message(error)}`);
      return;
    }
    if (!user) return;

    const lang = user.language ?? job.data.language ?? this.defaultLocale;
    const actor = params.actorName ?? this.i18n.t("todos.notification.unknown_actor", { lang });

    let created: boolean;
    let id: string;
    try {
      ({ created, id } = await this.notificationServices.createIdempotentOrThrow({
        notificationType: name,
        userId,
        actorId: job.data.actorId,
        targets: [{ id: task.id, label: taskMeta.labelName }],
        message: task.name,
        actionUrl: path,
        idempotencyKey: `todos-${job.id}-${userId}`,
      }));
    } catch (error) {
      this.logger.warn(`${tag} in-app notification NOT created: ${this.message(error)}`);
      return;
    }
    if (created === false) {
      this.logger.log(`${tag} already notified (${id}); skipping every other channel`);
      return;
    }

    try {
      const document = await this.notificationServices.findByIdForUser({ notificationId: id, userId });
      await this.webSocketService.sendMessageToUser(userId, "notification", document);
    } catch (error) {
      this.logger.warn(`${tag} websocket NOT sent: ${this.message(error)}`);
    }

    try {
      const pushSubscriptions = await this.pushService.findByUserId({ userId });
      if (pushSubscriptions?.length) {
        await this.pushService.sendNotification({
          pushSubscriptions,
          title: this.i18n.t(`todos.notification.${name}.title`, { lang }) as string,
          message: this.i18n.t(`todos.notification.${name}.message`, {
            lang,
            args: { task: task.name, actor },
          }) as string,
          url: link,
        });
      }
    } catch (error) {
      this.logger.warn(`${tag} web push NOT sent: ${this.message(error)}`);
    }

    if (user.email) {
      const template = EMAIL_TEMPLATES[name];
      try {
        await this.emailService.sendEmail(
          template,
          {
            to: user.email,
            subject: this.i18n.t(`todos.email.${template}.subject`, {
              lang,
              args: { task: task.name, actor },
            }) as string,
            name: user.name,
            actorName: actor,
            taskName: task.name,
            taskLink: link,
          },
          lang,
        );
      } catch (error) {
        this.logger.warn(`${tag} email NOT sent: ${this.message(error)}`);
      }
    }
  }

  private get defaultLocale(): string {
    return this.config.get<ConfigEmailInterface>("email")?.defaultLocale ?? "en";
  }

  /** The id of a to-one JSON:API relationship (`{ data: { type, id } }`), else undefined. */
  private relatedId(relationship: unknown): string | undefined {
    const data = (relationship as { data?: { id?: string } | null } | undefined)?.data;
    return data && !Array.isArray(data) ? data.id : undefined;
  }

  private message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
