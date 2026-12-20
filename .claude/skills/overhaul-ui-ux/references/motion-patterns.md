# Motion patterns

- [Choose a motion budget](#choose-a-motion-budget)
- [Feedback and controls](#feedback-and-controls)
- [Continuity and navigation](#continuity-and-navigation)
- [Touch, dragging, and pointer effects](#touch-dragging-and-pointer-effects)
- [Loading and content](#loading-and-content)
- [Occasional expressive details](#occasional-expressive-details)
- [Implement transitions that survive interruption](#implement-transitions-that-survive-interruption)

## Choose a motion budget

Write one line per candidate with the user event, the state to communicate, usage frequency, visual anchor, completion or reversal behavior, and accessible equivalent. Implement the simplest recipe that answers the user’s question. Pair a single focal effect with quiet surroundings. Frequent keyboard and touch operations should usually be immediate or nearly still. Give occasional changes more room when they orient users or recognize a meaningful outcome.

| Interaction | Starting range | Reason |
| --- | --- | --- |
| Press, focus, selection, typing | Immediate state, with up to roughly 100 ms of optional visual settling | Leave rapid repeated input responsive. |
| Small control or local disclosure | Roughly 100–180 ms | Communicate the new state close to its source. |
| Overlay, shared element, spatial transition | Roughly 160–300 ms, shorter on frequent closes | Preserve origin and spatial relationship. |
| Rare celebration | One brief effect, roughly 250–450 ms when warranted | Let the status and onward controls become usable as soon as the result is known. |

Treat timings as tuning defaults. Use an ease-out for arrival, a compact exit when the user initiates closure, and an ease-in-out for repositioning between visible states. Use a damped spring for gesture release or a transition likely to reverse mid-flight. Keep overshoot modest and outside the hit-target geometry. Handle reduced motion in CSS and JavaScript where both create animations.

## Feedback and controls

| Pattern | Implementation | Equivalent or guardrail |
| --- | --- | --- |
| Success pulse and check | Acknowledge the action on press. On confirmed success, pulse the inner surface or outline once and draw or crossfade the check inside a reserved box. Pair with a visible success label or a nearby persistent state. | Use a static check and status for reduced motion or frequent saves. Use confirmed completion as the trigger. |
| Icon swap with blur | Stack decorative glyphs in the same box and crossfade them with a slight transient blur for infrequent changes. Keep sizing, control name, and press logic in the stable parent. | Use an immediate glyph change or simple crossfade on reduced-motion or slower devices. Keep visible state cues and accessible names distinct from decorative glyphs. |
| Squash-and-stretch toggle | Keep the track and hit area fixed. Stretch the visual knob slightly along the travel axis, translate it, and restore its round shape at rest. Update the checked state as soon as intent is accepted and recover visibly on failure. | Use a native control or switch semantics with a stable label. At reduced motion, place the knob directly at its endpoint. |
| Checkbox check | Keep the box in place and reveal the check in the existing geometry. Apply selected styling and state immediately. | Use native checkbox behavior for click, Space, form submission, and mixed state where relevant. Ensure the check remains visible in forced colors. |
| Hold to confirm | Use only when deliberate friction helps a consequential action or the design specifically calls for a hold. Show filling progress and the required action in text. Cancel the pending gesture on early release, Escape, loss of window focus, movement out of bounds, pointer cancellation, or unmount. Drain from the held fraction after cancellation. Dispatch once at the intentional commit point. | Provide a visible ordinary confirmation path usable by keyboard, switch device, and anyone unable to hold. Keep a normal activation path for routine Save. When reduced motion is requested, show static instruction and a discrete progress cue. Block duplicate click or touch events from triggering another write. |
| Button-to-progress morph | Keep the button shell, size, and focus relationship. Animate an inner layer into a track while pending, then restore or confirm in place. Use proportional fill only when real progress exists. | Treat “button tip regress” as this button-to-progress-to-button pattern. Expose the applicable label, such as “Uploading…,” and keep errors and retry accessible. Announce a determinate percentage sparingly if available. |
| Error shake | After a failed submit or committed action, give the inner visual a tiny one-shot shake if it helps identify the target. Keep the visible error, focus behavior, and corrective copy authoritative. | Use a static outline and linked explanation for reduced motion. Suppress repeat shaking while users type or press repeatedly. |
| Clear input with dissolve | Clear the value and any dependent state immediately. Optionally crossfade a decorative affordance or momentary visual copy, then put focus where typing can resume. | Label the Clear control clearly, preserve caret and keyboard behavior, and hide any purely visual duplicate from assistive tech. |
| Toast open and close | Use a compact reveal or opacity transition and a short exit. Keep the notification region predictable and avoid stacking repeated announcements. Preserve a durable destination for consequential outcomes. | Announce async status through a stable live region. Keep actionable toasts accessible long enough and let users dismiss or act on them. Keep focus on the task unless a workflow calls for a change. |

## Continuity and navigation

| Pattern | Implementation | Equivalent or guardrail |
| --- | --- | --- |
| Expand the same element | Keep the control or card identity and animate from its current geometry. Use local layout animation, FLIP, or browser View Transitions where they fit shared continuity. Keep disclosure semantics and focus keyed to the live element. | Maintain a stable shell and an immediate expanded state as fallback. Hide visual snapshots from interaction and preserve the live reading order. |
| Origin-aware menu or dropdown morph | Measure or anchor near the actual trigger and set the transform origin after collision handling. Open from the nearest edge and reverse toward it. Animate the surface and clip layer independently of text. | Implement the correct menu, listbox, or disclosure semantics, with keyboard handling and focus restoration. Position correctly first and open immediately for common keyboard menus. |
| Search expansion | Let the control’s outer shell lengthen and the icon move toward the input edge. On activation, reveal and focus an actual labeled search field and preserve its value while open. | Keep a straightforward immediate search disclosure and Escape/close behavior. Handle text composition, clear, and pending result updates without taking focus away. |
| Tap pill glide | Commit the selected tab or segment immediately. Extend the indicator’s leading edge toward the new item, then let the trailing edge catch up. Measure direction and widths, including RTL and rapid reversal. | Keep text and hit targets stationary. Use the correct keyboard model and make selection readable from a persistent outline, icon, underline, or comparable shape cue. |
| Reveal with mask | Reveal the region from a meaningful edge with a small-area clip or mask. Keep outer geometry reserved, and reveal the state at once for fast repeat users. | Reduce to opacity or the final state. Keep live content available, and finish a visual reveal immediately if focus enters its region. |
| Stage the focus | Use one dominant visual target. During a genuine modal, add a restrained scrim, move focus appropriately, and make the background inert through the modal primitive. Time the backdrop and content to support reading and action. | In normal page content, stage emphasis with hierarchy and preserve contrast and interactivity for other controls. Keep modal focus and close behavior independent of its motion. |
| Text swaps | Keep a reserved label or value slot and briefly crossfade outgoing and incoming text. Use the active value as the sole accessible value. | Treat the brief’s “taxi swaps” as text swaps unless a product example identifies a different effect. Use immediate updates for essential text or rapid changes. |

## Touch, dragging, and pointer effects

| Pattern | Implementation | Equivalent or guardrail |
| --- | --- | --- |
| Rubber-band edge | Keep the page’s platform scroll behavior. On a custom draggable tray, carousel, or sheet, compress visual movement as drag passes the limit and spring back to a legal rest position. Use the logical bound for real state. | Offer buttons or keyboard changes as appropriate. Preserve system gestures and nested scrolling. Handle pointercancel and lost capture. |
| Magnetic button | On hover-capable fine pointers, let a decorative inner surface move slightly toward the cursor and let the inner label travel a little further. Reset on leave, blur, and reduced motion. | Keep the actual button, hitbox, and focus ring fixed. Keep the label legible at its maximum displacement. |
| Velocity tilt | Read smoothed drag velocity, clamp the decorative angle, and spring to neutral on release or cancel. Keep movement driven by time-based input and avoid per-frame rerenders of the application. | Use a neutral angle for reduced motion. Provide an ordinary select, reorder, or move action wherever dragging changes data. |
| 3D tilt | Add a shallow tilt to a decorative preview on a fine pointer. Keep controls and type on a legible, stable plane and bound the perspective effect. | Keep the same information available by keyboard and touch and make the flat state complete. |

## Loading and content

| Pattern | Implementation | Equivalent or guardrail |
| --- | --- | --- |
| Skeleton handoff | Match the loaded content’s geometry. Once data arrives, let a finishing sweep or local mask reveal ready content in the reserved layout. Switch state from the data event and allow the sweep to stop immediately for interaction or focus. | Use aria-busy where useful, keep decorative skeletons out of the accessibility tree, announce material load errors, and use a static placeholder or direct handoff when reduced motion is active. |
| Organic shimmer | Use a restrained directional gradient and a quiet cadence on small surfaces. Pause offscreen, cap unnecessary repetition, and replace indefinite shine with explicit pending feedback for prolonged waits. | Provide static loading geometry and text where needed. Keep fine text and focus indication fully visible. |
| Text reveal | Reveal whole blocks or lines with a shallow mask where entrance serves hierarchy. Settle text quickly and keep wrapping stable. | Keep everything readable at once for reduced motion. Preserve meaningful text as whole semantic units for copying, search, translation, and assistive technology. |
| Shimmer text | Limit a brief moving highlight to occasional special text that is already readable. Use the treatment as emphasis after state has been conveyed. | Use a static treatment for reduced motion and retain readable contrast across the full effect. |
| Number pop-in | On an infrequent meaningful change, briefly ease one numeral group or its containing value into place. Use tabular figures and a reserved width if supported. | Render the real number immediately for assistive tech. Keep frequent metrics, timers, and stock or status updates steady. |

## Occasional expressive details

| Pattern | Implementation | Equivalent or guardrail |
| --- | --- | --- |
| Like button and liquid heart | Update pressed state promptly and animate restrained fill or an inner slosh that settles in the existing heart. Reconcile optimistic state on failure and allow repeated toggles to reverse cleanly. | Use one stable toggle name, aria-pressed where appropriate, and a static fill plus a clear state signal. Keep feedback scoped to the chosen item. |
| Confetti burst | Use one bounded burst for a meaningful completed milestone. Make success copy and the next action available immediately. Clean up after the burst. | Skip particles for reduced motion or repeated actions and keep the success message. Avoid flashing effects. |
| Gooey plus reveal | Anchor a small circular action group to its Add trigger. Separate visual merge effects from live buttons, and expose usable geometry and names once commands are open. | Prefer a simple bounded overlay for keyboard and touch and omit expensive filtering when it fails performance testing. |
| Avatar group hover | Slightly fan out decorative avatar visuals or reveal a labeled member summary. Keep each interactive element visually discoverable and avoid reordering targets. | Make information available by focus or a stable count button, keep the overlay dismissible, and support touch. |
| Card stack hover | Reveal nearby layers or move a preview slightly while preserving the selected card’s hit area and scroll container geometry. | Offer a stable card list or selection control. Keep hover as enhancement over an already complete card. |
| Learn more hover | Emphasize a link with an underline or let a decorative arrow drift slightly in a reserved space. | Provide clear focus styling and persistent link affordance. Keep the link name, position, and destination stable. |

## Implement transitions that survive interruption

- Drive animation from the application’s state, including idle, pending, success, failure, and cancel. If state changes midflight, cancel or retarget from the current visual value. Use imagery and animation layers as decoration around the genuine control and status.
- For a bounded gesture, hold only the minimum pointer capture needed, clean up on cancel and unmount, and reconcile keyboard and pointer activation through one commit path. Map essential functions to conventional controls where a custom gesture requires motor precision.
- Prefer transform and opacity for frequent paths. Test local paint and layout cost before using filters, masks, shadows, layout animation, or many particles. Use CSS for low-complexity transitions. Reuse the project’s animation library for coordinated layout or gesture state when needed. Feature-detect View Transitions and give transitions a fully usable immediate fallback.
- Honor prefers-reduced-motion in visual and script-driven paths. Replace large movement, tilt, rotation, spring overshoot, animated zoom, repeated shimmer, shaking, and confetti with still states or restrained opacity. Avoid chaining navigation, focus, announcement, or availability to an animation callback.
- Preserve the confirmed result after movement settles. Provide persistent copy or selected styling where the outcome matters. Test multiple rapid reversals and measure timely acknowledgement on the device types that actually use the control.
