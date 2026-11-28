import { TodosEvent, type TodosTaskEventPayload } from "@carlonicora/nja-todos/api";
import { Injectable } from "@nestjs/common";
import { OnEvent } from "@nestjs/event-emitter";
import { ActivityService } from "src/features/activity/services/activity.service";

@Injectable()
export class TaskActivityListener {
  constructor(private readonly activityService: ActivityService) {}

  @OnEvent(TodosEvent.TaskCompleted)
  async onTaskCompleted(payload: TodosTaskEventPayload): Promise<void> {
    await this.activityService.record({ entityId: payload.task.id, actorId: payload.actorId, action: "completed" });
  }
}
