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
