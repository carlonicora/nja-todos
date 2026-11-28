import { TaskService } from "@carlonicora/nja-todos/api";
import { Injectable } from "@nestjs/common";

@Injectable()
export class DocumentTaskLinker {
  constructor(private readonly taskService: TaskService) {}

  async linkSource(params: { taskId: string; documentId: string }): Promise<void> {
    await this.taskService.setReadOnlyLink({ taskId: params.taskId, key: "sourceDocument", ids: [params.documentId] });
  }
}
