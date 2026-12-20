# Visual details for production interfaces

Use this pass on every full redesign. Inspect a real filled screen, an empty screen, a failure, a longer translation and a narrow layout. Start with the project’s tokens and adjust shared primitives before individual screens. The numbers below are starting points for visual testing.

## Action labels and separation of Save and Delete

- Use sentence case and name the result. Replace “Submit” with “Save changes,” “Send request,” “Create workspace,” or “Pay EGP 820” as appropriate. Name the actual next stage when a button only opens a review. Check computed styles as well as strings. Preserve sentence case in field labels, table headings, tabs and buttons, including at mobile breakpoints. Avoid uppercase transforms on ordinary labels. Keep proper names and abbreviations intact. Let the visible label supply the accessible name.
- Keep the primary action in its established location. Place Delete in a separate, clearly labeled management or danger area, with physical separation and a different visual treatment. For example, put Delete note in a labeled note management menu in the header and keep Save note at the end of the editor. A separate management region with its own context is another option. A quieter color or confirmation dialog still leaves an accidental hit risk if Delete is directly beside or underneath Save. Recheck tab order, mobile stacking and sticky bars at all breakpoints. When risk warrants confirmation, identify the object and consequence and make cancellation straightforward.
- Use a persistent label above each editable field. Keep essential formats, requirements and recovery text visible while typing. A placeholder can give an example. Test a filled form, autofill, a focused field, a validation error and returning to a saved draft.

## Button height, text size and padding

Start with a label line box around half the button’s height. For a 44 px button try a 16 px font with 22 px line height and about 11 px of vertical space per side, accounting for borders. Let the control grow at larger text sizes. Compare the resulting visual weight with nearby body text. Avoid setting the font itself to half the target height by formula. Check actual cap height, descenders, ascenders, diacritics, icon size and the longest localized action.

Use more horizontal padding than vertical for text buttons, pills and compact controls. Try 16–20 px inline with 10–12 px block padding for a standard button. Keep square icon targets balanced. Let full-width buttons follow their container. Preserve hit area even when the visible element is visually compact. Align a button’s label and glyph optically and reserve pending-state space.

## Typography and vertical rhythm

- Align long paragraphs to the reading start, left in English and right in Arabic. Reserve centering for short display lines where it helps composition. Keep a comfortable reading measure, often 55–75 characters for Latin prose at wide widths. Check actual wrapping, links, hyphenation and long unbroken strings.
- Use tighter leading for headlines than body text. Start around 1.1–1.25 for a Latin display heading and 1.45–1.65 for body copy. Increase for scripts, fonts and diacritics that need it. Inspect multiline headings, browser text spacing overrides and enlarged platform type for collisions. Keep enough space for marks above and below glyphs.
- Give a heading more room above than below so it belongs to what follows. For example, use 32 px between sections and 12 px between heading and content. Remove redundant top space at the start of a screen. Prefer the closest existing spacing tokens. Check if the grouping stays clear when borders are removed.
- Align mixed sizes on a shared text baseline for price and unit, metric and suffix, or title and count. On web use baseline alignment in the flex or grid container. Use native first- or last-baseline guides where appropriate. Keep separate rows available for a long unit or a large text setting.
- Use regular-weight body text on colored surfaces when legibility permits. Move contrast into the foreground/background pairing and grade the background before increasing weight. Make key words distinct without turning the full paragraph into emphasized text.

## Numeric tables and mixed scripts

Right-align comparable numbers in conventional numeric columns, including their matching headers and totals. Use tabular numerals and consistent precision for comparable units. Use decimal alignment when precision varies. Follow local reading conventions for mirrored tables. Keep currency symbols, negative signs, decimal separators and percentages in the correct order. Use locale-aware formatting, directional isolation where needed, meaningful headers and accessible sort indicators.

Treat postal codes, phone numbers, booking references and SKUs as identifiers even if they contain only digits. Keep leading zeros. Preserve the difference between missing, zero and unavailable. Test values from 0.01 to seven digits, a negative value, a missing value, mixed currencies and an active sort.

## Tonal scales, tinted text and dark mode

1. Choose a neutral hue family in context. For dull neutral grays on a cool brand, try a slight blue tint in the shared neutral scale. A warm or monochrome brand may call for a different choice. Keep the hue consistent through each family of shades unless an intentional optical correction improves the result. Vary lightness first, then control chroma to stay in gamut.
2. Try a deep tinted near-black for text on light surfaces and a pale tinted near-white on dark backgrounds. Maintain distinct tokens for primary text, secondary text, labels, links, focus and disabled status. Use pure black or white where necessary for contrast, brand, user preference or forced-colors behavior.
3. On dark surfaces, inspect bright brand fills for glare. Reduce excessive chroma, tune lightness separately and adjust the foreground used on the brand fill. Keep hierarchy, brand identity and semantic status clear in both themes. Test hover, pressed, selected, focus, pending and error states. Avoid lowering opacity across an entire control.
4. Verify rendered contrast against each actual background, including overlays and gradients. For WCAG AA on the web, aim for at least 4.5:1 on normal text, 3:1 on large text and 3:1 for required control and state cues where applicable. In high contrast, preserve native colors, outlines and non-color indicators.

## Layered shadows and light

Choose one plausible light direction and use a consistent elevation scale. Combine a short contact shadow with a low-opacity wider ambient shadow where elevation communicates layering. For example, try a contact layer at 0 1px 2px with 8% dark ink and an ambient layer at 0 6px 16px with 6% dark ink. Test against the actual surface. Skip cast shadows between ordinary rows. Use surface tone, border and separation where shadows disappear in a dark theme.

For a lifted card soften and widen the shadow gradually while reducing its density. Use the same light direction as neighboring controls and restore the original shadow on drop. For interactive motion, profile expensive blur and consider crossfading pre-rendered shadow layers on a decorative wrapper. Ensure elevation never substitutes for a focus ring.

## Final visual review

At narrow and wide sizes, inspect a screenshot first without interacting. Identify the page purpose, current selection, first action and the relationship between each heading and its content. Then navigate by keyboard and touch. Verify that the most attractive element also communicates the correct priority, numeric comparisons are effortless, and a long error does not push the active field under pinned controls. Check 320 CSS px and 200% text enlargement individually and together when supported. Keep short action words and amounts intact. At tight widths stack a label and its value before splitting digits, reduce optional decoration, allow natural word wrapping and let controls grow. If the dialog must scroll, keep its title, focused controls and exit reachable. Repeat in all supported themes.
