# TRUST Design System

> Light mode only. Arabic RTL first. Brand colours come from the TRUST logo (`public/brand/trust-logo-source.png`).
> Layout and component feel come from the four references in `design/references/`. Read this whole file before building any screen.

## 1. What we take from each reference

| Reference                  | Take                                                                                                                                                                                                                                                       | Leave                   |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `01-smarthr-dashboard.png` | Information density: KPI strip on top, mini sparklines inside KPI cards, status chips, heatmap, "quick actions" grid of round icon buttons, period switchers (1H/1D/1W/1M), sidebar with grouped sections                                                  | Its orange/teal palette |
| `02-finexy-dashboard.png`  | The overall feel: warm off-white canvas, large rounded white cards (radius 24), pill top navigation, one **hero accent card** filled with brand colour, black primary buttons, striped bars for "planned vs actual", clean data table with soft header row | Orange — we use gold    |
| `03-eva-components.png`    | Component state matrix: every component has default / hover / active / focus / disabled, and status variants primary / success / warning / danger / info / control. Sizes giant / large / medium / small / tiny                                            | Its blue                |
| `04-hr-app-screens.png`    | Employee cards grid, profile with tabs, calendar, notifications drawer, multi-step onboarding, friendly empty states with an illustration and one action                                                                                                   | Its blue                |

The mix: **Finexy's calm, rounded surfaces + SmartHR's density on dashboards + Eva's state discipline**, coloured with TRUST black and gold.

**Direction in one sentence**: a calm site-office ledger. One ink action, gold only for what matters, numbers aligned like
a BOQ, and every phone screen finishes its job without sideways scrolling. The house motif is the **dimension line** of a
floor plan (`dimension-line` utility, `PlanDrawing`): the sign-in panel, empty states, the progress line on the client's
project card. Do not add a second motif.

## 2. Colour tokens

The logo is gold on near-black with cream lettering. In light mode, **ink (black) carries actions and gold carries emphasis**. Gold is never used for small body text on white (contrast too low); use `gold-700` for gold text.

```css
/* src/styles/tokens.css — single source of truth, consumed by Tailwind v4 @theme */
--ink-950: #0a0908; /* logo background; primary buttons, app icons */
--ink-900: #161412; /* headings */
--ink-700: #3a3631; /* body text */
--ink-500: #6e675e; /* secondary text */
--ink-400: #9a9288; /* placeholders, icons */
--ink-300: #cbc4b9; /* borders strong */
--ink-200: #e7e1d7; /* borders */
--ink-100: #f1ece4; /* table header, subtle fills */

--canvas: #f6f3ed; /* app background (warm off-white) */
--surface: #ffffff; /* cards */
--surface-2: #fbf9f5; /* nested panels inside cards */

--gold-50: #fbf7ef;
--gold-100: #f5ebd8;
--gold-200: #ead9b8;
--gold-300: #d9c197;
--gold-400: #c1a87f; /* logo gold (sampled) */
--gold-500: #a88a5f; /* accent fills, charts, focus ring */
--gold-600: #8d6f46;
--gold-700: #6f5735; /* gold text on white (AA) */
--cream: #f6e6cc; /* logo lettering; text on ink buttons */

--gold-gradient: linear-gradient(135deg, #cdb48a 0%, #a88a5f 55%, #8d6f46 100%);

--success-600: #2e7d4f;
--success-50: #eaf5ee;
--warning-600: #b7791f;
--warning-50: #fdf4e3;
--warning-700: #8a5a10; /* warning text on -50 fills (AA) */
--danger-600: #c0392b;
--danger-50: #fbecea;
--info-600: #2c6e9b;
--info-50: #eaf2f8;
```

Usage rules:

- **Primary button**: `ink-950` background, `cream` text. Hover `ink-900`. Focus ring 2px `gold-500` with 2px offset.
- **Secondary button**: white, 1px `ink-200` border, `ink-900` text.
- **Accent / hero card** (one per dashboard at most, like Finexy's orange card): `--gold-gradient` background, `ink-950` text.
- **Charts**: series 1 `ink-950`, series 2 `gold-500`, series 3 `gold-300`, plan vs actual uses striped gold (`repeating-linear-gradient`) for "planned" and solid ink for "actual".
- **Status chips**: dot + label on the `-50` fill with `-600` text. Never colour alone; always a label or icon. One that holds a sentence wraps (`wrap`): input corners instead of a pill, the dot on its first line.
- **Heatmaps** (attendance, stock variance): `gold-100 → gold-400 → gold-700`; danger red only for true exceptions.

## 3. Typography

| Role                                      | Font                                                                            | Notes                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Display / headings / numbers in KPI cards | **Alexandria** (Google Fonts, Arabic + Latin, geometric like the logo wordmark) | weights 500–700                                                    |
| Body / tables / forms                     | **IBM Plex Sans Arabic**                                                        | weights 400–600, excellent Arabic legibility                       |
| Numbers                                   | `font-variant-numeric: tabular-nums` everywhere money or quantities appear      | Western digits (0-9) by default, setting to switch to Arabic-Indic |

Scale (rem): 0.75 caption · 0.875 small/table · 1 body · 1.125 · 1.25 card title · 1.5 page title · 2 KPI · 2.5 hero KPI.
Load with `next/font/google`, `display: swap`, subsets `arabic` + `latin`.

## 4. Shape, spacing, elevation

- Radius: cards `24px`, inner panels `16px`, inputs/buttons `12px`, chips `999px`.
- Spacing scale 4px base: 4, 8, 12, 16, 20, 24, 32, 40, 48. Card padding 24 (desktop), 16 (mobile).
- Elevation: cards have no heavy shadow; `0 1px 2px rgba(10,9,8,.04), 0 0 0 1px var(--ink-200)`. Popovers `0 12px 32px rgba(10,9,8,.12)`.
- Grid: 12 columns, 24px gutters, max content width 1440px.

## 5. Layout shells

1. **Staff shell**: a launcher, no side menu (owner, 2026-12-27). `/home` shows one large icon per app the role can open; an app opens the icons of its pages (`/home/[app]`), or its page when it has only one. The two levels differ on sight: apps are ink tiles with a gold icon, pages are white tiles with an ink icon. A gold count sits on an icon with work waiting. Top bar on every page: the grid button back to the icons (with a dot when work waits), the current app's name, which opens its other pages, global search (Ctrl+K command palette), quick-create (in search on a phone), notifications bell, user menu. Apps, pages, icons and roles live in one list, `src/app/(staff)/_nav.ts`; a new page is added there. Page header: title + breadcrumb + page actions + period switcher.
2. **Field shell (mobile PWA for engineers)**: bottom navigation with 4–5 tabs (اليوم، التاسكات، المخزن، العهدة، المزيد). A big primary action at the top of "Today" that changes by state: تشيك إن ← (working) ← تشيك أوت. Thumb-friendly 48px targets, offline-tolerant queue indicator.
3. **Client portal**: Finexy-style pill top nav (المتابعة، المقايسة، الصور، الشات، الفواتير), hero card with project progress %, gallery grid. Locked state = full-screen blurred background + centred invoice card.

## 6. Components (shadcn/ui based, restyled with the tokens)

Every component ships all Eva states (default, hover, active, focus-visible, disabled, loading) and status variants where relevant. Required set:

- Button (primary/secondary/ghost/tonal/danger/quiet-danger/gold; sizes lg/md/sm/icon), ButtonGroup, SegmentedControl (period switcher)
- Input, Textarea, Select, Combobox (async search — used heavily in estimates), NumberInput with unit suffix, MoneyInput (EGP), DatePicker (Arabic locale), FileDrop, CameraCapture (live only)
- Checkbox, Radio, Switch, Tabs (underline and pill), Badge/StatusChip, Avatar, Tooltip, Popover, Dialog, Sheet (side drawer), Toast, Command palette
- **KpiCard** (label, value, delta chip, optional sparkline, optional icon), **HeroKpiCard** (gold gradient), **ProgressBar** (plan vs actual, striped), **Heatmap**, **MiniBarChart**, **AreaChart**
- **DataTable** (TanStack): sticky header, column visibility, saved filters, row selection with bulk actions, inline status, RTL aware, dense mode, CSV export, empty state
- **ApprovalCard** (who asks, what, delta vs plan, approve/reject with reason) — used in every approvals queue
- **ExceptionList** (the "show only problems" pattern): grouped by severity with count chips and a one-line reason
- **Timeline / ActivityFeed**, **GalleryGrid** with selection mode (approve for client, download zip), **ChatThread**
- **EmptyState** (line illustration in ink + gold, one sentence, one action), **Skeletons** for every data card

### 6.1 Shared pieces to reuse (do not rebuild them in a module)

| Piece (`src/components/…`)                                        | Use                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ui/button`                                                       | One filled `primary` per task. Decisions repeated in rows and cards are `tonal`. A refusal beside an approval is `quiet-danger`. Filled `danger` only confirms a destructive step inside a dialog. Every size is 44 px on touch screens. `wrap` lets a long label take two lines instead of widening the page. |
| `ui/date-input`                                                   | `DateInput`, `TimeInput`, `DateTimeInput`. Typed dd/mm/yyyy or picked from our own calendar (Saturday first). Native `type="date"` and `type="time"` follow the browser's language, so on an English phone they read month first; lint rejects them.                                                           |
| `trust/table`                                                     | `stack` turns rows into cards in a narrow container (lists people open or act on): give each `Td` a `label`, mark the naming cell `lead`. Without it the table scrolls inside its card and `pin` keeps the naming column in view (price matrices). `numeric` aligns decimals in both languages.                |
| `trust/url-filters`                                               | `FilterBar`, `SearchBox`, `SelectFilter`, `DateParam`, `MonthParam`, `Pager`: the state lives in the URL, so Back and a shared link restore it. `ListEmpty` says when the filters are the reason a list is empty and clears them.                                                                              |
| `trust/confirm`                                                   | `useConfirm()` replaces `window.confirm`. The title names the object, the body says what happens, the button repeats the verb. Focus starts on the safe choice.                                                                                                                                                |
| `trust/more-menu`                                                 | Less common and destructive actions of a page header.                                                                                                                                                                                                                                                          |
| `trust/selection-bar`                                             | Bulk actions at the bottom edge while rows are ticked.                                                                                                                                                                                                                                                         |
| `trust/sum-list`                                                  | Labelled amounts that add up; `total` draws the line.                                                                                                                                                                                                                                                          |
| `trust/kpi-card`                                                  | The figure is sized by its card (container units), so millions fit half a phone. Put KPI cards in `phone-pair [--pair-min:9.25rem] sm:grid-cols-2 …`.                                                                                                                                                          |
| `trust/money-text`, `trust/date-text`                             | Figure first, small currency after it, never broken over two lines. Dates are dd/mm/yyyy in Cairo time; `null` is "—" for the eye and "not set" for a screen reader.                                                                                                                                           |
| `trust/sub-nav`                                                   | Tabs of a module. The longest matching address wins.                                                                                                                                                                                                                                                           |
| `trust/inline-error`                                              | Form and action errors. It scrolls itself into view.                                                                                                                                                                                                                                                           |
| `trust/password-input`, `trust/empty-state`, `trust/plan-drawing` | Password with a "show" button; first-use message with one action; the plan motif.                                                                                                                                                                                                                              |

Utilities in `src/styles/globals.css`: `phone-pair` (two equal columns that fall to one when the text is enlarged),
`overlay-scroll` (below), `tap-area` (a 44 px target around a short text link), `dimension-line`, `table-stack`.

### 6.2 Overlays

- A long form opens in a `Sheet`, a short one in a `Dialog` (a bottom sheet on phones).
- The row with the submit button stays on the bottom edge while the fields scroll (`overlay-scroll` finds the last `div`
  of the form with a `button[type=submit]` directly inside it). Keep that row last and flat.
- Delete never sits in Save's row or stack. It lives in `MoreMenu` or in its own place and asks through `useConfirm`.
- Closing gives the focus back to the control that opened the overlay (`ui/return-focus.ts`); for a menu item, to its
  menu button; if the control is gone, to the section around it. Never open a dialog with your own Radix root.
- The calendar of a date field opens beside the field; on a phone it sits in the middle of the screen over a backdrop,
  because there is often no room above or below the field. A tap outside closes the calendar, not the form under it.
- With "reduce motion" on, overlays appear in place (one rule on `[data-state]` in `globals.css`). A
  `motion-reduce:animate-none` class does not work there: the `data-[state=open]:` variant is more specific.

## 7. Patterns

- **Exception-first**: every review page opens filtered to items needing attention, with a toggle "عرض الكل". Counts in tabs: `يحتاج مراجعة (4) · تمت (26)`.
- **Approvals**: one unified inbox for the manager with filters by type (مقايسة، زيادة عن المقايسة، صور للعميل، ديلي ريبورت، عهدة، مرتبات).
- **Plan vs actual** is always shown the same way: striped gold bar = plan, solid ink = actual, red tip when over.
- **Money**: `EGP 125,000.00`-style with Arabic label `ج.م`; negative values in danger colour with a minus sign, never only red.
- **Destructive actions** need a typed reason; irreversible ones (payroll lock, sending estimate) show a summary dialog.
- **Phones**: every screen works at 320 px and with the text at 200%. Rows of buttons and header rows use `flex-wrap`; a cell
  that fills a `phone-pair` row uses `col-span-full`, never `col-span-2` (that would force a second column).
- **Arabic and JSX**: letters of two neighbouring inline elements join when no space is between them, and JSX drops line
  breaks. Always write `{" "}` between a name and the span after it.
- **Where am I**: one `h1` per page; a sub-page keeps its tab marked (`SUB_PAGES` in `field-shell.tsx`, `nav-active.ts`).
- **Forms**: labels above inputs, helper text below (`Field` ties it to the input for screen readers), errors inline in Arabic, autosave drafts for estimates.
- **RTL**: use logical CSS properties only (`ms-*`, `me-*`, `ps-*`, `start`, `end`). Icons with direction (arrows, chevrons) flip; charts' time axes keep left→right.

## 8. Brand assets

- `public/brand/trust-logo-source.png` (black background original). Derive: `trust-mark.svg` (gold mark only), `trust-logo-dark.svg` (mark + ink wordmark for light backgrounds), `trust-logo-light.svg` (on ink), favicon and PWA icons 192/512 + maskable. Until vector files are provided, trace the mark and keep the PNG as reference; ask the owner for the original vector.
- PDFs: documents share `src/pdf/layout.tsx`, the light-on-ink logo on a thin ink band with a gold hairline on the first page and the name of the document on the next ones. The client's estimate is a drawing set of its own on landscape A4 (`src/pdf/templates/estimate-client.tsx`): an ink cover with a grid and a plan in cream and gold lines, one sand sheet for the figures, white sheets for the works, and dimension lines with their ticks as the only ornament. Figures are ink; gold only draws lines and numbers sections.
- Watermark on client photos: mark + date, bottom-start, 40% opacity.
