# Journeys and design system

- [Map routes and states](#map-routes-and-states)
- [Primary and destructive actions](#primary-and-destructive-actions)
- [Forms and guided flows](#forms-and-guided-flows)
- [Navigation and restoration](#navigation-and-restoration)
- [Selection, empty states, and feedback](#selection-empty-states-and-feedback)
- [Visual direction and rollout](#visual-direction-and-rollout)

## Map routes and states

For each route family, identify its entry point, the job users are attempting, the main action, where users go next, and what they need when they return. Include direct links, authenticated and restricted views, search and result lists, detail, create/edit, and settings where present. Observe real viewport widths and realistic data volume before moving or combining controls.

Draft a state table for the interactions you are changing. Start with action, pending, confirmed success, failure, cancel, and retry. Include first use, filtered zero results, stale data, permission denial, deleted items, and slow or offline connections where those conditions can occur. Inventory the user-facing copy and controls in each state. Keep valid and recoverable data on failure, prevent duplicate mutations, and handle late results after a new search or route change. Use matching request or operation identity and existing cancellation and idempotency support. Reconcile ambiguous outcomes through the existing API before retrying a mutation that may already have succeeded. Exercise overlapping operations on the same record, such as Save followed by Delete. Use the existing versioning, sequencing, or invalidation behavior so a late Save response cannot resurrect a deleted item in the UI.

## Primary and destructive actions

- Give each page or step a clear main task action. Put related secondary actions nearby in a quieter style. Group infrequent actions into a menu only when discoverability remains suitable. Keep frequent and important actions visible. Use familiar labels and predictable ordering.
- Use the same anchor for a flow’s primary action across steps at a given layout. Reserve enough width for the longest expected label and steady height across idle, validation, pending, success, and retry states. Keep the hit target stable even if an icon or inner visual moves.
- Choose a bottom action area for touch flows when it improves reach. Respect safe areas, the on-screen keyboard, zoom/reflow, RTL, and scrolling. A sticky action area needs space in the scroll container and enough scroll padding to reveal focused fields, errors, and final content. Switch to an in-flow action area if viewport obstruction cannot be avoided. Use logical CSS properties and avoid duplicating the same interactive control for separate breakpoints.
- Use the existing target-size token or aim for about 44 × 44 CSS px for high-use touch controls. That is a comfort default. WCAG 2.2 AA 2.5.8 uses a 24 × 24 CSS px minimum or a qualifying exception, including spacing where applicable. Verify the actual hit areas.
- Put Delete, Remove, or Revoke in a separate group or a clearly labeled item menu. Confirm irreversible actions with the verb, the affected item or count, and the consequence. Make Cancel easy to reach and restore focus to the trigger or a sensible neighbor if the item disappears. When using Undo, verify that the app can truly restore the state within the presented window.
- For duplicate-submit prevention, acknowledge the click immediately and gate repeats at the mutation boundary. Associate a pending status such as “Saving changes…” and keep a useful focus target. For a genuine prerequisite block, show visible guidance beside the action, such as “Add a shipping address to continue,” with a nearby correction path. Use native disabled semantics where their keyboard behavior fits. Use focusable aria-disabled only where discoverability is useful and suppress activation through click, keyboard, form submit, and other handlers as applicable. Keep the explanation available on touch and to assistive tech. Offer actionable validation through an enabled submit when that provides a better path.

## Forms and guided flows

| State or element | Implementation |
| --- | --- |
| Label and input | Keep a short visible label above the input, programmatically associated. Place requirements, examples, units, and format hints next to the label or field. Use appropriate autocomplete, inputmode, type, and native grouping. |
| Interaction timing | Validate at a useful commitment point, typically blur after engagement or submit. After an error appears, clear or update it when the user corrects the field. Reserve live announcements for meaningful changes and avoid announcing every keystroke. |
| Field error | Describe the fix at the field. Use “Enter a valid email address, like name@example.com” for a malformed address, and “Enter your email address” for a missing value. Associate the message and expose invalid state. Keep focus predictable. |
| Failed form submission | Preserve values as appropriate, identify all affected fields, and focus an error summary with links for a longer form or the first invalid field for a short one. Offer Retry for network failures and describe where the work stands. Follow server validation when it returns authoritative field errors. |
| Step progress | Provide a visible “Step 2 of 3” when the total is reliable, along with a descriptive step heading. Expose the current step programmatically. Show accurate milestones or a named current stage for variable-length paths. Allow revisiting steps only where the data and flow support it. |
| Step transition | Preserve entered values going back and forward. On a committed forward transition, make the new heading and progress available promptly and move focus deliberately. On Back, restore the relevant prior point where supported. Keep the action slot predictable in both directions. |
| Completion | Say what finished and what the user can do next. Use a stable success signal for repeated tasks. On consequential actions, use an optional one-shot pulse or check with durable visible feedback and a suitable status announcement. |

Keep labels, headings, button verbs, instructions, and error messages distinct in purpose. Use domain-specific wording the audience recognizes. Make required and optional status clear. Treat sensitive data and destructive operations according to the product’s existing privacy and permission model. Preserve draft values in the live flow during validation and retry. When the product needs recovery after an actual reload, use an authorized draft mechanism with a clear lifetime and avoid storing personal data in URLs or casual client persistence.

## Navigation and restoration

1. Preserve the user’s position on history return. Use the browser or router mechanism if it can restore the actual scroll container. Keep normal top-of-page or anchor behavior for genuinely new navigation.
2. For dynamic or virtualized lists, persist the route entry’s query, filters, sort, loaded window, stable item key, relative offset, and scroll container as applicable. Key by history entry when users can visit the same URL from different positions. Never persist sensitive form values as part of restoration.
3. Restore context before restoring position. Wait for the relevant list segment and layout, then restore exact position when geometry matches. Use the same item and relative offset when geometry shifts. If the item is gone, choose the closest stable neighboring item and keep the filters and list available.
4. Restore appropriate focus without triggering a second scroll. Coordinate router, browser, virtualizer, and programmatic focus so one owner controls each restoration decision. Test deep links, scroll containers, Forward after Back, repeated entries with different positions, changed content, and keyboard returns.
5. For overlays, choose semantics from their purpose. Use menus for commands, comboboxes for editable choices, tabs for related panels, and dialogs for focused tasks. Keep the trigger identity stable and close with Escape where the pattern calls for it. Contain focus and make the background inert only for genuine modals.

## Selection, empty states, and feedback

| Situation | What to show |
| --- | --- |
| Selectable card | A checked mark and visible selected border alongside the appropriate native radio or checkbox state. Give focus its own visible style and support forced colors. For tabs, toggles, and menus, use meaningful pattern-specific affordances and state. |
| First use | Name what will appear and give a concrete start action. Example: “No projects yet. Create a project to start tracking your work.” |
| Filters yielded no matches | Keep filters and search accessible. Say what limited results and offer a relevant adjustment such as “Clear filters.” |
| Access or quota limits | Say what is available and the real next action, such as requesting access or contacting the workspace owner if that path exists. |
| Data failed to load | Explain the failure in task language. Provide a real retry path. Keep useful stale content with a freshness cue when safe. |
| Pending work | Acknowledge the input promptly. Use indeterminate pending feedback if true progress is unknown. Show measured determinate progress only when the backend or operation supplies it. |
| Success or failure | Use visible text and a state cue with appropriate accessible status. Use a polite live region for ordinary asynchronous updates and reserve urgent announcements for cases that need immediate attention. Keep important outcomes or actions available after transient feedback disappears. |

## Visual direction and rollout

- Write one direction sentence grounded in audience and product, then make a few decisions that can be applied across screens. Examples include an editorial content column with expressive headlines, restrained surfaces for a dense operations tool, or a tactile but quiet commerce flow.
- Define or refine semantic tokens for type, spacing, surfaces, text, borders, statuses, focus, and motion. Apply them through shared shell, actions, fields, selections, overlays, and status components. Keep data-rich screens dense enough to scan and reading views comfortably narrow.
- Start body prose around 55–75 characters on a wide view and adjust for font, language, and content. Use a comfortable leading and natural paragraph breaks. Allow narrow screens to use their available width. Test representative RTL and long translations where the product supports them.
- Use heading scale, proximity, whitespace, and restrained contrast to establish priority. Keep active controls and content legible under ordinary and high-contrast modes. Use imagery only where it contributes to the product’s message or the user’s task.
- Compare visual hierarchy across small and large layouts, pending and failure states, long labels, and real content volume. Carry fixes into the shared primitives before propagating across route families. Use existing project documentation conventions for enduring design decisions.
