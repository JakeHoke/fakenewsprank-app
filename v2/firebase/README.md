# Firebase security proposal for FakeNewsPrank v2

Standalone, deny-by-default draft. Models a possible v2 schema, **not** the deployed schema, compatibility or current production rules. No connection or deployment to any production project. Package test uses only demo-fnp-firebase-v2 and loopback emulators; it has no deployment command.

| Surface | Client rules | Backend obligations before release |
| --- | --- | --- |
| User draft/job views | No direct browser reads or writes, including by owner | Derive UID from verified identity, not request body; do not place internal provider payloads in owner views. Rate-limit access and mutations. |
| Credits | No direct browser reads or writes | Return only the current user’s balance through an authenticated endpoint; keep immutable ledger and payment events backend-only. Reconcile and deduplicate authenticated payment events transactionally. Never grant from redirect/client input. |
| Reports/evidence | No direct client reads or writes | Narrow submission endpoint with abuse protection; restrict staff reads, log decisions and enforce evidence retention. No automatic action from the classifier. |
| Public articles | Get only a published document with exactly the approved scalar fields; no list or write | Publish a separate sanitized projection only after auth, moderation, media checks and explicit publish action; atomically remove projection on withdrawal. Migrate historical IDs only after verifying eligibility. Collection is deliberately not the legacy article collection. Curated homepage uses approved ID lookups or a guarded backend. |
| Storage | No direct client access, even for owner | Authenticated upload gateway checks limits, type/content, ownership, and scan state. Ordinary public image route serves only approved derivatives tied to an active projection. Never issue persistent Firebase download-token URLs for private media; inventory and rotate/revoke existing long-lived URLs as needed. Handle caches and revocation for removed content. |

Rules are OR-combined; a deny-all fallback never overrides another matching allow. Privileged Firebase server SDKs bypass these rules. All private app operations go through authenticated backend endpoints that enforce ownership and return only necessary fields. Before staging, explicitly test service authorization (cross-account reads and writes, role checks, App Check where applicable, idempotent generation/publishing/webhooks, reporting abuse limits, media delivery after withdrawal), then verify IAM, service accounts, deployment isolation, secrets, logs, data retention and legacy compatibility separately. Don't hook this proposal to production domains, schema or clients as written. Policy or compliance review is separate from the rules.

## Local checks

Use Node 20+ and Java 21, install the local development dependencies, then run `npm test`. The runner invokes only the Firestore and Storage emulators. The synthetic tests seed via a rules-disabled emulator context only. They test the client rules, not Admin SDK permissions, backend endpoints, billing, or real customer data.
