# Cognelo

Cognelo is a modular intelligent tutoring system for programming education. The platform is a TypeScript monorepo with separate Next.js API and web applications, PostgreSQL/Prisma persistence, and explicit activity and course-content plugin boundaries.

For the public project overview, visit [cognelo.org](https://cognelo.org/).

## Start Here

- [Activity authoring UI](docs/ACTIVITY_AUTHORING_UI.md): shared teacher editing sections and responsive layouts.
- [Documentation index](docs/README.md): choose only the documents relevant to the task.
- [Architecture](docs/ARCHITECTURE.md): stable system boundaries and repository layout.
- [Project memory](docs/PROJECT_MEMORY.md): short cross-cutting invariants and easy-to-miss constraints.
- [Platform details](docs/reference/PLATFORM_DETAILS.md): exhaustive product, API, setup, seed, and UI reference formerly kept in this README.
- [Required teacher grading reviews](docs/GRADING_REVIEWS.md): reusable review requests, publication gates and final-grade resolution.
- [Activity IP controls](docs/ACTIVITY_IP_CONTROLS.md): IP-change signals and allowed address ranges.
- [Automatic activity targets](docs/ACTIVITY_KNOWLEDGE_TARGETS.md): selecting existing concepts and skills from saved activity content.
- [Teacher evaluation flags](docs/EVALUATION_FLAGS.md): reusable warning icons, teacher confirmation/overrides and research history, including ungraded work.
- [Plugin authoring handbook](docs/plugin-authoring/README.md): activity and content-type plugin development.

Plugin-specific behavior belongs with the plugin:

- activity plugins: `packages/plugin-activities/plugin-*`
- content-type plugins: `packages/plugin-content-types/plugin-*`

Each plugin README is an entry point. Its `PROJECT_MEMORY.md` contains only durable implementation constraints and links to deeper plugin references when needed.

## Repository Map

```text
apps/
  api/                  Next.js API
  web/                  Next.js frontend
packages/
  activity-sdk/         Activity plugin contracts and registries
  activity-ui/          Shared activity UI
  content-type-sdk/     Content-type plugin contracts and registries
  plugin-registry/      Installed-plugin composition root
  contracts/            Shared Zod schemas and DTOs
  core/                 Shared services and authorization
  db/                   Core Prisma schema, migrations, and client
  plugin-activities/    Activity plugins
  plugin-content-types/ Content-type plugins
docs/                    Architecture, operations, plans, and references
tests/e2e/               Integrated Playwright user flows
scripts/db-seed.ts       Development/demo seed composition
```

## Local Development

Requirements are Node.js, npm, Docker, and Docker Compose.

```bash
npm run local:configure
docker compose up -d db
npm install
npm run db:migrate:all
npm run db:seed
npm run dev
```

`npm run db:migrate` is a safe alias for `npm run db:migrate:all`. Do not run
raw `prisma migrate dev` against this shared database: plugin-owned tables are
managed separately and would be incorrectly reported as schema drift.

The web app uses `http://localhost:3000`; the API uses `http://localhost:3001`.

Some plugins need additional services:

- Programming Exercises: build and start the hardened Judge0 services described in [Platform details](docs/reference/PLATFORM_DETAILS.md#run-locally).
- Web Design Coding Exercises: set a dedicated `WEB_DESIGN_RUNNER_TOKEN` in `.env`, enter the same Bearer credential in **Settings → Runners**, then run `npm run dev:runner -- --build`. See the [runner contract](packages/plugin-activities/plugin-web-design-coding-exercises/docs/REFERENCE.md#docker-runner).
- Programming Homework: challenge questions use the activity generation model and course-wide embedding model in [AI connections](docs/AI_MODEL_CONNECTIONS.md), plus the API background worker. PDF material indexing and assignment-grounded test generation need Poppler (`pdftotext`). File-only hand-in and manual rubric grading require no AI setup. Optional C and Python function tests use the configured Judge0 runner. Optional teacher AI assessment uses the course assessment-feedback model. See [homework setup](packages/plugin-activities/plugin-coding-homework-grader/README.md) and [material services](docs/MATERIAL_EMBEDDING_SERVICES.md).

Teacher answer PDF/ZIP exports and optional [student course exports](docs/STUDENT_COURSE_EXPORTS.md) use an API-side Chromium renderer. See [answer exports](docs/ANSWER_EXPORTS.md#runtime-installation) for browser and font setup.

Student course exports support site-wide or teacher-customized usage rights, a separate rights document in the course teaching language, student attribution on generated pages and an optional Confidential watermark. Original downloaded files stay unchanged.

## Verification

```bash
npm run lint
npm run architecture:check
npm run typecheck
npm test
npm run test:e2e
```

See [Browser user flows](tests/e2e/README.md) for service prerequisites, environment overrides and [AI fixture isolation](tests/e2e/README.md#ai-fixture-isolation). Test providers must not replace shared account AI defaults.

## Operations

- [System error codes and administrator logs](docs/SYSTEM_ERRORS.md)
- [Install on Ubuntu with Apache](docs/DEPLOYMENT_UBUNTU_APACHE.md)
- [Upgrade and rollback](docs/DEPLOYMENT_UPGRADE_UBUNTU_APACHE.md)
- [Security boundaries and upgrades](docs/SECURITY_BOUNDARIES.md)
- [Release notes template](docs/RELEASE_NOTES_TEMPLATE.md)

Public deployment guides use reserved example domains and generic instance identifiers. Keep the real infrastructure inventory in private operator notes outside Git.

Production changes must follow the backup, isolated production-clone rehearsal, authorization, and rollback gates in those runbooks. Functional/browser tests and synthetic data stay in local/preprod environments; production validation is read-only unless the user explicitly requests production browser testing for a specific scope.

## Documentation Rule

Keep this file navigational. Put detailed behavior in the owning topical document or plugin package, and keep `PROJECT_MEMORY.md` files limited to decisions that future work could easily violate. Update the [documentation index](docs/README.md) whenever a document is added, moved, or changes purpose.
