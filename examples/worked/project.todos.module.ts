import { ModuleACL, UserModule } from "@carlonicora/nestjs-neo4jsonapi";
import { TODOS_MODULE_IDS, TodosModule } from "@carlonicora/nja-todos/api";
import { Module } from "@nestjs/common";
import { projectMeta } from "src/features/project/entities/project.meta";

@Module({
  imports: [
    TodosModule.forRoot({
      relationships: [
        {
          key: "project",
          model: projectMeta,
          relationship: "PART_OF",
          direction: "out",
          cardinality: "one",
          access: ({ linked, currentUser }) => `WHERE (${currentUser})-[:MEMBER_OF]->(${linked})`,
        },
      ],
      taskPath: (task) => `/tasks?task=${task.id}`,
      timeline: true,
      decorators: {
        task: { controller: [ModuleACL({ module: TODOS_MODULE_IDS.Task })] },
        comment: { controller: [ModuleACL({ module: TODOS_MODULE_IDS.TaskComment })] },
      },
      imports: [UserModule],
    }),
  ],
})
export class FeaturesModule {}
