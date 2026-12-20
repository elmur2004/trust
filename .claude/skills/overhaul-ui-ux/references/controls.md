# Controls, command access and navigation

## Establish a reliable action area

- Use one filled primary action for the current screen or active task. Set competing secondary actions in quieter styles. Several repeated rows can have a single toolbar action for the selected scope. A secondary modal temporarily owns the visual hierarchy. For a browsing or reading surface without a primary commitment, let the content lead.
- Pin the primary button through long scrolling tasks. On phones, put a stable action rail near the bottom with room for the home indicator. On desktop, choose the top or bottom attached to the active workspace. Keep one live instance, reserve space for the longest translated pending label and avoid a second floating duplicate.
- Identify the actual scroll container and sticky containing block. Let content scroll fully clear of the action area. For a fixed overlay, pad the scroller by the measured obstruction and use scroll padding for focused targets. For an in-flow sticky footer, account only for its overlap. Include safe-area insets once. Check nested overflow and transformed ancestors. Measure after dynamic type, keyboard, rotation and split view. If the keyboard leaves too little room, compact secondary chrome or dock the action to the in-flow portion users can reach. Never cover the field or its explanation.
- Use platform hit slop to make small visual glyphs easy to reach. Expand the real interactive area or use a native hitSlop facility where supported. Check ancestor clipping and neighboring targets at corners and shared edges. Prefer about 44 pt on Apple touch surfaces, 48 dp on Android and a comfortable 44 CSS px on web touch controls. Use each platform’s unit and criteria.
- Put a short visible label below each interactive icon in navigation and action groups. Use the familiar verb or destination, keep the label within the hit target, and let it size with the user’s text preference. In dense rows use adjacent text or a labeled overflow menu to retain clarity. A label and icon should expose one accessible name. Hide ornamental duplicates from assistive technology.

## Choose a navigation pattern

| Pattern | How to build it | Check |
| --- | --- | --- |
| Scroll-responsive top bar | Collapse an expanded title as actual content scrolls. Interpolate its position and size toward a compact persistent heading. Keep one semantic heading and reserve final geometry. Use a stable boundary or hysteresis so small reversals do not flicker. | Scroll slowly back and forth, reach the top by keyboard, rotate and use reduced motion. Keep navigation and the pinned task accessible. |
| Floating pill toolbar | Group a few related actions with labels and a stable selected indicator. Use opaque or sufficiently contrasted material over busy content. Dock it on small screens where it would obscure the task. | Check the last line, text selection handles, zoom, system inset and a keyboard focus ring at either end. |
| Bottom bar expanding into a menu | Keep the trigger anchored and expand a surface upward from it. Leave room for the keyboard and safe area. Use a menu for commands, sheet for a focused task or disclosure for additional navigation. | Trigger, Escape, dismiss, selection, re-open and Back return focus logically. Preserve any unsaved work. |
| Two sideways tabs | Provide two labeled peer destinations and an obvious current indicator. Allow a horizontal swipe if it coexists with system edge navigation. Keep each pane’s scroll position. | Provide tap and keyboard selection, respect RTL, test swipe cancellation, and avoid triggering on vertical scroll. |
| Animated top icon | Use a single compact state transition in the icon slot after activation. Keep the title and target stable. Choose a semantic toggle when the state persists. | Rapid tap reversal and keyboard activation settle on the true state. |
| Lower-right search | Where search is frequent, reserve a reachable trailing slot in the lower bar. For an explicit physical-right design, check RTL and handedness before mirroring. Unroll into the input or open a focused search view. | Keyboard access, clear, dismissal and history return preserve the intended query, results and focus. |
| Responsive workspace | On a wide canvas pair list with detail. Transition to a navigation stack on narrow widths using the same selected identity. | Cross a breakpoint while editing and again after clearing the selection. Focus and draft follow the content. |

## Command menu and shortcut hints

Use for repeat workflows with enough actions or destinations to justify faster retrieval. Build one command registry shared by menus, visible controls and shortcuts. Include stable ID, localized title and aliases, active context, permission, availability reason, shortcut, action handler and confirmation behavior. Resolve latest context at execution time. A hidden command must also be guarded by the application’s permission checks.

1. Provide a visible entry and the platform’s conventional shortcut when available. Check collisions with browser, assistive technology, IME, editor and OS commands. Show correct modifier hints in menus and results. For single-character global shortcuts provide off, remap or focus-scoped behavior.
2. Open with immediate focus in a labeled search box. Use a modal with a combobox/listbox when filtering selectable commands. Separate navigation, recent and action groups. Keep current selection visible, support arrows, Enter and Escape, and restore focus to the invoking control or the new task after navigation.
3. Rank exact and prefix matches ahead of fuzzy aliases. Show the object and scope for actions such as “Archive 12 selected orders.” Avoid destructive default highlights on ambiguous input. Reuse the same review and confirmation path as visible controls. Keep disabled prerequisites readable, with a next step.
4. Test from an input, inside a dialog, during composition, with a reduced role and after the selected object changes. A shortcut and a click firing together must produce a single intent.

## Amazon-style safe triangle

Use a forgiving path for hover navigation with adjacent submenus. Prefer an existing tested safe-polygon facility. The geometry protects diagonal movement from a parent row to its open child while crossing neighboring rows.

- On fine-pointer movement, retain a recent point inside the active trigger. Determine the submenu’s actual near edge after collision placement. Use the two edge corners with a modest buffer and the recent point as a triangle. Flip the axis for a menu that opens left, above or below.
- While the pointer travels toward that edge within the corridor, briefly defer switching the open parent. Compare recent samples for distance to the destination. End the grace period on entry, clear movement away, a short bounded timeout, or a deliberate click on another item. Recompute after scroll or resize. Clear timers on close and unmount.
- Never lay a blocking transparent element over neighboring controls. Keep hover timing separate from keyboard and explicit click activation. On touch, use direct taps and a labeled way back. Test both slow diagonals, abrupt vertical movement, a collision-flipped menu, RTL and zoom.

## Sheets, swipe and predictive Back

Use native navigation transitions and sheets where available. Define who owns each gesture before animation begins. A scrolling child owns vertical movement while it can consume it. A downward sheet drag starts from the handle or the appropriate content boundary. Preserve OS edge gestures. Use a visible close action, scrim behavior appropriate to risk, keyboard dismissal and deliberate focus return.

For a gesture, track the pointer directly. On release combine distance and signed velocity to choose a permitted detent. Clamp projection and allow catching a settling surface. Cancel cleanly on pointer cancellation, lost capture, unexpected route change or loss of focus. Confirm discard of meaningful unsaved changes through the same policy as Back.

For Android predictive Back, let the system predict the destination when supported. For custom handling, use platform progress, cancellation and commit callbacks. Preview visual progress against the real prior state. Cancellation restores the current screen, draft and focus. Commit pops once and restores the previous context. Give the topmost overlay, keyboard and navigator appropriate priority. Use native interactive pop on iOS. On web, honor browser history and native back gestures. Test a half gesture, a canceled gesture, rapid repeated Back and text entry with the keyboard open.
