## [1.1.0](https://github.com/carlonicora/nja-todos/compare/v1.0.0...v1.1.0) (2026-12-01)

### 🚀 Features

* TaskEditor takes newTaskLinks, links a new task starts with; unlike the scope, their pickers stay shown so the user can change them ([f28139f](https://github.com/carlonicora/nja-todos/commit/f28139ff3280e11c9ff08f0a825ef2a4c2bfefd9))

## 1.0.0 (2026-11-28)

### 🚀 Features

* tasks package for nja apps: tasks linked to any record of the app, a list and an Eisenhower matrix, an editor with comments, and notifications (in-app, push, websocket and email) when a task is assigned, completed or commented on; ships the NestJS module, the Next.js components and a seed helper ([049a85d](https://github.com/carlonicora/nja-todos/commit/049a85d1455aa21d480fc5d5e60c59a815b66362))

### 🐛 Bug Fixes

* the package builds against @carlonicora/nestjs-neo4jsonapi 8.35.0, the first release with the email-template and translations folder hooks and the service methods it calls ([eecb647](https://github.com/carlonicora/nja-todos/commit/eecb64751ad10556f9116b86f6e7dcf9758f282a))
