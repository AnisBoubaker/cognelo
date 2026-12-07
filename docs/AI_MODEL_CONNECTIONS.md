# AI connections and model selection

A connection stores one provider, endpoint, encrypted credential, default model, and a catalogue of model names with `generation` or `embedding` purpose. Configure it in **Settings → AI agents**. Additional model names are entered one per line; they share the saved token. Editing model names with the token field blank preserves the existing encrypted credential. Public responses contain only names, configuration and a `hasApiKey` flag.

Existing connections and API clients remain compatible: `model` is still the default; an empty legacy `models` catalogue resolves that generation model. Legacy OpenAI/Codex connections additionally offer `text-embedding-3-small`. Explicit catalogues determine the choices thereafter. Configure only models supported by the endpoint and credential; model names are not discovered remotely.

## Consumers

| Consumer | Selection |
| --- | --- |
| Activity generation, variations, reference solutions, tests, rubrics, knowledge suggestions, subject graphs, link summaries | Account question-authoring connection plus optional `questionAuthoringModel` |
| Course student support | `studentSupportAiAgentConnectionId` plus optional `studentSupportAiAgentModel` |
| Automatic formative/summative feedback and AI grading | Dedicated course `assessmentFeedbackAiAgentConnectionId` plus optional `assessmentFeedbackAiAgentModel`, gated by `automaticFeedbackEnabled` |
| Homework challenge generation and required-function AI selection | Explicit homework generation choice, otherwise the course staff authoring preference |
| Prepared material indexes and semantic queries | Course-wide embedding choice in Course settings → AI; semantic queries use the model pinned with the prepared reference snapshot |

The account and course screens use separate connection and model selectors. Omitted model overrides retain the connection default. Core resolvers return a connection with its effective model, so consumers retain the same provider transport and credential handling. Personal selection remains limited to one's own or shared enabled connections. No connection secret is copied into preferences, activity configuration, snapshots, browser responses, or audit events.

Course embedding preferences have an independent Save/Cancel boundary and manager-only route, persisted in `CourseMaterialEmbeddingSettings`. An absent explicit choice retains the course staff default. Changes invalidate future preparation while enabled activities and existing hand-ins keep their pinned references. See [shared activity references](ACTIVITY_MATERIAL_REFERENCES.md).

## Imported credentials

AI credentials are encrypted with the instance's `EMAIL_CREDENTIALS_ENCRYPTION_KEY`. Copying a database into an instance with a different key preserves the encrypted value but makes it unreadable. Enabling the connection or seeing `hasApiKey: true` confirms neither decryptability nor provider access. A failed decryption raises `CREDENTIAL_UNAVAILABLE` before contacting the provider and appears as `SYS-006` in the browser.

Keep the destination instance key stable: it also protects mail and runner credentials. Restore the affected AI credential by entering it again through Settings, or, when both instance keys are available to the operator, decrypt its `ai-v1` envelope with the source key and re-encrypt it with the destination key using the AI credential helpers. Preserve the connection identity and model preferences. After recovery, verify decryption and provider access with a fixed connectivity prompt that contains no saved activity content. See [service credential security](SECURITY_BOUNDARIES.md#service-credentials-and-model-connections).

## AI actions in Test activity editors

Core Test code automatically supplies earlier saved questions, relevant private reference solutions and explanatory materials to AI actions in contained activity editors, including page numbers and same-page relationships. The existing account/model selection still applies. See [Test AI authoring context](TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#ai-authoring-context).

## Providers

OpenAI and Codex connections use the OpenAI-compatible Responses and embeddings endpoints. Ollama uses `/api/chat` and `/api/embed`, including an optional saved bearer token. Claude uses its Messages endpoint for generation; Anthropic has no native embedding model, so indexing requires a separate embedding-capable connection. A custom compatible endpoint must expose the requested API and model.

Prepared embedding identity includes protocol, normalized endpoint, embedding model and dimensions, excluding the question-generation model and credential. Changing a generation choice does not invalidate indexes. Endpoint changes cannot silently redirect frozen work. Removing or disabling a connection can block outstanding work; historical snapshots can retain a removed catalogue model name while continuing to enforce credential access and endpoint identity.

See [material services](MATERIAL_EMBEDDING_SERVICES.md) and the [homework workflow](CODING_HOMEWORK_SUBMISSION_WORKFLOW.md) for indexing and submission invariants.

## Migration

`202611020001_ai_connection_models` adds default-empty JSON fields `AiAgentConnection.models` and `ContentMaterialIndex.embeddingConfig`. Run `npm run db:migrate:all` and regenerate clients with the normal upgrade procedure. Existing default models, encrypted credentials, preference IDs and prepared indexes are preserved; no new environment variable is required.

`202611060001_course_material_embedding_settings` adds the independent course-owned embedding selection and audit path. Apply through the same migration command and regenerate clients. Existing prepared snapshots remain unchanged; no environment variable changes.
