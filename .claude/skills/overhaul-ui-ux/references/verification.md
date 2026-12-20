# Verification

- [Evidence and scope](#evidence-and-scope)
- [Acceptance matrix](#acceptance-matrix)
- [Measure responsiveness](#measure-responsiveness)
- [Walkthroughs to reuse](#walkthroughs-to-reuse)

## Evidence and scope

Run available lint, type, unit, integration, and end-to-end checks according to the project’s setup. Use the existing browser or native test harness and cover changes through the normal routes. Apply the browser-specific cases below to web projects. For other environments use their actual input model, native navigation and profiling tools. Pick one touch-class viewport and one desktop width for each affected journey. Include representative long content, narrow reflow, zoom, and supported themes. Use real iOS or Android checks where the issue depends on platform browser behavior and access is available. Treat browser emulation as evidence for the emulated behavior.

Capture before and after screenshots of visible changes and traces or steps for behavior changes when useful. Keep test data free of personal information. Use automated accessibility scans as one input and add manual keyboard, focus, and accessible-name/state checks. Use a screen reader for critical form and live-feedback changes when available. Report the assistive technology and browsers actually checked.

## Acceptance matrix

| Area | Pass condition |
| --- | --- |
| Primary action | Same slot and footprint across relevant steps and idle, pending, failure, and success states at the same viewport. Verify bounds and focus in the browser. On mobile, keyboard and safe areas leave both fields and CTA usable. |
| Forms | Labels remain visible after entry or autofill. Tab order follows meaning. Invalid values produce specific fix instructions and retain other data. Error summary links and correction work. Repeat activation creates at most one mutation. |
| Guided flows | Current step and truthful total read correctly. Back preserves draft values. Server rejection stays on the correct step. Forward handles focus and announces the new step appropriately. |
| History and scroll | Open a result below the fold after applying filters and loading more. Back returns to the same history entry and, on stable data and geometry, the same container position. Forward and repeated entries still work. Dynamic data resolves to the intended item or the nearest valid position. |
| Selection | Selected card border and checkmark are clear in grayscale as well as color. Accessible selected state matches visible state. Keyboard focus remains separately visible. |
| Saving and delete | Independent action locations and labels. Slow network gets prompt pending feedback. Failed operation has a recoverable state. Delete confirmation and cancellation work by keyboard and touch. Early hold release, Escape, blur, or pointer cancellation causes zero writes. |
| States and messages | First use, no matches, access blocked, failure, success, and pending are distinct and offer the correct next step. Changes are announced once where needed. Buttons that are genuinely unavailable have visible and programmatic explanation. |
| Motion continuity | Focus and hit area remain usable. Opening, exiting, rapid reversal, pointer cancellation, and repeated clicks converge on the actual state. Content is immediately usable if animation APIs are unavailable. |
| Reduced motion | Run with OS or browser emulation of reduced motion. Replace nonessential motion with immediate states or minimal opacity changes. Check popovers, scroll, drag, success, errors, skeletons, and route changes separately. |
| Visual craft | Real content stays legible at narrow widths and with long labels. Verify hierarchy, rhythm, line length, responsive density, touch target geometry, forced-colors selection, and focus visibility. |
| Failure resilience | Simulate delayed, errored, reversed, and stale operations. Exercise ambiguous outcomes and conflicting mutations on one record. Reconcile with authoritative state before retrying when a duplicate would matter. Data, focus, and scroll recover correctly. User-visible success corresponds to confirmed state. |

## Measure responsiveness

- Measure local acknowledgement from input to the visible state the user needs, such as press, pending label, or opened control. Use a browser performance trace and timing marks where useful. The under-400 ms project budget is a feedback check, including when server completion takes longer. Verify the cue actually paints.
- Measure INP separately. Good field INP is 200 ms or less at the 75th percentile, segmented by mobile and desktop where field data supports it. In a lab, record the device profile, tested interactions, sample count, and trace. Describe lab data as lab data.
- Examine the busiest repeated interactions and at least one realistic lower-powered profile. Clean up animations, timers, pointer capture, and listeners on cancellation or unmount. Inspect layout, paint, frame pacing, and layout shifts when effects are introduced. Prefer transform and opacity for frequent motion and measure paint-heavy blur, clip, mask, and shadow locally before keeping them.
- Keep the UI usable while work is pending. Test slow responses, double activation, fast repeated taps, typing while results update, route changes during work, and error announcements. Label server timing, animation duration, and next-paint measurements independently.

## Walkthroughs to reuse

**Three-step onboarding.** Start on a phone-sized viewport, type a malformed address at the contact step, submit, locate and fix the error via keyboard, return to step 1, continue, finish under throttled network, and observe the confirmed success. Compare action position and label visibility throughout. Repeat with reduced motion and use Back and Forward where the flow supports browser history.

**Search results and detail.** Apply filters, load more results, scroll a nested list to a specific record, open it from keyboard and pointer, and return. Repeat with two history entries for the same URL. Remove the record between visits and verify recovery to nearby content. Exercise zero results and network failure.

**High-frequency dashboard and risky settings.** Open a frequently used menu repeatedly with keyboard shortcuts, change a toggle quickly, reverse direction during a transition, and verify consistent state. Exercise delete with quick release, explicit cancel, a keyboard confirmation path, and slow failure. Compare dense layouts at supported breakpoints before adding optional decorative effects.
