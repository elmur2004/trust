# Stress scenarios and acceptance evidence

Use representative states and the existing test harness. For a major change, cover the highest-risk and most frequent journeys and at least one opposite case such as first use versus returning expert. For a focused change choose the rows that can actually regress.

## A small evidence record

Use one line or row per family. Include the user and task, entry and state, platform and input, initial evidence, shared owner, change, expected result, observed result, and remaining gap. Label a check passed, failed, blocked or untested. Distinguish inspecting source, rendering a fixture, a simulated interaction, real-device verification and production evidence. Reproduce a failure before fixing it where practicable.

| Scenario | Exercise | Evidence to obtain |
| --- | --- | --- |
| Action separation and sentence case | At narrow and wide widths inspect rendered text and tab through the actions. Simulate a long error, enlarged text and a change from unsaved to saved. | Save keeps its slot. Delete is outside the Save group and habitual tap path. Ordinary labels and column headers have sentence case even after styling. |
| Pinned action | Scroll to start, middle and end. Trigger keyboard, long translation, inline error and pending state. Repeat with text enlarged. | Target remains reachable in the same intended slot. Last line and focused error can scroll clear. One active primary and one mutation per intent. |
| Large list | Reach a later page, apply two filters, select a row, open detail and go Back twice across distinct entries. Remove that row remotely. | Original item and relative offset on unchanged data, sane neighbor on changed data, retained query and focus. |
| Menu aim | Move diagonally from a middle category to a far submenu item, then sharply switch category. Repeat with the menu flipped and at 200% zoom. | No accidental collapse, sticky delay or blocked click. Keyboard and touch have an independent route. |
| Command palette | Invoke from a text field, with IME active, from another overlay and with a lower permission level. Change selected object before executing. | No shortcut theft, stale target, duplicated command or unauthorized action. Correct focus return. |
| Checkout and preview | Change address twice while reversing response order, edit quantity, apply a code and retry an ambiguous order submit. | Correct latest quote, announced status, preserved draft, clear consent and at most one order per intent. |
| Code and address autofill | Paste a code beginning with zero, allow resend, select an address with no postal code, add a unit and switch to manual entry. | Code and address remain editable and accurate. Reconfirmed shipping cost, actionable correction and no code in logs. |
| Optimism and Undo | Change a favorite twice, fail the first reply, then archive two different items and undo the first while the second notification is visible. | Latest intent survives. Undo reverses the right operation, respects expiry and reconciles lists and counts. |
| Cache isolation | Warm a cache, go offline, switch tenant or sign out, restore connection, and return through history. | Data never crosses a permission boundary. Stale state and actual last update are clear. Revalidation reconciles without losing focus. |
| Preloading and imagery | Wait on a likely link without following it. Cancel a prerender. Load a grid with failed or missing image metadata. | No duplicate events or side effects. Media geometry stays reserved. Navigation remains usable with speculative work disabled. |
| Native navigation | Partially drag a sheet and reverse it. Try Back with a keyboard, a nested overlay, an unsaved draft and an interrupted platform preview. | Exactly one dismissal per commit. Canceled previews retain current state. Platform navigation and accessible dismissal agree. |
| Reordering | Move an item across a scroll boundary using pointer and again by its alternate controls. Cancel halfway and simulate a failed save. | One order per commit, no change on cancel, correct focus successor and a truthful recovery path. |
| Motion | Reverse at early, middle and late frames. Trigger theme change twice. Unmount during an exit and return. | Final semantic and visual state agree. No ghost overlay, blocked click or duplicate announcement. Reduced motion gives the same result. |
| Creative scene | Stop at three scroll positions, reverse, resize, deep-link past the scene, use a non-pointer control, disable effects and revisit. | Same pose at equivalent progress. Labels and core content remain accessible. No background animation loop or leaked graphics allocations. |
| Dense and native UI | Enlarge type, try RTL, resize split view, use keyboard or remote only, turn on forced colors or platform contrast. | Consistent reading and focus order, clipped content recoverable, primary intent clear and no hidden critical values. |

## Measure the thing that changed

- For sticky placement compare the actual button bounds against the active viewport and scroll container. Check tap hit testing, focus visibility and the last reachable line. Emulating a phone viewport alone cannot settle platform keyboard or inset behavior.
- For responsiveness measure the visible meaningful cue from the input event and report server completion separately. Use comparable devices, network, dataset, starting cache and interaction. If web field data exists, check the 75th percentile separately for mobile and desktop. Good thresholds are LCP ≤ 2.5 s, INP ≤ 200 ms and CLS ≤ 0.1. For native apps use the relevant launch, frame, input and accessibility tooling.
- For motion capture start, midpoint and final states and rehearse rapid reversal. Inspect paint, layout, main-thread load, memory after repeated scene entry, and rendering under reduced motion. Validate functional outcomes without animation completion events.
- For interaction design compare success, correction count, time on task, missed taps, loss of work and recovery time where reliable observations exist. For commerce compare completion and refund or correction signals only with appropriate product evidence. Do not infer business lift from appearance.
- For a design system compare representative consumers of every changed primitive. Include default, active, focus, selected, pending, invalid, unavailable and high-contrast variants that apply. Verify version compatibility where multiple products share the package.
