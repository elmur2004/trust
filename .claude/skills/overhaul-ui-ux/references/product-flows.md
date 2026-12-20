# Product flows

## Search that forgives mistakes

1. Preserve the original input for editing and echo it in the results heading. Normalize a separate search representation with the locale’s case folding, whitespace handling and appropriate punctuation or diacritic rules. Respect input composition. Keep identifiers, product codes and precise values intact.
2. Rank exact matches first, followed by clear prefixes and approved aliases, then controlled typo tolerance. Start with a small edit distance on sufficiently long terms and tune it against actual results. Use the existing index or search service to bound the candidate set. Avoid fuzzy matching that changes consequential account numbers, units, order IDs or regulated terms.
3. Return “sneakers” for “sneekers,” “snekaers” or “sneakerss” when the catalog supports it. Preserve a path back to the literal query when the correction alters intent. Test an in-vocabulary near match, an exact SKU, a multiword brand, a short query and a non-Latin query.
4. Display suggestions with accessible keyboard and touch interaction. Keep scope, active filters and sort visible. Cancel superseded queries and ignore out-of-order responses. Distinguish no matches from network failure. Keep input responsive during work.
5. Preserve recently viewed products using the product’s allowed history. Record genuine visits after activation, deduplicate by meaningful product or variant identity and cap the list. Return to the last useful selection in one tap. Refresh removed or unavailable items on return. Scope to the appropriate account, honor privacy choices and provide clearing where applicable.

## Checkout, shipping and early pricing

Show the item price, quantity, shipping and material fees as soon as the inputs permit. Give a destination-based estimate on the product page and a full breakdown in the cart. Explain which unknowns change the estimate, with a direct action such as “Enter your postcode for delivery cost.” Use free-shipping thresholds only when reachable under the actual terms.

Carry one quote model through item, cart, review and completion. Include currency, quantity, item subtotal, discount, shipping, taxes, fees, deposit or recurring charge, payable now and any payable later. Use server totals and currency-aware rounding. When tax is included, show that fact without double-counting. Keep checkout’s final amount and commitment verb together in the pinned action area.

When address, shipping method, promo, quantity or plan changes, give immediate local feedback, mark the quote pending, and accept only the result matching the latest input. Retain a clear prior amount if helpful. Explain a material increase and allow review before submission. Reconfirm stale inventory and quotes, handle declined and uncertain payments, and provide a durable receipt or status path after completion.

**Worked acceptance case.** Two items at 40 each, a discount of 10, shipping of 5, an additional tax of 7 and no other fees produce 82 in the selected currency. Changing shipping to 12 produces 89. Trigger a slow answer for the first address and a fast answer for the second. The page, button, payload and receipt must agree with the accepted quote and the first response must never roll it back.

## Prefill, address lookup and validation

- Prefer the user’s confirmed values, then safe and editable defaults. Start quantity at one when sold singly and available. Suggest country from the existing shipping context, or a clearly correctable locale hint. Make the recommended plan obvious and preselect it in a reversible comparison when appropriate. Preserve explicit choices. Require informed confirmation for paid add-ons, recurring costs and consent.
- Use visible labels above inputs. Let autofill and password managers work. Validate a touched field at a useful finish point such as blur, chosen suggestion or submit. While correcting, clear resolved errors and avoid interrupting partial text. For remote validation bind the reply to the field’s current value. On submit, verify all fields including untouched required inputs and server-only rules. Link a concise summary to failures when needed.
- Use a labeled street search or existing address service. On selection parse structured components, map them to the country’s field model and fill street, locality, region and postal code as available. Preserve manually typed unit, building, floor, delivery instructions and protected edits. Offer manual entry at all times, allow corrections and support missing postal codes or unmatched addresses. Update shipping only from the current valid selection.
- For one-time codes use a single logical text value and a stable visible label. Preserve leading zeros and complete paste. On web, use autocomplete="one-time-code" with inputmode="numeric" for numeric codes. On native platforms use the credential or code autofill APIs appropriate to that OS. Keep typed entry available. Support expiry, resend timing, correction, a clear next step and the service’s retry limits. Abort obsolete pending reads when the session changes. Keep code values out of logs, analytics and draft storage. Verify paste, autofill, a zero first digit, a resend and a failed verification.

## Live editing and previews

Separate draft, preview and committed state. Apply local formatting and layout changes immediately. Schedule expensive derived work independently from typing and use cancellation or generation checks for remote computation. Show “Updating preview…” when the currently displayed result belongs to an earlier draft. For configuration changes show the actual target result, including narrow widths and themes as appropriate.

Keep a clear Save or Apply for consequential changes. For autosave use visible dirty, saving, saved and failed states. Undo and Reset should be scoped to the active object. Keep the last valid preview when an edit is incomplete and identify what needs fixing. Test invalid input followed by rapid correction, Undo while a request is pending, a failed save and a route change during preview.
