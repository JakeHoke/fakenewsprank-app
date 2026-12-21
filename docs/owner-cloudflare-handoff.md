# Owner-run Cloudflare handoff

This is a deployment runbook for a reviewed release, **not permission to deploy**. The current v2 Worker is a prototype: its default export intentionally returns 503 for private routes until the staging adapters exist. Do not route live traffic to it.

## Keep Cloudflare separate

- The owner controls Cloudflare account access, staging and production deployments, routes, DNS, WAF and Access. Do not give an agent or its environments an API token, login session, or deploy-capable secret.
- Do not enable Cloudflare Git auto-deploys from a GitHub branch agents can modify. Review a specific commit and deploy that reviewed commit from an owner-controlled checkout. Keep credentials outside the repo and agent runners.
- Before staging, the release packet identifies the exact commit, versions, build output, configuration diff, test results, limits, environment/binding names (no values), and rollback target. Review the Worker config and install/build scripts before running them in an authenticated environment.

## Staging, before any domain changes

1. Review the commit and test it without credentials first. In the current draft, run:
   ```sh
   node --test v2/worker.test.mjs v2/consent/consent.test.mjs v2/posthog/posthog-capture.test.mjs
   npx wrangler@4.176.1 deploy --dry-run --config v2/wrangler.jsonc
   ```
   Run the separate Firebase demo rules tests as described under `v2/firebase`. The dry run builds locally; it does not verify hosted bindings or deployments.
2. Once the adapters are ready, the owner creates a separate staging Worker and protects the staging hostname before loading it. Keep generic preview and workers.dev URLs off unless deliberately protected. Bind only staging Firebase, sandbox Stripe and a separate PostHog test project; optional analytics defaults off and real customer data stays out of staging.
3. Verify login, private caching, owner vs. non-owner access, draft review to publish, legacy article URLs and fresh iMessage previews, report routing, consent Accept/Decline/withdrawal and checkout events in sandbox. Confirm response headers and actual browser network activity, not just screenshots. Verify the protected hostname and lack of an unprotected alternate address.

## Production gate and rollback

- Do not change production until the owner approves the release after staging, backup/migration checks, and policy review. Record current host routes, DNS targets, active Worker version where applicable, and any origin-specific configuration before changes. Preserve the old serving path and the legacy data during the validation window. Avoid combined DNS, data and payment cutovers.
- On failed sign-in, private-data exposure, lost legacy URLs or broken publishing, stop the rollout. Restore the previous version if the hostname already uses Workers, or restore the previous routing/DNS target when changing platforms. A Worker version rollback alone does not restore DNS, Firebase rules/data, or credential values; check those separately. Keep live payments off until the owner approves reopening.
- Confirm the rollback worked on an unauthenticated page, a legacy share URL, and an authorized account test. Record result, version and remaining issues.

Cloudflare references: [routing](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/), [preview protection](https://developers.cloudflare.com/workers/previews/custom-domains/), [versions and deployments](https://developers.cloudflare.com/workers/versions-and-deployments/).
