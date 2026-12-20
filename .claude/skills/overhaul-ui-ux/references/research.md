# Research and upstream skills

Use the upstream documents to resolve implementation and review questions. Treat standards as the source for conformance, empirical research as context for the populations and tasks studied, and design-system or library examples as implementation guidance. The included workflow and recipes were written for this skill. They incorporate ideas from the linked work and the original interaction brief. The companion catalog includes selected licensed excerpts and datasets with revision links. Refer to upstream-notices.md for attribution and terms.

- [Agent skills and code libraries](#agent-skills-and-code-libraries)
- [UX research and patterns](#ux-research-and-patterns)
- [Standards and browser behavior](#standards-and-browser-behavior)
- [Motion and verification](#motion-and-verification)
- [How to apply the numbers](#how-to-apply-the-numbers)
- [Additional implementation sources](#additional-implementation-sources)

## Agent skills and code libraries

| What to take forward | Upstream |
| --- | --- |
| Separate product context, design direction, audit, and refinement. Review specific animation and audit instructions when working on motion quality or cross-screen defects. | [Impeccable skill](https://github.com/pbakaus/impeccable/blob/main/plugin/skills/impeccable/SKILL.md) · [Animate](https://github.com/pbakaus/impeccable/blob/main/plugin/skills/impeccable/reference/animate.md) · [Audit](https://github.com/pbakaus/impeccable/blob/main/plugin/skills/impeccable/reference/audit.md) |
| Choose an aesthetic based on audience, purpose, and context. Carry it through typography, composition, and detail in real code. | [Anthropic frontend-design](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md) |
| Use a constraint-led art direction, with a separate rendered verification pass for working UI. | [OpenAI Frontend App Builder](https://github.com/openai/plugins/blob/main/plugins/build-web-apps/skills/frontend-app-builder/SKILL.md) · [Frontend Testing and Debugging](https://github.com/openai/plugins/blob/main/plugins/build-web-apps/skills/frontend-testing-debugging/SKILL.md) |
| Derive tokens for a product and reuse them across surfaces. Use existing component and technology constraints when proposing a system. | [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) · [Design System skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/main/.claude/skills/design-system/SKILL.md) |
| Back visual review with a cross-cutting interaction, typography, accessibility, layout, and performance checklist. | [Vercel Web Design Guidelines skill](https://github.com/vercel-labs/agent-skills/blob/main/skills/web-design-guidelines/SKILL.md) · [Upstream guidelines](https://github.com/vercel-labs/web-interface-guidelines/blob/main/command.md) |
| Evaluate motion by purpose, frequency, duration, easing, interruption, and reduced-motion behavior. | [Emil Kowalski’s Animate skill](https://github.com/emilkowalski/skills/blob/main/skills/animate/SKILL.md) · [Vercel Web Animation Design](https://github.com/vercel-labs/open-agents/blob/main/.agents/skills/web-animation-design/SKILL.md) |
| Ground generated screens in an existing design language and reusable project-level design decisions. | [Google Stitch DESIGN.md skill](https://github.com/google-labs-code/stitch-skills/blob/main/plugins/stitch-utilities/skills/design-md/SKILL.md) |
| Inspect the configured primitives and component implementations before introducing new base UI or registry code. | [shadcn/ui skill](https://github.com/shadcn-ui/ui/blob/main/skills/shadcn/SKILL.md) |
| Inspect examples of animated controls, localized action effects, and expressive details. Treat these as component examples and verify the host app’s semantics, performance, and reduced-motion behavior. | [Motion Primitives](https://github.com/ibelick/motion-primitives) · [Animate UI](https://github.com/imskyleen/animate-ui) · [Magic UI](https://github.com/magicuidesign/magicui) |
| Keep the runnable entry point short and defer detailed references until they apply. | [Agent Skills specification](https://agentskills.io/specification) |

When upstream code is useful in a project, inspect the specific file, dependencies, license, and notices at the version you intend to use. Prefer the existing project primitives where they cover the behavior. A public GitHub file grants no general permission beyond its applicable terms.

## UX research and patterns

| Design decision | Evidence or guidance |
| --- | --- |
| Persist visible labels and preserve useful instructions during entry. | [NN/g on placeholders](https://www.nngroup.com/articles/form-design-placeholders/) · [WAI labeling controls](https://www.w3.org/WAI/tutorials/forms/labels/) |
| Pair field errors with a concrete repair, preserve entered values, and provide navigable summaries for longer forms. | [Baymard inline validation research](https://baymard.com/research-articles/inline-form-validation) · [GOV.UK error messages](https://design-system.service.gov.uk/components/error-message/) · [GOV.UK error summaries](https://design-system.service.gov.uk/components/error-summary/) |
| Use clear action verbs, group consequential actions separately, and make unavailable actions understandable. | [GOV.UK buttons](https://design-system.service.gov.uk/components/button/) · [MDN on aria-disabled behavior](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Attributes/aria-disabled) |
| Show progress through a known sequence and identify the current step. | [USWDS step indicator](https://designsystem.digital.gov/components/step-indicator/) |
| Restore list position and context after Back, especially during list-to-detail exploration. | [Baymard return-to-list research](https://baymard.com/guidelines/1024-returning-from-the-product-page-to-product-lists-or-search-results) |
| Give first-use, no-matches, and other empty states context-specific next steps. | [IBM Carbon empty states](https://www.carbondesignsystem.com/building-blocks/core/patterns/empty-states) |
| Increase effective target area, put controls close to the relevant task, and minimize competing choices while keeping important actions discoverable. | [Fitts’s Law](https://lawsofux.com/fittss-law/) · [Hick’s Law](https://lawsofux.com/hicks-law/) |
| Give prompt feedback and distinguish immediate response from completion of the underlying task. | [Doherty Threshold summary](https://lawsofux.com/doherty-threshold/) · [NN/g on response times](https://www.nngroup.com/articles/response-times-3-important-limits/) |
| Constrain prose width while permitting reflow and supporting changes to text presentation. | [W3C on visual presentation](https://www.w3.org/WAI/WCAG22/Understanding/visual-presentation) · [GOV.UK layout](https://design-system.service.gov.uk/styles/layout/) |

## Standards and browser behavior

| Need | Primary reference |
| --- | --- |
| Text and control contrast, perceptible selection, focus, reflow, keyboard operation, pointer cancellation, drag alternatives, and target size. | [WCAG 2.2](https://www.w3.org/TR/WCAG22/) · [Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum) · [Focus Not Obscured (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum) |
| Predictable form recovery, text errors, error suggestions, serious error prevention, and programmatically determinable status. | [WCAG error identification](https://www.w3.org/TR/WCAG22/#error-identification) · [Error suggestion](https://www.w3.org/TR/WCAG22/#error-suggestion) · [Error prevention](https://www.w3.org/TR/WCAG22/#error-prevention-legal-financial-data) · [Status messages](https://www.w3.org/TR/WCAG22/#status-messages) |
| Appropriate semantics, focus, and keyboard interactions for common primitives. | [WAI modal dialog](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) · [Combobox](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/) · [Menu button](https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/) · [Switch](https://www.w3.org/WAI/ARIA/apg/patterns/switch/) · [Tabs](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/) |
| Browser-managed history restoration and an example of router-level handling. | [MDN History.scrollRestoration](https://developer.mozilla.org/en-US/docs/Web/API/History/scrollRestoration) · [React Router ScrollRestoration](https://reactrouter.com/api/components/ScrollRestoration) |
| Reduced-motion preference and control of interaction-triggered motion. | [MDN prefers-reduced-motion](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion) · [W3C Animation from Interactions](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions) |
| Transition progressive enhancement and logical scroll boundaries. | [MDN View Transition API](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API) · [MDN overscroll-behavior](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/overscroll-behavior) |

## Motion and verification

| Guidance | Primary reference |
| --- | --- |
| Make routine motion efficient and use expressive motion for an intentional role. | [Apple HIG Motion](https://developer.apple.com/design/human-interface-guidelines/motion) · [IBM Carbon motion](https://www.carbondesignsystem.com/building-blocks/foundations/motion/overview) |
| Preserve where an object came from when moving across states. Choose a spatial relationship only where users benefit from it. | [Material motion system](https://m2.material.io/design/motion/the-motion-system.html) · [Microsoft Fluent 2 Motion](https://fluent2.microsoft.design/motion/) |
| Keep high-frequency interactions immediate and use animation for orientation or meaningful feedback. | [Emil Kowalski on frequency](https://emilkowal.ski/ui/you-dont-need-animations) · [Great Animations](https://emilkowal.ski/ui/great-animations) · [Practical Animation Tips](https://emilkowal.ski/ui/7-practical-animation-tips) |
| Use shared layouts, constrained dragging, and system-motion preferences when the installed Motion stack supports them. | [Motion layout](https://motion.dev/docs/react-layout-animations) · [Motion drag](https://motion.dev/docs/react-drag) · [Motion useReducedMotion](https://motion.dev/docs/react-use-reduced-motion) |
| Favor cheaper properties and inspect paint and layout cost. Measure interaction responsiveness with the proper field metric and make slow work visible. | [web.dev animation performance](https://web.dev/articles/animations-guide) · [INP](https://web.dev/articles/inp) · [Optimize INP](https://web.dev/articles/optimize-inp) |
| Combine automated checks with manual interaction testing and relevant environment emulation. | [Playwright accessibility testing](https://playwright.dev/docs/accessibility-testing) · [Playwright emulation](https://playwright.dev/docs/emulation) |

## How to apply the numbers

- The project’s under-400 ms target applies to meaningful feedback. Pursue local acknowledgement as close to immediate as practical. Classic response-time guidance describes distinct user expectations at different time scales. INP’s good field target is at or below 200 ms at p75 and describes interaction-to-next-paint performance. Treat these numbers as different measures.
- WCAG 2.2 AA is a practical verification baseline for the web. WCAG includes exceptions and different conformance levels. The skill’s approximate 44 × 44 CSS px touch comfort default, 55–75 character prose target, and animation timing ranges are implementation choices to validate in context. WCAG 2.2’s Visual Presentation and Animation from Interactions criteria are AAA. Apply reduced-motion support as an explicit product requirement of this skill and verify it directly.
- The more elaborate effects in the motion reference are design recipes adapted from the brief. Evaluate them against observed task frequency, user benefit, access, and performance before adopting them. Claims about drop-off, conversion, or perceived speed require product data or user testing.

## Additional implementation sources

Use the named platform guide for version-sensitive APIs. Treat the timing values and illustrative formulae in the playbooks as adjustable design choices.

### Decision and motion principles

[Peak-End Rule](https://lawsofux.com/peak-end-rule/) · [Von Restorff Effect](https://lawsofux.com/von-restorff-effect/) · [Doherty Threshold](https://lawsofux.com/doherty-threshold/) · [Fitts’s Law](https://lawsofux.com/fittss-law/) · [Hick’s Law](https://lawsofux.com/hicks-law/) · [UX and motion principles](https://loomkit.cc/docs/ux-and-motion) · [iart.ai on animation principles](https://github.com/iart-ai/motion-design-skills/blob/main/skills/animation-principles/references/twelve-principles.md)

### Safe triangles and command access

[useHover](https://floating-ui.com/docs/useHover) · [jQuery menu aim](https://github.com/kamens/jQuery-menu-aim) · [Better Context Menus With Safe Triangles](https://www.smashingmagazine.com/2023/08/better-context-menus-safe-triangles/) · [cmdk](https://github.com/pacocoursey/cmdk) · [Understanding Success Criterion 2.1.4: Character Key Shortcuts](https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts.html) · [Toolbar Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/toolbar/)

### Touch, native controls and navigation

[Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars) · [Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars) · [Search fields](https://developer.apple.com/design/human-interface-guidelines/search-fields) · [About window insets  |  Jetpack Compose  |  Android Developers](https://developer.android.com/develop/ui/compose/system/insets) · [Pressable](https://reactnative.dev/docs/pressable) · [RoundedCornerStyle.continuous](https://developer.apple.com/documentation/swiftui/roundedcornerstyle/continuous) · [Predictive back design  |  Mobile  |  Android Developers](https://developer.android.com/design/ui/mobile/guides/patterns/predictive-back) · [Access progress manually  |  Jetpack Compose  |  Android Developers](https://developer.android.com/develop/ui/compose/system/predictive-back-progress?hl=en) · [API defaults  |  Jetpack Compose  |  Android Developers](https://developer.android.com/develop/ui/compose/accessibility/api-defaults) · [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) · [Bottom sheets  |  Jetpack Compose  |  Android Developers](https://developer.android.com/develop/ui/compose/components/bottom-sheets)

### Direct manipulation, announcements and accessibility

[Toast – Radix Primitives](https://www.radix-ui.com/primitives/docs/components/toast) · [Grid (Interactive Tabular Data and Layout Containers) Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/grid/) · [Understanding Success Criterion 2.2.2: Pause, Stop, Hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html) · [Carousel (Slide Show or Image Rotator) Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/carousel/) · [Slider Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/slider/) · [Understanding Success Criterion 2.5.7: Dragging Movements](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html) · [Understanding Success Criterion 3.3.8: Accessible Authentication (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html)

### Loading, retries, stale data and speculation

[Keeping things fresh with stale-while-revalidate  |  Articles  |  web.dev](https://web.dev/articles/stale-while-revalidate) · [Prerender pages in Chrome for instant page navigations  |  Web Platform  |  Chrome for Developers](https://developer.chrome.com/docs/web-platform/prerender-pages) · [Speculation Rules API - Web APIs](https://developer.mozilla.org/en-US/docs/Web/API/Speculation_Rules_API) · [GitHub - woltapp/blurhash: A very compact representation of a placeholder for an image.](https://github.com/woltapp/blurhash) · [Optimistic Updates](https://tanstack.com/query/latest/docs/framework/react/guides/optimistic-updates) · [AWS on retries and idempotency](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) · [Stripe idempotent requests](https://docs.stripe.com/api/idempotent_requests?lang=curl)

### Cart, typo tolerance, address and code entry

[Product Pages Need to Show 'Estimated Shipping Costs' (Yet 43% of Sites Don't) – Baymard](https://baymard.com/research-articles/show-shipping-costs-on-product-pages) · [Ecommerce Search UX Best Practices 2026 – Baymard](https://baymard.com/research-articles/ecommerce-search-query-types) · [Typo tolerance - Algolia](https://www.algolia.com/doc/guides/managing-results/optimize-search-results/typo-tolerance) · [Addresses – GOV.UK Design System](https://design-system.service.gov.uk/patterns/addresses/) · [Place Autocomplete Address Form  |  Maps JavaScript API  |  Google for Developers](https://developers.google.com/maps/documentation/javascript/examples/places-autocomplete-addressform) · [SMS OTP form best practices  |  web.dev](https://web.dev/articles/sms-otp-form) · [WebOTP API - Web APIs](https://developer.mozilla.org/en-US/docs/Web/API/WebOTP_API) · [Enabling AutoFill for domain-bound SMS codes](https://developer.apple.com/documentation/security/enabling-autofill-for-domain-bound-sms-codes)

### Typography, shape, insets and graphics

[env() CSS function - CSS](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/env) · [text-wrap CSS property - CSS](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/text-wrap) · [font-variant-numeric CSS property - CSS](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/font-variant-numeric) · [corner-shape CSS property - CSS](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/corner-shape) · [Using the View Transition API - Web APIs](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API/Using) · [ScrollTrigger](https://gsap.com/docs/v3/Plugins/ScrollTrigger/) · [WebGL best practices - Web APIs](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices) · [CSS scroll-driven animations - CSS](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Scroll-driven_animations) · [Using the Web Animations API - Web APIs](https://developer.mozilla.org/en-US/docs/Web/API/Web_Animations_API/Using_the_Web_Animations_API) · [Pointer events - Web APIs](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events)

### Performance and contrast

[Web Vitals](https://web.dev/articles/vitals) · [WCAG contrast minimum](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)

### Perception, memory and defaults

Use the [Laws of UX index](https://lawsofux.com/) for conventional names, including the [law of uniform connectedness](https://lawsofux.com/law-of-uniform-connectedness/), [serial position effect](https://lawsofux.com/serial-position-effect/), [Tesler’s law](https://lawsofux.com/teslers-law/), [Postel’s law](https://lawsofux.com/postels-law/) and [Zeigarnik effect](https://lawsofux.com/zeigarnik-effect/). Interpret each as a design hypothesis. Verify actual task success, interruption recovery and comprehension in the intended setting.

For application and limitations, see [NN/g on aesthetic usability](https://www.nngroup.com/articles/aesthetic-usability-effect/), [recognition and recall](https://www.nngroup.com/articles/recognition-and-recall/), [progressive disclosure](https://www.nngroup.com/articles/progressive-disclosure/) and [research on default effects](https://business.columbia.edu/faculty/research/when-and-why-defaults-influence-decisions-meta-analysis-default-effects).

### Copy, spacing and tabular data

Check [GOV.UK action labels](https://design-system.service.gov.uk/components/button/), [numeric tables](https://design-system.service.gov.uk/components/table/) and [W3C text spacing](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html). The proposed type ratios, hue adjustments, control padding and shadow layers are visual starting points. Check them with the target font, scripts, density, accessibility settings and themes.
