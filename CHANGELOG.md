## [1.7.1](https://github.com/carlonicora/nja-todos/compare/v1.7.0...v1.7.1) (2027-01-01)

### 🐛 Bug Fixes

* the task filters and buttons go to a new line when they do not fit, at every width and not only on phones; the rows of the timeline grow with the text size, so large text no longer overlaps; a completed task in the timeline is less faded; the task title column carries the class list-cell-wrap, for the app to style ([b54d1c3](https://github.com/carlonicora/nja-todos/commit/b54d1c3bfe4ca746045d01861a40d2d2e4747222))

## [1.7.0](https://github.com/carlonicora/nja-todos/compare/v1.6.0...v1.7.0) (2026-12-30)

### 🚀 Features

* a task list read takes a total ref and fills it with the number of tasks that match, in TaskService.findMany, findManyByRelated and findManyByUser; web/core exports isTaskOverdue and dueDateDay, so an app marks a late task by the same rule as the task list ([2594c34](https://github.com/carlonicora/nja-todos/commit/2594c34442572bf1ce587d94f52cec8a064fce0a))

## [1.6.0](https://github.com/carlonicora/nja-todos/compare/v1.5.0...v1.6.0) (2026-12-29)

### 🚀 Features

* the Timeline view and a task's start and end are off unless the app sets timeline: true, in TodosModule.forRoot and in configureTodos; without it the web shows neither the view nor the two fields, a task has no startsAt and endsAt in the API or for the assistant, and a request that sends them or a date window is refused with 400; stored dates are kept; an app that used the timeline of 1.5.0 must set the option ([0f7f10e](https://github.com/carlonicora/nja-todos/commit/0f7f10e61ae33f0e36190734ce046c098bcfb832))

## [1.5.0](https://github.com/carlonicora/nja-todos/compare/v1.4.0...v1.5.0) (2026-12-29)

### 🚀 Features

* a task can have a start and an end, and a Timeline view next to the list and the matrix shows tasks as bars over two weeks, six weeks or six months, in rows by the links flagged project: true in configureTodos; dragging a bar with a mouse or a pen moves the task, dragging an edge changes one of its dates, and a task with only a due date is a one-day bar; the API refuses a start without an end or an end that is not after the start, and the task lists take windowFrom and windowTo; closing the editor waits for a running save, so the view behind reloads what was saved; two tasks created in a row no longer get the same id, which had the second one refused; requires @carlonicora/nextjs-jsonapi 6.69.0 ([238f75a](https://github.com/carlonicora/nja-todos/commit/238f75ac61e860ad22bbd18592d5d74d05f52bfb))

## [1.4.0](https://github.com/carlonicora/nja-todos/compare/v1.3.1...v1.4.0) (2026-12-28)

### 🚀 Features

* on phones, the task filters and the view switch wrap and are 44 px tall, the pickers in a task row are 44 px, a tap on a row opens the task, and the matrix has one column; nothing changes on desktop ([a29f616](https://github.com/carlonicora/nja-todos/commit/a29f616b2c3a31d67bfb946e487cc96d985c5cf1))

## [1.3.1](https://github.com/carlonicora/nja-todos/compare/v1.3.0...v1.3.1) (2026-12-28)

### ♻️ Chores

* a code comment and a test name about the task module no longer mention another app; nothing changes for apps that use the package ([c4ebd75](https://github.com/carlonicora/nja-todos/commit/c4ebd751a7bbfb724c1396c31642b6507f2d729e))

## [1.3.0](https://github.com/carlonicora/nja-todos/compare/v1.2.1...v1.3.0) (2026-12-22)

### 🚀 Features

* a task can be seen through the records it is linked to: a link with access "record" admits whoever may read the linked record, and a grantOnly link admits readers without being shown on the task; links to records the reader cannot read are left out, kept on every save and announced by meta.hiddenLinks and a line in the editor, a new link to such a record answers 404, and a save that ends the user's own access answers 200 with no data; comments follow their task on every read, task notes go only to users with Read on tasks and are no longer searched, and a notification is sent only to people who can still see the task; TaskService gains isTaskVisible and isTaskVisibleTo; on the web, RecordTasks shows a record's tasks inside its own page, linkPicker replaces the per-type selectors with one component and label names a linked record that has no name; requires @carlonicora/nestjs-neo4jsonapi 8.61.0 and @carlonicora/nextjs-jsonapi 6.64.0 ([e6b188f](https://github.com/carlonicora/nja-todos/commit/e6b188fa917770eb09c8ef474e3ad5567b96f1c1))

## [1.2.1](https://github.com/carlonicora/nja-todos/compare/v1.2.0...v1.2.1) (2026-12-20)

### 🚨 Tests

* the specs mock the SecurityService recordAccess and recordAccessApplies methods and the services' restrictWrites, which @carlonicora/nestjs-neo4jsonapi 8.56 calls, so the suite passes against it ([2cb2166](https://github.com/carlonicora/nja-todos/commit/2cb2166606ba374342e33ad40316841a361599fa))

## [1.2.0](https://github.com/carlonicora/nja-todos/compare/v1.1.3...v1.2.0) (2026-12-12)

### 🚀 Features

* buildTaskDescriptor and buildTaskCommentDescriptor take an optional { isProjection: true }, so an app can build a copy for a tool such as generate-rbac-paths that registers neither the label nor the type and leaves TodosModule.forRoot the owner ([64b0290](https://github.com/carlonicora/nja-todos/commit/64b0290d1d42089c4f7a3d0381ca14be98b0eee6))

## [1.1.3](https://github.com/carlonicora/nja-todos/compare/v1.1.2...v1.1.3) (2026-12-03)

### 📚 Documentation

* the README lists @carlonicora/nestjs-neo4jsonapi 8.42.0 or later as the required version, matching package.json ([8b86711](https://github.com/carlonicora/nja-todos/commit/8b86711288d7bb661feb8f93b3a7dd66eadb760e))

## [1.1.2](https://github.com/carlonicora/nja-todos/compare/v1.1.1...v1.1.2) (2026-12-03)

### 🐛 Bug Fixes

* with a catalogue set, Task and TaskComment register with the graph registry together with their own services (TaskService, TaskCommentService), so the AI tools use those services; the package now needs @carlonicora/nestjs-neo4jsonapi 8.42.0 or later ([c71c3df](https://github.com/carlonicora/nja-todos/commit/c71c3dfa28f162d6c886ab9df37ae4ff64b04a52))

## [1.1.1](https://github.com/carlonicora/nja-todos/compare/v1.1.0...v1.1.1) (2026-12-02)

### ♻️ Chores

* **deps:** @types/node is now ^24.19.4, so the types match the Node 24 runtime instead of offering Node 26 APIs ([f43e00a](https://github.com/carlonicora/nja-todos/commit/f43e00ad06072124de7899eb59b21f696b67e774))

## [1.1.0](https://github.com/carlonicora/nja-todos/compare/v1.0.0...v1.1.0) (2026-12-01)

### 🚀 Features

* TaskEditor takes newTaskLinks, links a new task starts with; unlike the scope, their pickers stay shown so the user can change them ([f28139f](https://github.com/carlonicora/nja-todos/commit/f28139ff3280e11c9ff08f0a825ef2a4c2bfefd9))

## 1.0.0 (2026-11-28)

### 🚀 Features

* tasks package for nja apps: tasks linked to any record of the app, a list and an Eisenhower matrix, an editor with comments, and notifications (in-app, push, websocket and email) when a task is assigned, completed or commented on; ships the NestJS module, the Next.js components and a seed helper ([049a85d](https://github.com/carlonicora/nja-todos/commit/049a85d1455aa21d480fc5d5e60c59a815b66362))

### 🐛 Bug Fixes

* the package builds against @carlonicora/nestjs-neo4jsonapi 8.35.0, the first release with the email-template and translations folder hooks and the service methods it calls ([eecb647](https://github.com/carlonicora/nja-todos/commit/eecb64751ad10556f9116b86f6e7dcf9758f282a))
