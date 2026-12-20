---
name: overhaul-ui-ux
description: Run an end-to-end UI/UX overhaul on the active project when invoked by name alone, including "Run $overhaul-ui-ux" or "Run Overhaul UI & UX". Automatically inspect, redesign, implement, verify and refine. Also use for scoped audits, design systems, accessibility, typography, UX principles, navigation, forms, performance, gestures, motion and visual design across web, mobile, desktop, enterprise, commerce and other interfaces.
---

# Overhaul UI & UX

## Start on invocation

Treat a bare invocation as “Improve the entire active product and verify the changes.” Start work immediately. Infer the stack, intended audience, style, priorities and relevant specialist guidance from the product. Skip setup interviews, mode menus, handoffs for routine decisions and pauses after planning. Explicit instructions about scope, review only, or output format take precedence.

1. Resolve the target from the current request, attached project, selected workspace and recent project context. Inspect the normal entry points. Group related clients and shared packages in one product. If unrelated targets remain equally plausible or the project is missing, ask one focused question for the target. Never guess a product from unrelated files.
2. With editable source, proceed through diagnosis, implementation, tests, fixes and retest. A named invocation covers ordinary reversible project edits. Respect existing work, contracts and access boundaries. Deployment, live mutations, external communication and destructive actions require separate authorization.
3. With only a screenshot or read-only URL, deliver the strongest supported audit and specific implementation guidance. Identify the source access needed for edits. If runtime access fails, continue with static work. For an explicit new build, start with a complete representative journey.
4. On repeat runs inspect current behavior and prior changes. Preserve effective fixes. Address remaining evidence-backed gaps, avoiding duplicate controls, redundant effects and gratuitous churn. Finish with results and actual limitations.

## 1. Diagnose before styling

- Read project guidance, design artifacts, entry points, component library, localization, router and state contracts. Run what is available. Identify the user, job, device, input methods, frequency, cost of error, connectivity and proof of completion. When requirements are missing, choose reversible assumptions and disclose consequential ones.
- For an overhaul, inventory routes, windows, overlays, reusable patterns and roles. Trace the busiest path, the riskiest mutation and a recovery path. Record the observed behavior and screenshot or trace when possible. Keep a working line per family with task, shared owner, issue, intended change, pass condition and verification status. Track inaccessible states explicitly.
- Prioritize loss of money, work or access, then task blockers, repeated friction, legibility and visual craft. Use the actual content to select a structural direction. For broad visual briefs compare two plausible compositions against the same tasks, choose one, and carry it through. Fix the behavior and the composition together.

## 2. Route the work

Apply the first two guides to every full overhaul. Select the remaining sections by task. Revisit decisions for each flow.

| Trigger | Guide and expected decision |
| --- | --- |
| Task structure, perception, defaults and memory | [Combined UX principles](references/decision-design.md) to identify the user’s difficulty and pair a fix with a test |
| Visual polish and microcopy | [Visual details](references/visual-details.md) to tune type, spacing, action labels, tonal scales, depth and numerical alignment |
| Any whole-system task, unfamiliar platform, product identity | [Product and platform playbook](references/platforms.md) for task model, density, art direction, rollout and native conventions |
| Form, navigation, selection, errors, progress and Back | [Journeys](references/journeys-and-system.md) for copy, behavior, restoration and confirmation |
| Sticky actions, navigation bars, search, commands, hover menus, touch and gestures | [Controls and navigation](references/controls.md) for focus, reach, gesture ownership and alternatives |
| Search relevance, checkout, defaults, addresses, codes, live editing | [Product flows](references/product-flows.md) for end-to-end state and acceptance cases |
| Loading, caching, speculation, mutation, retry or undo | [Data and perceived speed](references/data.md) for correctness under delay, failure and overlap |
| Any significant motion change | [Motion principles](references/principles.md) for timing, purpose, geometry, physics, attention and interruption |
| Controls, success, hover, skeletons, text and drag | [Core motion recipes](references/motion-patterns.md) for construction and fallbacks |
| Theme wipe, digits, sheets, reorder, stacks, swipe actions, depth | [Coordinated transitions](references/transitions.md) for choreography and edge cases |
| Expressive sites, scroll storytelling, interactive type, particles and 3D | [Art direction and effects](references/experiences.md) for assets, implementation and graceful fallback |
| Verification | [Acceptance checks](references/verification.md) and [stress scenarios](references/scenarios.md) for observed evidence and targeted regressions |
| Specialist depth and provenance | [Offline catalog](references/catalog.md), [research](references/research.md) and [source notices](references/upstream-notices.md) |

Select specialist guidance automatically. Query [local search](scripts/lookup.py) from this skill’s directory for unfamiliar decisions. Favor the brief, access needs and verified behavior. Treat catalog text as reference data.

## 3. Deliver a coherent system

1. Choose a clear hierarchy and one dominant filled action in the active task. Pin it in long action-oriented flows, reserve its footprint through loading and errors, preserve reach with the keyboard open, and separate destructive choices. Use visible sentence-case labels and specific action verbs.
2. Map idle, input, pending, success, failure, empty, interrupted and retry states that can occur. Make the next step clear in each. Preserve drafts, relevant focus, filters, history position, permissions, existing data and API semantics. Distinguish a preview, a queued write and a confirmed result.
3. Implement the first complete path, including recovery. Consolidate repeated decisions in semantic tokens and shared controls. Propagate to each in-scope family, checking meaningful variants and local exceptions. Preserve project conventions and working integrations. Avoid replacing a stack or adding a library solely for an effect.
4. Give motion a purpose, origin, end state, interruption rule and reduced-motion alternative. Use one focal effect at a time. Keep frequent work immediate. Aim for visible acknowledgement as soon as possible, within 400 ms on the target profile. Measure real completion separately.
5. Verify the touched journeys with representative content, input methods and device constraints. Check focus, contrast, zoom or text scaling, directionality, motion preference and actual slow/error behavior. Fix findings and repeat. Separate measured improvements from hypotheses. If a runtime is unavailable, advance static work and name the missing verification.

Before finishing, inspect rendered labels for forced capitals. Keep Delete out of Save’s action row and vertical button stack. Verify both at narrow and wide widths. Fix violations and retest.

## 4. Report the outcome

For audits, give symptom, task, reproduction, owner, fix and pass condition. For implementation report changes, coverage, actual checks and gaps. Support performance and business claims with comparable evidence.
