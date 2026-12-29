import { ModuleACL, UserModule } from "@carlonicora/nestjs-neo4jsonapi";
import { TODOS_MODULE_IDS, TodosModule } from "@carlonicora/nja-todos/api";
import { Module, UseGuards } from "@nestjs/common";
import type { Project } from "src/features/project/entities/project";
import { ProjectMemberGuard } from "src/features/project/guards/project-member.guard";
import { ProjectModule } from "src/features/project/project.module";
import { todosRelationships } from "./todos.relationships";

const projectMember = [UseGuards(ProjectMemberGuard)];

@Module({
  imports: [
    TodosModule.forRoot({
      relationships: todosRelationships,
      taskPath: (task) => `/projects/${(task.project as Project).id}/tasks?task=${task.id}`,
      timeline: true,
      catalogue: {
        task: "A to-do item of a project, with an assignee, a due date and a priority.",
        comment: "A comment written on a task.",
      },
      decorators: {
        task: {
          controller: [ModuleACL({ module: TODOS_MODULE_IDS.Task })],
          routes: { create: projectMember, readOne: projectMember, update: projectMember, delete: projectMember },
          relatedList: { project: projectMember },
        },
        comment: {
          controller: [ModuleACL({ module: TODOS_MODULE_IDS.TaskComment })],
          routes: { create: projectMember, update: projectMember, delete: projectMember },
        },
      },
      imports: [UserModule, ProjectModule],
    }),
  ],
})
export class FeaturesModule {}
