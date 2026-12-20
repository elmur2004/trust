# Combined UX principles

Use the user’s difficulty as the entry point. Choose the smallest combination of principles that explains it. For each material change, identify the task, observed friction, mechanism, proposed behavior, possible downside and test. The laws are prompts for design judgment. Measure the result in context. A design review should describe the task impact in ordinary language.

## People miss the next action

### Visual hierarchy, von Restorff effect and Fitts’s law

Decide which task owns attention now. Use placement, contrast, whitespace and a specific verb to distinguish it. Reserve one high-emphasis filled action for the active decision. Keep its target large and predictably located near the work, including as content scrolls. Increase effective hit area without overlapping neighbors. Move destructive alternatives to a separate group and state exactly what they affect. When a modal opens, temporarily shift priority to that task.

Check at thumbnail size, then with actual input. Can someone find the right action, hit it on the first attempt, and keep the target in reach after a validation error? On a small screen a fixed action should yield enough space for the keyboard, the error and the final line.

### Aesthetic-usability effect, Jakob’s law and overall appeal

A coherent, attractive surface can increase perceived ease. Preserve familiar platform behavior for Back, search, tabs, selection and confirmations while building a distinct visual identity from the product’s own material. Check what people actually accomplish. Ask for a realistic retrieval or correction task before soliciting visual preference. Compare errors, hesitations, completion and ability to explain the result. A positive reaction can conceal friction.

## People group the wrong information

### Law of proximity and law of common region

Keep labels, values, hints, controls and errors physically close. Begin with a larger gap between groups than within them. Use a boundary or shared background when adjacent groups still run together, especially in repeated lines, grouped settings or dense multi-column forms. For a mobile reflow, move the whole group together. Preserve semantic groups through a fieldset, section, table header or native equivalent. Check the longest translation and a two-line error. A reader should be able to identify which field or row owns each message.

### Law of similarity and law of uniform connectedness

Use matching silhouettes, spacing and behavior for controls with the same role. Distinguish interactive chips from passive statuses. Reserve visible connectors, shared rails or continuous tracks for real relationships, such as a range or ordered sequence. A connecting line can overpower spatial grouping. Trace both endpoints at every breakpoint, provide ordered or labeled semantics, and remove connections that imply a dependency the system does not have. In a branching wizard, highlight the actual path and omit inapplicable steps.

## There are too many decisions or too much to remember

### Hick’s law, progressive disclosure and cognitive load

Separate the immediate choice from optional refinement. Start a report with the essential date range, scope and result preview. Put seldom-used breakdowns behind a named disclosure showing how many options are active. Surface hidden errors and applied settings in the summary and open the relevant group on correction. Keep costs, material consequences, required conditions and frequent expert controls visible. Verify discoverability for first-time users and the speed of a repeated task.

### Miller’s law, chunking and recognition over recall

Group related information into recognizable units. Keep a concise order summary, active filters, selected items and comparison values visible across steps. Name saved views, show example formats and expose shortcut hints. Treat working-memory limits as a reason to externalize state. Avoid imposing a fixed seven-item maximum on menus, fields or navigation. Test whether someone can resume after an interruption without re-reading a prior page or copying an identifier.

### Serial position effect, primacy and recency effect

People may remember the beginning and end of a sequence more readily than its middle. Start with orienting context and end with an explicit next action or recap. Keep important details retrievable throughout. Use a bounded recent-items section for returning users, with stable navigation alongside it. Preserve logical, alphabetical or chronological ordering where people rely on it. A live update must not reorder an item under the pointer. Test finding a middle option and returning to a recent one.

## People have to do work the system could handle

### Tesler’s law, Postel’s law and Occam’s razor

Locate complexity that belongs to the system. Derive dependent values, reuse entered information and accept equivalent input formats. Normalize harmless spaces in a pasted code when the service permits it and preserve leading zeros. Interpret locale-sensitive numbers, units and dates deliberately. If “03/04” could change the outcome, show the interpreted date or request clarification. Produce a single canonical representation for the API. Keep an editable path for unusual cases.

When two approaches meet the same requirements, prefer the one with fewer concepts, assumptions and failure points. Removing a control is useful when the underlying decision really disappears. Test a standard entry, an international case, an ambiguous entry and a deliberate override. Verify the value stored and the value shown after reopening.

### Pareto principle and frequency of use

Use observed task volume and support signals to find shared improvements with wide impact. A single edit to the shared picker might fix five high-traffic journeys. Treat 80/20 as a prioritization heuristic. Rank rare data-loss, safety or accessibility failures by consequence even when volume is low. Give routine commands direct access, minimal motion and efficient keyboard paths. Sample both the most repeated journey and a lower-volume consequential task.

### Parkinson’s law and the paradox of the active user

Give tasks a clear finish line. State the minimum needed to proceed, provide a useful first action, and make optional setup skippable or resumable. Teach at the moment of use through an example, sensible suggestion, preview or reversible trial. Keep help accessible after a tutorial is dismissed. Avoid invented urgency and arbitrary time limits. Test with someone who skips onboarding, starts immediately, and later needs to correct an assumption.

### Default effect

Choose reversible defaults that match the common case and reveal their consequences. Prefer a confirmed preference over an inference. Keep the recommendation distinct from the actual selection. Never infer permission, enrollment or a paid commitment from inactivity. Preserve a deliberate override across Back, retries and validation. Check first use, returning use, competing defaults, changed eligibility and the cost shown in the summary.

## People lose progress or doubt the outcome

### Zeigarnik effect and goal-gradient effect

Expose real unfinished work through a saved draft, last completed step and clear “Resume application” action. Show meaningful distance to completion with a truthful total, or use named milestones for branching tasks. Allow exit, return and dismissal. Only claim a draft was saved when persistence succeeded. Clear completed reminders. Test a skipped branch, changed eligibility, resume on an authorized device, discard and successful completion. Treat motivation and memory effects as hypotheses, never a reason to fabricate progress or nag.

### Feedback loops and Doherty threshold

Connect intent → visible response → real outcome → next action. A toggle changes locally when appropriate. A queued edit shows its local state. A confirmed order gets a reference. A rejected action retains recoverable input and identifies the fix. Give prompt visible acknowledgement, aiming for under 400 ms even when completion takes longer. Time actual feedback separately from next paint and end-to-end latency. Test late, duplicate and reversed replies. Keep screen reader announcements informative and bounded.

### Peak-end rule

Find the most stressful point and the final moment. Reduce uncertainty before a commitment and make recovery obvious after failure. End success with what happened, what is durable, where to find it and what to do next. End cancellation with a clear indication of which work survived. The same rule can produce a quiet order receipt or a playful first-project celebration.

## Combine principles in a real journey

| Scenario | Combined intervention | Falsifiable check |
| --- | --- | --- |
| A user abandons a difficult setup | Group the required fields, reveal optional settings on demand, show honest remaining work, persist a draft and name the next unfinished step. | Leave at step two, resume, change an earlier answer and finish. The new branch, saved values and final summary agree. |
| A coordinator reviews 80 requests a day | Keep stable sorting, expose scope and recent filters, align comparable amounts, add shortcuts and preserve focus after a quick action. | Repeat ten reviews using keyboard only. No row jump, lost filter, blocked animation or accidental destructive action. |
| A customer edits delivery | Accept flexible address input, preserve the unit, recalculate totals, show pending changes and confirm the final cost. | Reverse the order of two quote replies. The visible destination, amount, payment action and receipt all use the latest accepted quote. |
| A member edits permissions | Pair a readable role summary with a preview of affected users. Group revocation separately and use an explicit confirmation. | A member can predict who loses access, cancel without changes and verify a successful update. |

When principles conflict, favor task integrity, access and the user’s explicit goal. Keep familiar navigation over novelty, accurate consequences over a shorter screen, and a stable frequent action over personalized reshuffling.
