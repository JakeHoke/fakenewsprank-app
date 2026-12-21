# FakeNewsPrank v2 rollout and acceptance

**Status:** staging design. This is not a registry of the production schema or an authorization to deploy.

## Request routing

| Surface | Render and authorize | Retain |
|---|---|---|
| Marketing, contact, policy center | Ship complete HTML, semantic forms, CSS and optional enhancements. No consent-dependent analytics in the critical path. | Current policy URLs; keep currently published legal text until reviewed replacements are approved. |
| App login and signup | Serve page HTML on first request. Firebase Auth remains the identity provider; exchange a verified ID token for a host-only, secure server session with CSRF protection. | Existing account identities; login method migration needs explicit testing. |
| Dashboard, drafts, editor, published, account and credits | Serve personalized HTML only after the backend authorizes the session and record. Never place these pages in a public cache or static bucket. | Existing clean routes and their .html aliases; no new purchases during staging. |
| Shared news homepage and article | Render first-response HTML and Open Graph from a server-authored allowlist of public fields. Store only approved branded derivatives on the public media path. | Existing article IDs and URL forms, one canonical URL per article. |
| Reports and takedown | Public entry point; private submission processing and operator queue. A classifier can suggest priority but cannot remove content or send a legal response. | Urgent human handling independent of model availability; distinct copyright path. |

Use browser JavaScript only where it improves interaction (for example, optional progress polling). Public content and metadata are available before scripts. Auth may still use a Firebase SDK or provider redirect to establish a session. Server-side forms should handle normal edits, review choices and publication once wired.

## Firebase security and service boundaries

1. Keep originals, drafts, generation jobs, reports, purchase history and credit adjustments private. Do not try to filter private document fields in a public renderer; move the public fields to a separate projection. Only the publishing service writes it, with a review revision and an audit record. Unpublish removes the projection and invalidates controlled HTML and image caches.
2. Deny direct client writes to v2 collections. Authenticate and authorize every operation in the backend, including when the Admin SDK bypasses rules. Scope service identities; separate webhook, generation, publish and admin workflows where practical. Do not move a production service-account key to the edge or the repository.
3. Check the verified user and resource owner on every read/write. Bind approval to the exact text and image revisions. Every retry uses a job or order identifier; a reroll or refresh cannot repeat a credit charge.
4. Inventory current Firestore rules and indexes, Storage rules and object access (including old download tokens), Functions code and runtime, service accounts, access logs, App Check enforcement and third-party processors before migrating. Stage fixtures only. Do not swap in v2 collection paths or default-deny production rules without a compatibility plan.
5. Review report retention, Terms/Privacy/Cookie and Acceptable Use changes with the owner and counsel. Keep optional analytics off until consent is validated and capture only payloads explicitly approved for analytics. Review what could be removed from caches and what cannot be recalled from third-party clients.

## Launch gates, in order

- **Staging:** Use an isolated Firebase project, non-production Cloudflare hostname/bindings and Stripe sandbox. Feature flags default off. Verify routing and auth without live data, including absent/expired session, cross-user read/mutation, private caching, and no-JS share metadata. Confirm old links, support intake, mobile layout and rollback.
- **Existing customers:** Reconcile paid Stripe sessions to the Firebase credit ledger and usage records; distinguish missing credit from unsuccessful generation. Use a restricted view and record only the counts/case states outside the operator environment. Confirm exceptions before proposing owner-approved remediation.
- **Generation:** Submit to text draft to review, then image selection to final review and publication. Generate images during text review when dependencies allow; edits invalidate stale images or approvals. Check moderation on inputs, changed revisions and final publication. Exercise retries, provider errors, app reloads and multiple tabs.
- **Sandbox checkout:** Verify signed events and exactly-once fulfillment. The redirect displays backend order status; it never grants credits. Test duplicates, delayed payment, failure and cancellation. Analytics must keep bounce, abandoned checkout, payment and fulfilled credits distinct.
- **Cutover:** Compare counts, identities, article links and balances before changing traffic; preserve a rollback plan and don't destroy the old data. Have the owner approve production releases, policy publication, refunds and payment reactivation separately.

References: [Firebase server sessions](https://firebase.google.com/docs/auth/admin/manage-cookies), [Firestore field boundaries](https://firebase.google.com/docs/firestore/security/rules-fields), [Cloudflare route precedence](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/), [FTC notice and removal guidance](https://www.ftc.gov/business-guidance/resources/complying-take-it-down-act), [Copyright Office Section 512 guidance](https://www.copyright.gov/512/).
