# @carlonicora/nja-todos

Tasks and Task Comments for apps built on `@carlonicora/nestjs-neo4jsonapi` and `@carlonicora/nextjs-jsonapi`: a task list, an Eisenhower board, a timeline, and an editor with notes, assignee, start, end, due date, priority and comments, plus in-app, push and email notifications. The app declares which of its own entities a task links to, once on the API and once on the web, and writes no task code.

## 1. What the package is

### Requirements

| Requirement | Version or note |
|---|---|
| `@carlonicora/nestjs-neo4jsonapi` | 8.61.0 or later |
| `@carlonicora/nextjs-jsonapi` | 6.69.0 or later |
| A worker process | the API started in worker mode. Notifications and emails are sent by a queue processor that runs only there |
| Redis and Neo4j | Redis holds the queue. The libraries already need both |

### Peer packages

The package has no `dependencies`. Every peer is optional: an app installs the peers of the half it uses, so the API image gets no React and the web image gets no NestJS.

<!-- options: peers -->

| Package | Range | Half |
|---|---|---|
| `@carlonicora/nestjs-neo4jsonapi` | `^8.61.0` | API |
| `@carlonicora/nextjs-jsonapi` | `^6.69.0` | Web |
| `@hookform/resolvers` | `^7.0.6` | Web |
| `@nestjs/bullmq` | `^12.0.2` | API |
| `@nestjs/common` | `^12.0.1` | API |
| `@nestjs/config` | `^12.0.0` | API |
| `@nestjs/core` | `^12.0.1` | API |
| `@nestjs/event-emitter` | `^12.0.0` | API |
| `@tanstack/react-table` | `>=8.0.0` | Web |
| `bullmq` | `^6.7.6` | API |
| `class-transformer` | `^0.5.1` | API |
| `class-validator` | `^0.15.1` | API |
| `date-fns` | `^4.4.0` | Web |
| `fastify` | `^5.12.8` | API |
| `lucide-react` | `^1.73.0` | Web |
| `nestjs-cls` | `^7.0.2` | API |
| `nestjs-i18n` | `^10.8.5` | API |
| `next` | `>=16.4.0` | Web |
| `next-intl` | `>=4.0.0` | Web |
| `react` | `>=19.3.0` | Web |
| `react-dom` | `>=19.3.0` | Web |
| `react-hook-form` | `>=7.0.0` | Web |
| `reflect-metadata` | `^0.2.2` | API |
| `rxjs` | `^7.8.2` | API |
| `uuid` | `^14.0.3` | Web |
| `zod` | `^4.4.3` | Web |

### Entry points

| Import | Holds | Safe in server code |
|---|---|---|
| `@carlonicora/nja-todos/api` | `TodosModule`, the configuration types, services, repositories, metas, event names and payload types, queue names, the seed helper | API only |
| `@carlonicora/nja-todos/web/core` | models, interfaces, services, `configureTodos`, `TaskModule` / `TaskCommentModule`, the shared constants | Yes, also in the bootstrapper |
| `@carlonicora/nja-todos/web` | client components, contexts, hooks, `configureTodosUi` | No, it is a `"use client"` bundle |
| `@carlonicora/nja-todos/seed` | `todosModuleSeedQueries`, `TODOS_MODULE_IDS`. It imports nothing from the libraries, so a migration file can load it | API side |
| `@carlonicora/nja-todos/messages/*` | the web message files `en.json` and `it.json` | Raw JSON |

The shared constants (`TaskPriority`, `TODOS_MODULE_IDS`, `TASK_ENDPOINT`, `TASK_COMMENT_ENDPOINT`, `TaskCompletedFilter`, `TodosNotificationType`, `TodosEvent`) are exported from both `/api` and `/web/core`.

## 2. Adding it to the repository

### The submodule

```sh
git submodule add https://github.com/carlonicora/nja-todos packages/nja-todos
```

The workspace already globs `packages/*`.

The package declares its development copies of the two libraries as version ranges, so it also builds on its own in its repository. Inside the monorepo those ranges link to the library submodules only when `pnpm-workspace.yaml` sets `linkWorkspacePackages: true` (pnpm 11 and later ignore `link-workspace-packages` in `.npmrc`). Without it pnpm installs a second copy of each library from npm.

### The dependency in each app

Add the package to `dependencies` of the API app and of the web app:

```json
{
  "dependencies": {
    "@carlonicora/nja-todos": "workspace:*"
  }
}
```

Then add every peer of that half from the table above that the app does not already declare, and run `pnpm install`. With `workspace:*` the app and the package resolve the same copy of each library, which the permission audit and the model registry require: they work only with one instance.

### Files that list the libraries by name

| File | What to add |
|---|---|
| `.gitmodules` | written by `git submodule add` |
| `turbo.json` | in each app build task that depends on the libraries' build, add `@carlonicora/nja-todos#build` |
| The dependency drift check script | read the package's manifest, check each app against its peers, and add the package to the production pin check |
| `Dockerfile` | copy and build `packages/nja-todos` wherever the stages copy and build the two libraries. The production stage installs it from npm, like them |
| CI workflows that remove the submodules from the workspace so published versions install | add the package to the same edit |
| The dependency update check script | add the package to its list of libraries |
| The web app's stylesheet | the two `@source` lines in Styles (section 4) |
| The web app's translation check | add `@carlonicora/nja-todos/messages` as a fallback messages folder and the package's `src/web` as a scanned source folder |
| `pnpm-workspace.yaml` | add the package to the comment that names the published submodules, and make sure `linkWorkspacePackages: true` is set (see The submodule) |

### The production version pin

Run `pnpm sync:versions`. It writes every publishable workspace package an app depends on, at its `package.json` version, into `versions.production.json`. That version must be on npm before a production image is built.

## 3. Wiring the API

### Import TodosModule.forRoot

Declare the links once:

<!-- example: examples/api/todos.relationships.ts -->
```ts
import type { TodosRelationshipConfig } from "@carlonicora/nja-todos/api";
import { documentMeta } from "src/features/document/entities/document.meta";
import { personMeta } from "src/features/person/entities/person.meta";
import { projectMeta } from "src/features/project/entities/project.meta";

export const todosRelationships: TodosRelationshipConfig[] = [
  {
    key: "project",
    model: projectMeta,
    relationship: "PART_OF",
    direction: "out",
    cardinality: "one",
    required: true,
    immutable: true,
    description: "The project this task belongs to.",
    reverse: { name: "tasks", description: "The tasks of this project.", cardinality: "many" },
  },
  {
    key: "people",
    model: personMeta,
    relationship: "CONCERNS",
    direction: "out",
    cardinality: "many",
    dtoKey: "persons",
  },
  {
    key: "sourceDocument",
    model: documentMeta,
    relationship: "EXTRACTED_FROM",
    direction: "out",
    cardinality: "one",
    readOnly: true,
  },
];
```

Import `TodosModule.forRoot` once, in the module that collects the app's feature modules:

<!-- example: examples/api/todos.module.ts -->
```ts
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
```

`forRoot` builds the Task and Task Comment descriptors, the request DTO classes and the controllers from the configuration when it is called. Nothing is built at import time. It also registers the package's email-template and API-text folders with the library, registers both descriptors in the model registry on module init, and exports `TaskService` and `TaskCommentService` to the whole app. The repositories are not exported: app code goes through the services, which apply the task read rule and the comment-author check.

### Configuration options

<!-- options: apiModule -->

| Option | Type | Default | What it does |
|---|---|---|---|
| `relationships` | `TodosRelationshipConfig[]` | required | the app entities a task links to, one entry per link (next table) |
| `taskPath` | `(task: Task) => string` | required | path inside the app, starting with `/`, that opens a task. Links are properties named by their key (`task.project`). The in-app notification keeps the path; emails and push prepend the app URL from the library's app configuration |
| `timeline` | `boolean` | `false` | tasks have a planned start and end, for the Timeline view. Set the same value on the web. See "Turn the timeline on" |
| `catalogue` | `{ task: string; comment: string }` | none | descriptions for the graph catalogue. Without them neither entity enters it |
| `decorators` | `{ task?: TodosControllerDecorators; comment?: TodosControllerDecorators }` | none | guards and decorators the app attaches (see Guards and decorators) |
| `imports` | `Array<Type<unknown> \| DynamicModule \| ForwardReference>` | `[]` | modules the attached guards need, and the module that exports `UserService`: the library `UserModule`, or the app's own user module when it replaces it. The package does not import `UserModule` itself; without a `UserService` the app does not boot |

Each entry of `relationships`:

<!-- options: apiRelationship -->

| Option | Type | Default | What it does |
|---|---|---|---|
| `key` | `string` | required | relationship key on the task: the JSON:API relationship name and the property name |
| `model` | `DataMeta` | required | the linked entity's meta |
| `relationship` | `string` | required | Neo4j edge type |
| `direction` | `"in" \| "out"` | required | `out` is `(task)-[:EDGE]->(entity)` |
| `cardinality` | `"one" \| "many"` | required | one linked entity, or a list |
| `required` | `boolean` | `false` | must be present on create and on `PATCH …/relationships`. When false, tasks without the link still show |
| `immutable` | `boolean` | `false` | set on create, never changed by PUT. A different value on `PATCH …/relationships` is refused with 400 |
| `readOnly` | `boolean` | `false` | never accepted from a request and never removed by PUT or `PATCH …/relationships`. App code sets it with `TaskService.setReadOnlyLink` |
| `access` | `"company" \| "record" \| ((aliases: { linked: string; currentUser: string }) => string)` | none | who sees a task through this link: `"company"` means every user of the company; `"record"` means the users who may read the linked record, only for `cardinality: "many"` and never with `immutable`; a function means the users for whom its `WHERE …` condition holds; left out, the link grants no access (see Who sees a task) |
| `grantOnly` | `boolean` | `false` | the link is used by the read rule and nothing else: it is not returned with the task, cannot be written and has no list route. Needs `access`; cannot be combined with `required`, `immutable`, `readOnly` or `dtoKey` |
| `dtoKey` | `string` | `key` | name of the relationship in request bodies, when it differs from `key` |
| `description` | `string` | none | the link's description in the graph catalogue |
| `reverse` | `{ name: string; description: string; cardinality?: "one" \| "many" }` | none | the same link seen from the linked entity, for the graph catalogue |

A linked id from another company is refused with 400 on every route.

App code sets a read-only link through `TaskService`:

<!-- example: examples/api/document-task.linker.ts -->
```ts
import { TaskService } from "@carlonicora/nja-todos/api";
import { Injectable } from "@nestjs/common";

@Injectable()
export class DocumentTaskLinker {
  constructor(private readonly taskService: TaskService) {}

  async linkSource(params: { taskId: string; documentId: string }): Promise<void> {
    await this.taskService.setReadOnlyLink({ taskId: params.taskId, key: "sourceDocument", ids: [params.documentId] });
  }
}
```

### Who sees a task

A user sees a task they created, a task assigned to them, or a task linked through a relationship whose `access` admits them. Tasks of another company are never seen.

Each relationship says how access to the linked record is decided:

- `access: "company"` makes every task linked through it visible to every user of the company.
- An access function receives the Cypher aliases of the linked record (`linked`) and of the current user (`currentUser`) and returns one `WHERE …` clause, true when that user may access that record. The package places it inside `EXISTS { MATCH (task)-[:EDGE]->(linked:Label) <your clause> }`. The clause may hold nested `EXISTS { … }` subqueries and never `RETURN`; anything else is refused with an error when the query is built.
- `access: "record"` admits the users who may read the linked record, by the library's own permission rule for that record (see Access by the linked record).
- Left out, the link grants no access.

A user who cannot see a task gets "not found" when reading it and when changing it. Background jobs (the queue processor, `isAutomatedJob` in the request context) are not subject to the rule. With no user in the request context nothing is seen.

One example of each form:

<!-- example: examples/api/todos.access.ts -->
```ts
import type { TodosRelationshipConfig } from "@carlonicora/nja-todos/api";
import { projectMeta } from "src/features/project/entities/project.meta";

// Every user of the company sees a task linked to a project.
export const projectSeenByCompany: TodosRelationshipConfig = {
  key: "project",
  model: projectMeta,
  relationship: "PART_OF",
  direction: "out",
  cardinality: "one",
  access: "company",
};

// Only the members of the project see a task linked to it.
export const projectSeenByMembers: TodosRelationshipConfig = {
  ...projectSeenByCompany,
  access: ({ linked, currentUser }) => `WHERE (${currentUser})-[:MEMBER_OF]->(${linked})`,
};
```

For a relationship declared with `direction: "in"` the package builds the same check with the arrow reversed: `(task)<-[:EDGE]-(linked:Label)`.

### Access by the linked record

One link with `access: "record"`, and one incoming edge that only grants access:

<!-- example: examples/api/record-access.ts -->
```ts
import type { TodosRelationshipConfig } from "@carlonicora/nja-todos/api";
import { documentMeta } from "src/features/document/entities/document.meta";
import { personMeta } from "src/features/person/entities/person.meta";

export const recordAccessRelationships: TodosRelationshipConfig[] = [
  // Whoever may read one of the linked people sees the task. The others do not get that link.
  {
    key: "people",
    model: personMeta,
    relationship: "CONCERNS",
    direction: "out",
    cardinality: "many",
    access: "record",
  },
  // Whoever may read a document that mentions the task sees the task. The task never lists the document.
  {
    key: "mentioningDocument",
    model: documentMeta,
    relationship: "MENTIONS",
    direction: "in",
    cardinality: "many",
    access: "record",
    grantOnly: true,
  },
];
```

`access: "record"` asks the library whether the user may read the linked record (`SecurityService.recordAccess`). This covers a role with no Read on that record type and a role limited to some of its records. The app refuses to start when the option is set on a `one` link or on an `immutable` one.

A `grantOnly` link admits readers in the same way, but it is not a link of the task for anyone. Leave it out of `configureTodos` on the web.

**What the app needs.** `access: "record"` needs the library's permission gate: start the app with `bootstrap({ permissions: { enforce: true } })` and pass the permission file and the module ids to `RbacModule.register({ rbac, moduleIds })`. A record type missing from either counts as readable by everyone. A role without Read on a linked type is only refused once the app's permission file holds at least one path rule (a read, update or delete limited to some records, on any module). Until then the library does not load the user's roles, and every linked record counts as readable.

**Hidden links.** On a task they can see, the reader does not get the `access: "record"` links to records they cannot read.

- The task's JSON:API `meta.hiddenLinks` is `true` when at least one link was left out. It never says which. On the web it is `task.hasHiddenLinks`, and the editor shows the text `task.fields.related.hidden`. `grantOnly` links do not count.
- A save keeps the links the user cannot see, on `PUT` and on both `PATCH` routes that write links.
- A link already stored is accepted when it is sent back, even if the user lost access to its record in the meantime.
- A new link to a record the user cannot read is refused with 404, and nothing is written.

**A save that ends the user's own access.** Removing a link or changing the assignee can leave the user without access to the task. The save succeeds, the events and notifications go out, and the answer is 200 with `{ "data": null }` on every route that returns the saved task. In web code the `TaskService` methods `update`, `patch`, `patchRelationships`, `toggleComplete` and `changeAssignee` then return `undefined`. The package's editor closes without a message.

**Comments.** A comment follows its task on every read, the library's generic reads included: whoever cannot see the task cannot list, open or change its comments. The comment routes also need Read on the Task module and answer 403 without it.

**Notes.** A task's notes (`content`) are sent only to users with Read on the Task module. Another record's response that includes a task gives everyone else the task without its notes. This has effects in every app that uses the package:

- The notes are no longer in the full-text index, so `search` finds a task by its name only. The index is rebuilt once at start-up.
- The assistant's description of the module no longer lists the notes field.
- The app refuses to start when the library has no field access check registered. `bootstrap()` registers one.

Writing the notes needs only the permission of the route, Create or Update on Task.

**Checking a task from app code.** `TaskService.isTaskVisible({ taskId })` says whether the current user can see a task and holds Read on Tasks. Call it before app code links one of its own records to a task. `TaskService.isTaskVisibleTo({ taskId, userId })` answers for another user of the current company, with that user's roles. Both return a boolean and never throw "not found".

### Routes

| Route | Route kind | Does |
|---|---|---|
| `GET tasks` | list | company's tasks; `search`, `completedFilter` (default open, `completed`, `overdue`, `all`), `filterPriority`, `sort`, `windowFrom` and `windowTo` |
| `GET <linked endpoint>/:<key>Id/tasks` | list | tasks linked to that entity, one route per configured relationship: with the example above, `GET projects/:projectId/tasks`, `GET persons/:peopleId/tasks` and `GET documents/:sourceDocumentId/tasks`; same filters |
| `GET users/:userId/tasks?creator=` | list | tasks assigned to that user, or created by them with `creator=true` (any other value lists the assigned ones) |
| `GET tasks/:taskId` | readOne | one task; logs a read audit entry |
| `POST tasks` | create | create; an id that already exists is refused with 409 |
| `PUT tasks/:taskId` | update | replace all fields and all changeable links (never the creator, an immutable link or a read-only link). Not used by the package's screens |
| `PATCH tasks/:taskId` | update | change only the fields sent, `completed` included; a field sent as null is cleared (due date, priority, start, end). Start and end are cleared together: one sent as null while the other stays set is refused with 400. Links are not changed here |
| `PATCH tasks/:taskId/relationships` | update | replace the task's configured links: a link left out is removed, a required one must be present. Read-only links are never touched; an immutable one sent with a different value is refused with 400 |
| `PATCH tasks/:taskId/toggle-complete` | update | complete / reopen; the wanted value is sent, so a repeat changes nothing |
| `PATCH tasks/:taskId/assignee/:assigneeId` | update | set the assignee |
| `DELETE tasks/:taskId/assignee` | update | clear the assignee |
| `DELETE tasks/:taskId` | delete | delete the task and its comments |
| `GET tasks/:taskId/taskcomments` | list | a task's comments, oldest first |
| `POST taskcomments` | create | add a comment to a task; the task is named at `data.relationships.task.data.id` |
| `PUT taskcomments/:taskCommentId`, `DELETE taskcomments/:taskCommentId` | update, delete | edit the text of / delete a comment; only its author, 403 for anyone else. PUT names the comment's task at `data.relationships.task.data.id`; another task is refused with 400 |

List filters: `search`; `completedFilter`, absent for open tasks, or `completed`, `overdue`, `all`; `filterPriority`; `sort`; `windowFrom` and `windowTo`. Every route carries `JwtAuthGuard`. A write invalidates the cached task lists and the cached copy of each linked entity.

`windowFrom` and `windowTo` need `timeline: true` and are dates (`YYYY-MM-DD`). Send both or neither; one alone, a malformed date, or a `windowTo` before `windowFrom` is refused with 400. With them, a list returns only the tasks whose start-to-end slot overlaps those dates and, among tasks with no slot, those whose due date is inside them. The slot test is one day wider on each side, because the API does not know the browser's time zone.

### Module ids, seed migration and permissions

| Module | Id | Constant |
|---|---|---|
| Task | `d9f53925-ad69-4abb-abd0-ef39a836593f` | `TODOS_MODULE_IDS.Task` |
| Task Comment | `aca5c9c5-7ccd-424a-a8a5-88bb013bd1e0` | `TODOS_MODULE_IDS.TaskComment` |

Record both ids in the app's own module-id list, the enum or constant its permission file uses.

Save this as a new file in the app's `neo4j.migrations` folder (`<yyyymmdd>_<nnn>.ts`). It creates the two Module nodes under the Feature id passed (`IN_FEATURE`), so the sections are visible to every company with that feature.

<!-- example: examples/api/todos.migration.ts -->
```ts
import type { MigrationInterface } from "@carlonicora/nestjs-neo4jsonapi";
import { todosModuleSeedQueries } from "@carlonicora/nja-todos/seed";
import { CORE_FEATURE_ID } from "src/config/feature.ids";

export const migration: MigrationInterface[] = todosModuleSeedQueries({ featureId: CORE_FEATURE_ID });
```

Grants stay in the app's permission file: add read, create, update and delete grants for both module ids for each role. If the app keeps a map from a module to its related modules (for permission screens), add `Task` (related: `TaskComment` and each linked entity's module) and `TaskComment` (related: `Task`).

### Guards and decorators

<!-- options: apiDecorators -->

| Option | Type | Default | What it does |
|---|---|---|---|
| `controller` | `ClassDecorator[]` | `[]` | applied to the controller class, so to all its routes |
| `routes` | `Partial<Record<TodosRouteKind, MethodDecorator[]>>` | `{}` | applied to every route of that kind (`create`, `readOne`, `list`, `update`, `delete`; see the Routes table) |
| `relatedList` | `Record<string, MethodDecorator[]>` | `{}` | extra decorators for the `GET <linked endpoint>/:<key>Id/tasks` route of the relationship with that key, added after `routes.list` |

The same shape is passed for tasks (`decorators.task`) and for comments (`decorators.comment`). A guard that needs providers from an app module goes in `imports`.

**Warning.** An app that starts the library with the permission gate on (`permissions: { enforce: true }`) must pass `ModuleACL({ module: TODOS_MODULE_IDS.Task })` in `decorators.task.controller` and `ModuleACL({ module: TODOS_MODULE_IDS.TaskComment })` in `decorators.comment.controller`. The boot audit, in the API and in the worker, refuses to start when a session-guarded write route has no section.

### What the package writes to the graph

| Written | From → to | Key |
|---|---|---|
| `Task` label | | |
| `TaskComment` label | | |
| `BELONGS_TO` | Task → Company, TaskComment → Company (written by the library, company scoping) | |
| `CREATED_BY` | Task → User | `owner` |
| `ASSIGNED_TO` | Task → User | `assignee` |
| `HAS_COMMENT` | Task → TaskComment | |
| `AUTHORED_BY` | TaskComment → User | `owner` |
| each configured `relationship` | Task → entity, or entity → Task, by its `direction` | its `key` |

Code of the app that walks the graph by a fixed list of edge types (cascade deletes, locks, clones, exports, image cleanup) needs the configured edge (task → entity) and `HAS_COMMENT` (task → comments). A clone or export that throws on an unknown label must skip or handle `Task` and `TaskComment`.

### Task fields

| Field | Type | Meaning |
|---|---|---|
| `name` | text | the task's name |
| `content` | BlockNote JSON | the notes |
| `priority` | `TaskPriority` | the priority |
| `dueDate` | calendar date | the deadline |
| `startsAt`, `endsAt` | instants | the planned slot, only with `timeline: true`. Both are set or neither is, and the end is after the start; anything else is refused with 400 |
| `completed` | boolean | whether the task is done |

The slot and the due date are independent. Overdue and the matrix read only the due date.

### Events

| Event | Constant | Emitted when | Payload |
|---|---|---|---|
| `todos.task.created` | `TodosEvent.TaskCreated` | a task is created | `TodosTaskEventPayload` |
| `todos.task.updated` | `TodosEvent.TaskUpdated` | name, notes, priority, due date, start or end change | `TodosTaskEventPayload` |
| `todos.task.completed` | `TodosEvent.TaskCompleted` | `completed` flips to true, by any route | `TodosTaskEventPayload` |
| `todos.task.reopened` | `TodosEvent.TaskReopened` | `completed` flips to false, by any route | `TodosTaskEventPayload` |
| `todos.task.assignee_changed` | `TodosEvent.TaskAssigneeChanged` | the assignee is set, changed or cleared, by any route | `TodosTaskEventPayload` |
| `todos.task.links_changed` | `TodosEvent.TaskLinksChanged` | a configured link is added or removed | `TodosTaskEventPayload` |
| `todos.task.deleted` | `TodosEvent.TaskDeleted` | a task is deleted | `TodosTaskEventPayload` |
| `todos.comment.created` | `TodosEvent.CommentCreated` | a comment is added | `TodosCommentEventPayload` |
| `todos.comment.updated` | `TodosEvent.CommentUpdated` | a comment is edited | `TodosCommentEventPayload` |
| `todos.comment.deleted` | `TodosEvent.CommentDeleted` | a comment is deleted | `TodosCommentEventPayload` |

`TodosTaskEventPayload`:

| Field | Type | Meaning |
|---|---|---|
| `task` | `Task` | the task after the change; before it, for `deleted` |
| `previous` | `Task \| undefined` | the task before the change; absent on `created` |
| `actorId` | `string` | the user who made the change |
| `companyId` | `string` | the company of the task |
| `changes` | `string[]` | names of the changed fields and link keys |

`TodosCommentEventPayload`:

| Field | Type | Meaning |
|---|---|---|
| `comment` | `TaskComment` | the comment after the change; before it, for `deleted` |
| `previous` | `TaskComment \| undefined` | the comment before the change; present on `updated` only |
| `taskId` | `string` | the task the comment belongs to |
| `actorId` | `string` | the user who made the change |
| `companyId` | `string` | the company of the task |
| `changes` | `string[]` | names of the changed fields (`content` on `updated`); empty on `created` and `deleted` |

A listener:

<!-- example: examples/api/task-activity.listener.ts -->
```ts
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
```

Events go through `@nestjs/event-emitter`. An app whose root module is built with the library's app module factory has it already (`EventEmitterModule.forRoot()` in `bootstrap/app.module.factory.ts`); an app that builds its own root module imports `EventEmitterModule.forRoot()` itself. A listener is an ordinary provider of any app module.

### Notifications and emails

| Job | Fired when | Who is told |
|---|---|---|
| `task_assigned` | a task gets an assignee who is not the actor: on create, or on any later change of assignee | the new assignee |
| `task_completed` | a task is completed | assignee, creator and every comment author, minus the actor |
| `task_commented_on` | a comment is added | the same set, minus the actor |

Before anything is sent, each recipient is checked against the read rule as that user, with their own roles. Someone who can no longer see the task is not told. If one recipient's check fails, that person is skipped, a warning is logged, and the others are still told.

Each recipient gets an in-app notification (its link is `taskPath`), a push if they have a subscription, a websocket message, and an email (`taskAssigned`, `taskCompleted`, `taskCommented`) in the recipient's saved language (a recipient with none gets the language of the request that caused it, then the email default locale), addressed by the recipient's name. The emails print no app name of their own: the app's `header` and `footer` partials carry the brand. The jobs run on the queue `nja-todos` (`TODOS_QUEUE`), processed only in the worker. A job delivered twice notifies nobody twice.

**Overriding a template.** Put a file with the same name in the app's `templates/email/<locale>/`: the app folder is searched before the package's. Start from the package's copy in `node_modules/@carlonicora/nja-todos/templates/email/<locale>/` and keep the variables it uses.

**Overriding an API text.** Add the key to the app's API translations, namespace `todos` (file `<locale>/todos.json`). The app's keys win.

| Key (namespace `todos`) | Used for |
|---|---|
| `notification.task_assigned.title` | push title of `task_assigned` |
| `notification.task_assigned.message` | push body of `task_assigned` |
| `notification.task_completed.title` | push title of `task_completed` |
| `notification.task_completed.message` | push body of `task_completed` |
| `notification.task_commented_on.title` | push title of `task_commented_on` |
| `notification.task_commented_on.message` | push body of `task_commented_on` |
| `notification.unknown_actor` | the actor's name when the actor cannot be read |
| `email.taskAssigned.subject` | subject of the `taskAssigned` email |
| `email.taskCompleted.subject` | subject of the `taskCompleted` email |
| `email.taskCommented.subject` | subject of the `taskCommented` email |

The texts of the notification bell are web messages (see Texts).

## 4. Wiring the web app

### Register the modules

<!-- example: examples/web/todos.modules.ts -->
```ts
import { TaskCommentModule, TaskModule } from "@carlonicora/nja-todos/web/core";
import { moduleFactory } from "@/config/moduleFactory";

// Spread into the object your bootstrapper registers, under exactly these two keys.
export const todosModules = {
  Task: TaskModule(moduleFactory, { pageUrl: "/tasks" }),
  TaskComment: TaskCommentModule(moduleFactory),
};
```

Spread `todosModules` (or write the two entries) into the object the app registers with `ModuleRegistry` and `DataClassRegistry`. The keys must be `Task` and `TaskComment`; the module names are `tasks` and `taskcomments`.

The package does not touch the library's module typings. The app types `Task` and `TaskComment` in its own `AppModuleDefinitions` augmentation, like its other modules; an augmentation derived from the registered modules object picks them up with no edit.

`TaskModule` options:

<!-- options: webTaskModule -->

| Option | Type | Default | What it does |
|---|---|---|---|
| `feature` | `string` | none | feature id the module belongs to |
| `pageUrl` | `string` | none | the standalone tasks page; set it only when the app has one |

`TaskCommentModule` takes `feature` only:

<!-- options: webTaskCommentModule -->

| Option | Type | Default | What it does |
|---|---|---|---|
| `feature` | `string` | none | feature id the comment module belongs to |

### Styles

The components style themselves with Tailwind classes, and Tailwind only generates the classes it finds in the files it scans. Add the package to the app's stylesheet next to the library's `@source` lines, or classes used only by the package are missing (the comment box's button, for one, cannot be clicked). The package publishes `dist` only, so production scans the compiled files:

```css
/* workspace submodule, in development */
@source "../../../../packages/nja-todos/src/web/**/*.{ts,tsx}";
/* npm package, in production */
@source "../../node_modules/@carlonicora/nja-todos/dist/web/**/*.{js,mjs}";
```

The paths are relative to the stylesheet; these two fit `apps/web/src/app/globals.css`.

### Configure the package

`configureTodos` is safe on the server. Call it where the app's other `configure…` calls live, in the file loaded both on the server and in the browser. The configuration is kept on `globalThis`, so the two builds of the package share it.

<!-- example: examples/web/todos.config.ts -->
```ts
import { configureTodos } from "@carlonicora/nja-todos/web/core";
import { Modules } from "@carlonicora/nextjs-jsonapi/core";

configureTodos({
  relationships: [
    {
      key: "project",
      module: () => Modules.Project,
      cardinality: "one",
      required: true,
      immutable: true,
      project: true,
    },
    { key: "people", module: () => Modules.Person, cardinality: "many", dtoKey: "persons" },
    { key: "sourceDocument", module: () => Modules.Document, cardinality: "one", readOnly: true },
  ],
  taskPath: (task) => `/projects/${task.related("project")?.id}/tasks?task=${task.id}`,
  pageUrl: "/tasks",
  timeline: true,
});
```

<!-- options: webConfig -->

| Option | Type | Default | What it does |
|---|---|---|---|
| `relationships` | `TodosWebRelationshipConfig[]` | required | the same links as on the API, by the same keys |
| `taskPath` | `(task: TaskInterface) => string \| undefined` | none | path that opens a task. Without it, or when it returns `undefined` for a task, the editor shows no "Copy link" |
| `pageUrl` | `string` | none | the standalone tasks page. With it, deleting a task from an editor with no `scope` returns to that page; an editor opened on a record's page (with `scope`) stays where it is. With it, the unscoped page also gets the Tasks breadcrumb and title; a scoped page keeps its record page's breadcrumb and title. Without it the package renders no link to a module page (no breadcrumb, no redirect after delete) |
| `timeline` | `boolean` | `false` | shows the Timeline view and the Start and End fields of the editor. Set the same value on the API |

Each entry of `relationships`:

<!-- options: webRelationship -->

| Option | Type | Default | What it does |
|---|---|---|---|
| `key` | `string` | required | the relationship key, as on the API |
| `module` | `() => ModuleWithPermissions` | required | the linked module. A function, because `Modules.X` cannot be read before bootstrap |
| `cardinality` | `"one" \| "many"` | required | as on the API |
| `required` | `boolean` | `false` | the editor will not create a task without it. A `one` link: Create stays disabled until it is filled, and is hidden on a page that can neither prefill it (scope) nor pick it (selector) |
| `immutable` | `boolean` | `false` | its selector is disabled once the task is saved |
| `readOnly` | `boolean` | `false` | shown, never sent |
| `dtoKey` | `string` | `key` | relationship name in request bodies, as on the API |
| `label` | `(entity: ApiDataInterface) => string` | the record's `name` | the text that names a linked record in the list, the matrix, the timeline and the editor, for records that have no `name` |
| `project` | `boolean` | `false` | this link's records are projects: the Timeline view gives each one a row. Several links can be projects |

Selectors and editor options are client code, so they are set apart with `configureTodosUi`, from a client file the app's layout renders once (the selector itself is shown under "Deep links, read-only users and selectors"). Render `<TodosUiSetup />` once inside the app's client providers:

<!-- example: examples/web/TodosUiSetup.tsx -->
```tsx
"use client";

import { configureTodosUi } from "@carlonicora/nja-todos/web";
import { ProjectTaskSelector } from "@/features/project/components/ProjectTaskSelector";

configureTodosUi({
  selectors: { project: ProjectTaskSelector },
  useEditorProps: ({ scope }) => ({
    enableMentions: true,
    mentionSearchParams: scope ? { [scope.key]: scope.id } : {},
  }),
});

export function TodosUiSetup(): null {
  return null;
}
```

<!-- options: webUi -->

| Option | Type | Default | What it does |
|---|---|---|---|
| `selectors` | `Record<string, ComponentType<TaskRelationshipSelectorProps>>` | `{}` | by relationship key, the component the editor shows to pick that link. A link with no selector, or fixed by the page, shows none |
| `useEditorProps` | `(context: { task?: TaskInterface; scope?: TaskScope }) => Record<string, unknown>` | none | a hook (it may call other hooks) that the notes and comment editors call. Its props, such as mention search, are spread after the package's own on `BlockNoteEditorContainer` |
| `linkPicker` | `ComponentType<TaskLinkPickerProps>` | none | one component that picks every link. When set, the editor shows it instead of all the `selectors` (see One picker for every link) |

### Texts

<!-- example: examples/web/i18n/request.ts -->
```ts
import { mergeMessages } from "@carlonicora/nextjs-jsonapi/core";
import libraryEn from "@carlonicora/nextjs-jsonapi/messages/en.json";
import libraryIt from "@carlonicora/nextjs-jsonapi/messages/it.json";
import todosEn from "@carlonicora/nja-todos/messages/en.json";
import todosIt from "@carlonicora/nja-todos/messages/it.json";
import en from "../../messages/en.json";
import it from "../../messages/it.json";

// Library first, then nja-todos, then the app: the app overrides any package text.
export const MESSAGES = {
  en: mergeMessages(mergeMessages(libraryEn, todosEn), en),
  it: mergeMessages(mergeMessages(libraryIt, todosIt), it),
};
```

The package ships the `task` and `taskcomment` namespaces and `notification.task_assigned`, `notification.task_completed` and `notification.task_commented_on` (`title`, `description`, `buttons.action`), in `en` and `it`. Merge them between the library's messages and the app's, so the app overrides any of them.

If the app has a translation check that resolves keys against messages and scans sources, add the package's messages folder as a fallback and its `src/web` (or `dist/web`) as a scanned folder.

| Key | Who provides it |
|---|---|
| `entities.tasks` | the app |
| `entities.taskcomments` | the app |
| `entities.<module name>` for each linked module, such as `entities.projects` | the app |

Labels use the ICU plural form `{count, plural, =1 {…} other {…}}`.

### Mount a page

**A page of tasks linked to one entity.** Render it from the app's page for that entity, the way the app renders its other screens. Its views are "Tasks", "Matrix" and, with `timeline: true`, "Timeline". A new task gets the page's entity prefilled and its selector hidden.

<!-- example: examples/web/ProjectTasksScreen.tsx -->
```tsx
"use client";

import { TaskEditor, TaskListContainer, TaskProvider, useTaskDeepLink } from "@carlonicora/nja-todos/web";
import type { TaskScope } from "@carlonicora/nja-todos/web/core";

function ProjectTaskDeepLink({ scope }: { scope: TaskScope }): null {
  useTaskDeepLink({ scope });
  return null;
}

export function ProjectTasksScreen({ projectId }: { projectId: string }) {
  const scope: TaskScope = { key: "project", id: projectId };

  return (
    <TaskProvider scope={scope}>
      <ProjectTaskDeepLink scope={scope} />
      <TaskListContainer scope={scope} />
      <TaskEditor />
    </TaskProvider>
  );
}
```

**Inside a record's page, such as a tab.** Render `RecordTasks` with the record as `scope`: `<RecordTasks scope={{ key: "project", id }} />`. It holds the list, the matrix, the timeline, the editor and the `?task=<id>` link, with no page container of its own, and links a new task to the record. Its view is kept in the address as `?tasksView=list`, `?tasksView=matrix` or `?tasksView=timeline`, so the page's own `?tab=` is left alone. It renders nothing for a user without Read on Tasks.

**A standalone page of the current user's tasks.** Render `UserTasksScreen` from the app's page (here `/tasks`). Its views are "Assigned", "Created", "Matrix" and, with `timeline: true`, "Timeline". It opens `?task=<id>`. Set `pageUrl` in `configureTodos` and in `TaskModule`.

<!-- example: examples/web/TasksPage.tsx -->
```tsx
import { UserTasksScreen } from "@carlonicora/nja-todos/web";

export default function TasksPage() {
  return <UserTasksScreen />;
}
```

The page has no scope, so a new task's links are picked in the editor with the selectors the app injects through `configureTodosUi({ selectors })`. Register a selector for every `required` `one` link, or set `linkPicker`: Create stays disabled until it is picked. When a required `one` link has no selector, Create is hidden on the page, because the editor could never create that task.

`useTaskDeepLink` must run inside `TaskProvider`.

**Turn the timeline on.** The timeline is off by default. Set `timeline: true` in both `TodosModule.forRoot` and `configureTodos` to get the Timeline view and a task's start and end. With it off:

- the web shows neither the view nor the Start and End fields, and `?tab=timeline` opens the first view;
- a task has no `startsAt` and no `endsAt` in the API, and the assistant does not know them. A request that sends either, or `windowFrom` and `windowTo`, is refused with 400;
- nothing stored is deleted. Slots saved while it was on come back when it is on again.

**The Timeline view.** It shows tasks as bars across two weeks, six weeks or six months. A task with a start and an end covers the days between them. A task with only a due date is a one-day bar on that date, and a task with neither is not shown. A user with write permission on Tasks can drag a bar with a mouse or a pen to change its dates. Rows come from the links flagged `project: true` in `configureTodos`: one group per flagged link, one row per record, and a "No project" row for the tasks linked to none. A task linked to two projects is in both rows. With no link flagged, or on the page of a record whose own link is flagged, the view shows one row with all the tasks.

| Component or hook | Props |
|---|---|
| `TaskProvider` | `{ children: ReactNode; scope?: TaskScope }`. `scope` prefills the link of a new task |
| `TaskListContainer` | `{ scope?: TaskScope; user?: UserInterface; nameBadges?: TaskNameBadges; embedded?: boolean }`. With `scope`, views "list" and "matrix"; with `user`, "assigned", "created" and "matrix"; "timeline" is added to both with `timeline: true`. `nameBadges` (`(task: TaskInterface) => ReactNode`) renders extra badges after each task name in the list. `embedded` drops the page container and keeps the view in `?tasksView=` instead of `?tab=` |
| `TasksList` | `{ scope?: TaskScope; user?: UserInterface; type?: "assigned" \| "created"; headerControl?: ReactNode; limit?: number; fullWidth?: boolean; nameBadges?: TaskNameBadges }` |
| `EisenhowerMatrixBoardTab` | `{ scope?: TaskScope; user?: UserInterface; headerControl?: ReactNode }` |
| `TaskTimelineTab` | `{ scope?: TaskScope; user?: UserInterface; headerControl?: ReactNode }`. Needs `timeline: true` on the API |
| `TaskCreateButton` | `{ defaults?: NewTaskDefaults \| (() => NewTaskDefaults) }`. `defaults.dueDate` prefills the due date of the new task; a function is asked at the click |
| `TaskEditor` | `{ extraTabs?: Array<{ key: string; label: string; content: (task: TaskInterface) => ReactNode }> }`. `extraTabs` adds tabs after "Comments" |
| `RecordTasks` | `{ scope: TaskScope; nameBadges?: TaskNameBadges }`. The tasks of one record, for use inside its page |
| `UserTasksScreen` | none. The current user's tasks: `TaskProvider` with no scope, `useTaskDeepLink`, `TaskListContainer` with `user` and `TaskEditor`. Renders nothing without a current user |
| `useTaskDeepLink` | `(params?: { scope?: TaskScope }) => void`. Reads `?task=<id>` |

### Deep links, read-only users and selectors

**Deep links.** `?task=<id>` on the page opens that task's editor, and closing the editor removes the parameter. On a page with a scope, the task opens when any of its links under that key is the page's record. A task that is gone, or outside the page's scope, shows the standard "not found" toast and the parameter is removed. Opening a task from a row or a card does not change the URL.

**Read-only users.** A user without write permission on Tasks sees the list, the board and the timeline without Create, without the complete ticks, without inline changes and without dragging. Opening a task shows the editor with every field disabled and no complete or delete controls. Comments are readable; adding, editing and deleting them needs write permission on Task Comments.

**Selectors.** A selector picks the entity of one relationship in the editor:

<!-- example: examples/web/ProjectTaskSelector.tsx -->
```tsx
"use client";

import { EntitySelector } from "@carlonicora/nextjs-jsonapi/components";
import { Modules } from "@carlonicora/nextjs-jsonapi/core";
import type { TaskRelationshipSelectorProps } from "@carlonicora/nja-todos/web";
import { useTranslations } from "next-intl";
import type { ProjectInterface } from "@/features/project/data/ProjectInterface";
import { ProjectService } from "@/features/project/data/ProjectService";

export function ProjectTaskSelector({ form, id, disabled, onChange }: TaskRelationshipSelectorProps) {
  const t = useTranslations();

  return (
    <EntitySelector<ProjectInterface>
      id={id}
      form={form}
      module={Modules.Project}
      retriever={(params) => ProjectService.findMany(params)}
      label={t("entities.projects", { count: 1 })}
      disabled={disabled}
      onChange={onChange}
    />
  );
}
```

The editor passes `form`, `id` (the form field), `relationship`, `disabled` and `onChange`. The field (`related.<key>`) holds `{ id, name? }` for a `one` link and an array of those for a `many` link, which is what the library's `EntitySelector` and `EntityMultiSelector` store by default. Register the selector under its key in `configureTodosUi({ selectors })`.

**One picker for every link.** An app with many linked types can replace the per-type selectors with one component:

<!-- example: examples/web/link-picker.tsx -->
```tsx
"use client";

import { configureTodosUi, type TaskLinkPickerProps } from "@carlonicora/nja-todos/web";
import { Button, Input } from "@carlonicora/nextjs-jsonapi/components";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import type { ProjectInterface } from "@/features/project/data/ProjectInterface";
import { ProjectService } from "@/features/project/data/ProjectService";

function LinkPicker({ value, relationships, disabled, onChange }: TaskLinkPickerProps) {
  const t = useTranslations();
  const [search, setSearch] = useState("");
  const [projects, setProjects] = useState<ProjectInterface[]>([]);
  const mayPickProject = !disabled && relationships.some((relationship) => relationship.key === "project");

  useEffect(() => {
    let current = true;
    if (!search || !mayPickProject) setProjects([]);
    else void ProjectService.findMany({ search }).then((found) => current && setProjects(found));
    return () => {
      current = false;
    };
  }, [search, mayPickProject]);

  const pick = (project: ProjectInterface) => {
    // The project link is a "one" link, so a new choice replaces the old one.
    onChange({ ...value, project: [{ id: project.id, name: project.name }] });
    setSearch("");
  };

  return (
    <div className="flex flex-col gap-y-2">
      {relationships.map(({ key }) =>
        (value[key] ?? []).map((link) => (
          <Button
            key={`${key}-${link.id}`}
            variant="outline"
            disabled={disabled}
            onClick={() => onChange({ ...value, [key]: value[key].filter(({ id }) => id !== link.id) })}
          >
            {link.name} ×
          </Button>
        )),
      )}
      {mayPickProject && (
        <Input
          value={search}
          placeholder={t("entities.projects", { count: 1 })}
          onChange={(event) => setSearch(event.target.value)}
        />
      )}
      {projects.map((project) => (
        <Button key={project.id} variant="ghost" onClick={() => pick(project)}>
          {project.name}
        </Button>
      ))}
    </div>
  );
}

configureTodosUi({ linkPicker: LinkPicker });
```

| Prop | Meaning |
|---|---|
| `value` | the chosen records by relationship key, each `{ id, name }`, always as arrays. For a `one` link the last item of the array is the one saved. The page's own record is left out |
| `relationships` | the links this user may change now. An `immutable` link of a saved task is not in it, and neither is a `one` link that the page's own record fills |
| `disabled` | true when the editor is read-only |
| `onChange` | takes the whole new `value`. The editor adds the page's own record back before saving |

**Notes that are not clean JSON.** Notes and comments are stored as BlockNote JSON. A stored value that is not a list of blocks, such as plain text, is shown as one paragraph with that text, and JSON encoded twice is decoded. Neither breaks the task or its list. The next save of that text writes clean JSON.

### What the web entries export

`@carlonicora/nja-todos/web/core`:

- `configureTodos`, `getTodosConfig`, `getLinkedLabel` (the text of a linked record, by its `label` option), `getProjectRelationships` (the links flagged `project`), and the types `TaskScope`, `TodosWebConfig`, `TodosWebRelationshipConfig`
- `Task`, `TaskInterface`, `TaskInput`, `TaskFields`, `TaskService`, `TaskListParams`
- `isTaskOverdue(task, now)`: true when the task is not completed and its due date is before today; false while `now` is undefined (server render)
- `dueDateDay(dueDate)`: the calendar day of a due date as `YYYY-MM-DD`, the same in every time zone
- `TaskComment`, `TaskCommentInterface`, `TaskCommentInput`, `TaskCommentService`
- `TaskModule`, `TaskCommentModule`
- the shared constants: `TaskPriority`, `TODOS_MODULE_IDS`, `TASK_ENDPOINT`, `TASK_COMMENT_ENDPOINT`, `TaskCompletedFilter`, `TodosNotificationType`, `TodosEvent`

`@carlonicora/nja-todos/web`:

- contexts and hooks: `TaskProvider`, `useTaskContext`, `useRefreshOnTaskEditorClose`, `useTaskDeepLink`, `TaskCommentProvider`, `useTaskCommentContext`, `useTaskTableStructure`, `useTaskOverdueParam`
- components: `TaskEditor`, `TaskDeleter`, `TaskCommentList`, `TaskCommentEditor`, `TasksList`, `TaskListContainer`, `TaskViewSwitcher`, `TaskListFilters`, `TaskPriorityFilter`, `TaskCreateButton`, `RecordTasks`, `UserTasksScreen`, `EisenhowerMatrixBoard`, `EisenhowerMatrixBoardTab`, `EisenhowerIcon`, `TaskMatrixCard`, `TaskTimelineTab`
- helpers: `getEisenhowerQuadrant`, `getTaskPrioritiesSelectOptions`
- client configuration: `configureTodosUi`, `getTodosUiConfig`, `useTodosEditorProps`
- types: `NewTaskDefaults`, `TaskViewMode`, `EisenhowerQuadrant`, `TodosUiConfig`, `TaskRelationshipSelectorProps`, `TaskLinkPickerProps`, `TaskLinkValue`

## 5. Worked example: tasks of a project

An app has a `Project` entity and wants tasks that may belong to a project, a standalone "My tasks" page, and a project picker in the editor.

| Step | API | Web |
|---|---|---|
| Link declared | a `relationships` entry in `forRoot`, key `project` | a `relationships` entry in `configureTodos`, key `project` |
| Picker | none | `ProjectTaskSelector` in `configureTodosUi` |
| Routes and screens | `GET projects/:projectId/tasks` | `ProjectTasksScreen` with `scope={{ key: "project", id }}` |
| Standalone page | `GET users/:userId/tasks` | `UserTasksScreen`, `pageUrl: "/tasks"` |
| Permissions | `ModuleACL` on both controllers, grants, the seed migration | the modules `Task` and `TaskComment` |
| Texts | the API texts ship with the package | `entities.projects`, `entities.tasks`, `entities.taskcomments` |
| Graph code | add `PART_OF` from `Task` and `HAS_COMMENT` to any fixed edge list that deletes or copies a project's children | none |

The API side:

<!-- example: examples/worked/project.todos.module.ts -->
```ts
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
```

The link is optional (`required` is unset), so tasks without a project still show, and the picker can change or clear it. `taskPath` points at the standalone page because a task may have no project. The link's `access` function lets the project's members see the project's tasks, besides each task's creator and assignee (see Who sees a task).

The web configuration:

<!-- example: examples/worked/project.todos.config.ts -->
```ts
import { configureTodos } from "@carlonicora/nja-todos/web/core";
import { Modules } from "@carlonicora/nextjs-jsonapi/core";

configureTodos({
  relationships: [{ key: "project", module: () => Modules.Project, cardinality: "one", project: true }],
  taskPath: (task) => `/tasks?task=${task.id}`,
  pageUrl: "/tasks",
  timeline: true,
});
```

The same link, by the same key, with the same optional cardinality; `project: true` gives each project a row in the Timeline view, and `pageUrl` names the standalone page.

The picker:

<!-- example: examples/worked/project.todos.ui.tsx -->
```tsx
"use client";

import { configureTodosUi } from "@carlonicora/nja-todos/web";
import { ProjectTaskSelector } from "@/features/project/components/ProjectTaskSelector";

configureTodosUi({ selectors: { project: ProjectTaskSelector } });

export function TodosUiSetup(): null {
  return null;
}
```

`ProjectTaskSelector` is the selector shown under "Deep links, read-only users and selectors", registered under the key `project`.

## 6. Releasing

1. Commit in `packages/nja-todos` with a conventional-commit message and push to `master` of `carlonicora/nja-todos`.
2. The release workflow builds and publishes the next version to npm with semantic-release, and pushes the version bump commit.
3. In the app, pull the submodule to that commit, run `pnpm install` and `pnpm sync:versions`, and commit.

A change that needs a new library release ships the library first, then the package (raising its peer floor), then the app.
