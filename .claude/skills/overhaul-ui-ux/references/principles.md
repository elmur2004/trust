# Motion and perception field guide

Use these as hypotheses to test in context. For each candidate identify the trigger, what the user learns, the stable anchor, what updates immediately, what can be interrupted, the terminal state and a still equivalent. Tune numbers on target devices with realistic repetition.

## Attention and judgment

### 1. Fitts’s law

The effort to acquire a target increases with distance and decreases with useful width along the approach. Compare the actual pointer or thumb path between consecutive actions. Bring frequent actions close to the object, enlarge the activation region, keep the action in a predictable slot, and separate hazardous neighbors. A large icon with a small click listener still has a small target. A moving magnetic treatment must leave the target fixed. Recheck edge hits, zoom and one-handed use.

### 2. Hick’s law

Choice time depends on uncertainty, familiarity and the number of plausible alternatives. Give a decision one clear primary action, group secondary actions by purpose and reveal specialized settings when requested. Preserve an expert’s fast path through shortcuts, recent actions or a command menu. Validate with a timed first attempt and a repeat attempt. If users must inspect several nested menus to find a routine task, the simplification failed.

### 3. Doherty threshold and deferral

Keep conversation with the interface continuous. Paint a meaningful local response immediately, aiming for under 400 ms even when computing the final result takes longer. This is a responsiveness heuristic. Press feedback, pending state, next paint and confirmed outcome are distinct events. Defer analytics, expensive noncritical layout and secondary rendering until the primary response has painted where appropriate. Use tracing to catch a “loading” state set in code but never painted before blocking work.

### 4. Von Restorff effect

An isolated difference among otherwise similar items attracts attention. Decide which difference deserves that power. Use one standout filled CTA, a materially changed field or a critical exception. Reinforce with wording, placement or shape. Reduce competing badges, gradients and animation. Review a screenshot at a glance and in grayscale. A repeated accent on everything loses its ability to signal importance.

### 5. Frequency of use

Multiply even a short delay by how often it occurs. If a menu is opened 200 times per day, 200 ms of forced waiting adds 40 seconds of blocked interaction. Keep shortcuts, repeated row traversal and typing effectively immediate. A transition may continue after the target is usable if it preserves legibility and hit testing. Use richer motion for first-use teaching and meaningful milestones. Run the same action ten times in succession and remove effects that repeatedly demand attention.

### 6. Peak-end rule

Identify the highest tension point, the most rewarding moment and the final screen. Reduce a negative peak by making cost, progress and recovery explicit. Design the end around certainty about the outcome, a durable reference and a useful next action. For a first launch, a small brand gesture may reinforce accomplishment. For a payment, the receipt and next step deserve priority. Verify that a failed attempt also ends with a reassuring and truthful path forward.

## Motion as a physical system

### 7. Timing

Use elapsed time rather than frame counts. Start with immediate pointer tracking and visible state, a 100–180 ms local settle, 150–250 ms dropdown entry, 90–160 ms departure and 180–300 ms for larger spatial changes. Exits generally finish sooner than entrances. A complex public presentation can use longer narrative beats while controls remain usable. Let distance and apparent weight affect the timing. Verify both 60 Hz and higher refresh rates where available. A 60 Hz frame has roughly 16.7 ms for all work and a 120 Hz frame about 8.3 ms.

### 8. Slow in, slow out

An object moving between visible destinations generally accelerates and decelerates. For a reposition try cubic-bezier(.4,0,.2,1). For arrival choose an early response and longer settle, such as cubic-bezier(.16,1,.3,1). A departing object can use a brief acceleration. Use linear mapping for direct manipulation, true progress and deliberately constant speed. Watch the first and last quarter slowed down. A pause before a simple menu responds or a long final drift usually needs adjustment.

### 9. Origin awareness

A revealing surface should appear tied to the control that opened it. Measure the actual origin after viewport collisions and use the nearest edge, transform origin or shared-element bounds. Begin a popover around 0.95 scale and full-size geometry, keeping its text legible as it settles. Keep a centered dialog independent when it has no meaningful spatial source. On exit resolve the current anchor or close locally if the trigger has disappeared. Test scrolling, RTL, flipped placement and reopening during dismissal.

### 10. Staggering and staging of focus

Choose a reading order and a single leader. On an occasional reveal, begin with 50 ms between neighboring rows. Bound the delay, for example delay(i) = min(50 × i, 150) ms for the visible batch. A hundred rows must never queue for five seconds. Start the batch once and avoid replay during filtering or virtualization. Keep controls available immediately. When several elements are related, move them together and delay a small supporting cue. Check reversed and interrupted sequences.

### 11. Squash and stretch

Deform the inner silhouette along its travel axis while keeping the container, text and target fixed. For a toggle, extend the leading edge, let the rear catch up and settle to a circle. A restrained starting stretch of 1.06 on one axis and its reciprocal on the other roughly preserves area. Place the transform origin toward the anchored edge and mirror it on reversal. Inspect whether the knob clips or changes the perceived selection before intent is accepted.

### 12. Anticipation and wind-up

A short counter-movement can prepare the eye for a thrown object or an occasional launch. Try a one- or two-pixel compression within the press phase, then release in the intended direction. A pointer-down visual may be canceled when the pointer leaves. Keep the actual action at the correct native activation event. Skip the wind-up for repeated commands, validation, reduced motion and risky actions. Measure the response from input, including anticipation.

### 13. Follow-through and overlapping action

Let the main mass establish direction and a lighter feature settle slightly later. On a sheet, let the surface lead and the handle or illustration settle a few tens of milliseconds behind. Synchronize related endings to a common progress signal. Keep the actual label and live control available throughout. Reverse from the current pose, cancel old delays and check whether the detail still trails in the correct direction. Avoid a cascade of independent springs.

### 14. Arcs

A small tossed object can follow a quadratic Bézier path from origin A through control C toward destination B. At normalized time t, position is (1−t)²A + 2(1−t)tC + t²B. Start with C near the midpoint, displaced perpendicular to the straight path by a small portion of the travel distance. Clamp to the viewport, avoid crossing reading or safety-critical regions and recompute on resize. Keep sliders, aligned table movement and axis-constrained gestures on their logical axis.

### 15. Exaggeration

Amplify just one property to make an otherwise invisible change readable. A subtle check grows and settles after the first successful save, or a selected preview rises a few pixels above its stack. Begin with the ordinary state, increase amplitude until the transition is apparent, then reduce it to the smallest effective amount at actual speed. Preserve the represented quantity and avoid false urgency. Everyday UI and consequential dialogs settle without bounce. Save elastic overshoot for appropriate delight.

### 16. Kinetic motion, velocity and resistance

During a drag map motion directly to input. Estimate velocity over a short recent time window, in consistent distance-per-second units. Smooth noise, clamp extreme samples and decay the estimate when the user pauses. On release use projected position, allowed detents and direction to choose a destination. A simple initial projection is x + v × 0.15 seconds. Tune against real gestures. Seed the settling spring with compatible velocity units and guard against division by zero in normalized APIs.

For visual rubber banding beyond a bound, let d be signed overshoot and L a positive travel limit. Use sign(d) × L × |d| / (L + |d|) for the visual displacement. The logical value stays bounded. Release to a valid endpoint. For kinetic typography, drive only decorative copies by the same time-based model and keep the readable string stable. Never simulate elastic scrolling on top of native page scrolling.

### 17. Interruptible motion

Make the current visual pose reusable. On reversal capture current presentation values and velocity where supported, cancel the old timeline and retarget from that pose. Avoid resetting scale, position or opacity to initial keyframes. Tie cleanup to the active transition generation. A stale exit completion must never remove a newly reopened popover. Keep business state independent of visual completion. Test reversal at roughly 10%, 50% and 90%, followed by rapid toggles, focus loss and unmount.

### 18. Secondary action

A secondary animation supports the main action, such as a small count resolving when a dragged item lands or a shadow changing as it lifts. It should never introduce a second required decision or suggest that work has completed early. Tie it to the same event or progress as the primary change. Temporarily hide the secondary motion. If the action becomes unclear, strengthen the main feedback. If clarity improves, remove the distraction.

### 19. Solid drawing in 3D

Keep volume, occlusion, projection, lighting and contact points coherent. A lifting card’s contact shadow separates from the surface, grows softer and loses density. Neighbors move beneath it. On drop restore depth and shadow together. Maintain consistent perspective, transform origin and light direction across the scene. Inspect the midpoint for warped typography, upside-down faces, clipped edges and wrong stacking order. A physically convincing effect must leave UI text crisp and controls aligned.

### 20. Pose-to-pose motion

Plan the meaningful poses before adding intermediate frames. For an expanding action bar, draw the closed trigger, an optional intermediate silhouette and the final open panel. Specify the anchor, bounds, clipping, shadow, focal point and available controls at each pose. Use a shared progress value for related layers. Keep the actual expanded state and focus management independent of the decorative interpolation. Inspect the endpoints and the midpoint at narrow and wide sizes. Test reversing at any pose, then interrupt again after resize. A reduced-motion presentation jumps to the correct endpoint.

### 21. Snappy type and exaggerated feedback

Use quick typographic feedback where a change needs emphasis. Reserve the label box for the longest translated state and align old and new text to the same baseline. Let the real text update immediately. If the change is occasional, try a 100–160 ms fade with a 2–4 px masked settle on a decorative copy. Keep stationary reading text crisp. For an important completion emphasize one accent, such as the check stroke or changed total. Use final values only for announcements. Test a second update before the first settles, enlarged text, connected scripts and a screen reader. Prefer a direct static update for repeated commands, reduced motion or live price entry.

### 22. Overall appeal and staging

Choose a characteristic silhouette, material and rhythm that suit the product. Stage the main change first and give supporting details a quieter role. A drawer can emerge from the invoking edge while its shadow follows and a selected item gains a check. A busy record list may need only a crisp outline and a stable count. Pause at the midpoint and verify that every visible layer clarifies the same action. Turn motion off and confirm the hierarchy and meaning survive. Remove a detail when it competes with the task or makes the next action harder to target.

## Worked choreography

A user chooses a plan. At activation, commit the local selection, show a check and border, announce the chosen plan and request any server quote. Glide the decorative pill toward the new plan over about 160 ms, then settle the check’s stroke. A second selection at 70 ms retargets the pill from its current pose and supersedes the earlier quote. Announce the latest verified amount once. Under reduced motion, update the state and amount directly. Verify mismatched response order and keyboard selection at speed.
