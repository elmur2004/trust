# Data, perceived speed and recovery

## Design around what is known

| Current evidence | Visible state | Next transition |
| --- | --- | --- |
| No response and no usable cache | Render a coherent shell, a stable affordance for the requested action and a skeleton where final geometry is predictable. | Content, empty, pending longer than expected, access issue or error. |
| A valid cached result with a permitted stale window | Show usable data in place and a quiet refresh cue when meaningful. Include freshness where it affects decisions. | Reconcile newer data by stable ID. Refresh failure leaves a truthful last-updated cue. |
| Local preview or pending optimistic intent | Keep the edit visible and convey pending state where ambiguity matters. | Confirm with canonical data or reconcile that exact change. |
| Submitted, outcome uncertain | Show “Checking order status…” or the real available recovery action. Preserve the intent identity. | Confirm, resolve known failure, or offer a supported lookup/retry route. |
| No privilege or changed session | Stop applying old results and clear restricted views and caches according to policy. | Reauthorize or offer a permitted action. |

## Make the first useful view fast

- Sketch the critical path from input or navigation to usable content. Identify sequential data dependencies, large media, hydration, layout and long tasks. Parallelize independent reads, reserve geometry and prioritize the above-fold asset. Keep critical interaction and accessible HTML available early. Compare first and repeat visits under the same conditions.
- **Skeletons.** Match row heights, image ratios and heading lengths without imitating interactive controls. Avoid flashing a loader when a response is effectively immediate. Keep a short delay for decorative skeletons independent of immediate input feedback. Use one loading announcement and hide decorative placeholders. Replace each region when its data arrives. Transfer the last sweep into the incoming content only if it introduces no delay. Stop shimmer offscreen, on failure and in reduced motion. Retain useful results during background refresh.
- **BlurHash.** Generate the hash with the image derivative in the asset pipeline. Include width, height and a meaningful alternative. Reserve the aspect ratio before the fetch. Decode to a tiny buffer such as 24–32 px on the longer side and scale it behind the image. Cache by asset version, bound concurrent work and decode visible items first. Swap on successful image decode. For missing metadata, limited devices or failure use an appropriate solid color or error state. Avoid duplicating a protected image into a public placeholder. Measure the cost on a large grid.
- **Prerendering.** For stable public routes consider build-time rendering with an explicit invalidation plan. For likely navigation, distinguish low-cost prefetch from full speculative rendering. Pick a small set of likely destinations by actual behavior, hover or sustained intent. Exclude destructive, payment, sign-out and side-effecting paths. Defer analytics impressions and actions until activation. Respect data-saving preferences and resource pressure. Verify a discarded prerender causes no business action. Compare activation time, wasted bytes and competing work with speculation off.
- **Stale-while-revalidate.** Define cache key, owner, fresh duration, stale allowance, failure behavior and invalidation events per resource. Scope keys to tenant, user or role where required, locale, filters, sorting and pagination. Align HTTP cache directives, service worker and query cache so each has a clear responsibility. Deduplicate in-flight requests and cancel or ignore superseded results. Revalidate on relevant writes and account changes. Cached prices or permissions may inform a preliminary view only when appropriate. Reconfirm before commitment.

## Optimistic updates and idempotency

Optimism works well for reversible low-risk actions with predictable outcomes, such as starring an item. A charge, permission grant, medical instruction or destructive operation needs a truthful pending state until confirmed. Treat server authorization, quotas, values and availability as authoritative.

1. Assign an operation ID to a single user intent. Keep the authoritative base version and a small ordered collection of pending patches per entity. Use a temporary ID for a new item and reconcile it with the returned ID across list, detail and selection.
2. Immediately acknowledge activation. For an optimistic edit, render the base plus applicable pending patches. Cancel or version-check in-flight reads that could overwrite it. For rapid changes to a toggle, coalesce to the latest desired value or serialize writes if order matters. Use conditional updates or the existing revision model where supported.
3. On success, adopt the canonical response only if applicable to the active request and version. Retire the matching patch, reapply newer intent, and refresh affected counts, summaries and lists. On a known failure remove only that patch, preserve unrelated edits and offer a named repair. Reconcile on ambiguous failure.
4. Use a backend-supported idempotency key for a logical mutation that must be safe to retry. Create it once per intent before the request and reuse it with the same parameters for transport retries within the service’s documented scope and retention window. Use a fresh key for a changed intent after resolving the earlier outcome. Avoid personal data in keys. A client-side button lock only limits repeated activation in that client.
5. For a server implementation within scope, atomically claim the scoped key with a request fingerprint, handle simultaneous duplicates, and store or resolve the canonical outcome under the API contract. Reject conflicting reuse. Propagate a stable identity to downstream operations where supported. Check retention, in-progress responses and replay of failures against the service in use. Include a mutation-status lookup for long or ambiguous operations where available.
6. A timeout, canceled request or disconnected tab can leave the result unknown. Check status using the existing order or operation identity before retrying. If the service lacks safe replay or status lookup, show the uncertainty and a concrete review path. Preserve a recoverable draft and identify the integration gap in the report.

**Race to reproduce.** A user saves a change, revises it again, then archives the item. The first reply arrives last. Use entity version or sequencing to prevent stale success from overwriting the later intention or reinserting the archived row. Invalidate counts and filtered views. If concurrent edits conflict, show which values changed and keep a recoverable local copy.

## Undo toast and offline work

Choose a supported undo architecture. A delayed commit must remain cancelable during its advertised window and have an explicit policy on navigation, restart and expiry. A committed reversible change needs a real inverse operation with permission checks and conflict handling. Avoid promising Undo when the backend cannot restore the item.

Bind each toast to its own operation ID and the affected item. Keep the label precise, such as “Invoice 103 archived · Undo.” Give enough time, pause dismissal during keyboard focus or pointer interaction, and provide a durable recovery surface for consequential actions. Restore the item to the appropriate sort position and reconcile selection and counts. If Undo fails, show the actual current state and an available retry path.

For offline support, distinguish local and synced versions. Use the product’s durable queue only for permitted operations. Keep dependencies ordered, gate replay by account and permission, deduplicate retries and make conflicts visible. Test a restart, account switch, connection flap and expiration of the service replay window. Keep restricted information out of global persistence.
