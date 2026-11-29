# TRUST Design System

> Light mode only. Arabic RTL first. Brand colours come from the TRUST logo (`public/brand/trust-logo-source.png`).
> Layout and component feel come from the four references in `design/references/`. Read this whole file before building any screen.

## 1. What we take from each reference

| Reference | Take | Leave |
|---|---|---|
| `01-smarthr-dashboard.png` | Information density: KPI strip on top, mini sparklines inside KPI cards, status chips, heatmap, "quick actions" grid of round icon buttons, period switchers (1H/1D/1W/1M), sidebar with grouped sections | Its orange/teal palette |
| `02-finexy-dashboard.png` | The overall feel: warm off-white canvas, large rounded white cards (radius 24), pill top navigation, one **hero accent card** filled with brand colour, black primary buttons, striped bars for "planned vs actual", clean data table with soft header row | Orange — we use gold |
| `03-eva-components.png` | Component state matrix: every component has default / hover / active / focus / disabled, and status variants primary / success / warning / danger / info / control. Sizes giant / large / medium / small / tiny | Its blue |
| `04-hr-app-screens.png` | Employee cards grid, profile with tabs, calendar, notifications drawer, multi-step onboarding, friendly empty states with an illustration and one action | Its blue |

The mix: **Finexy's calm, rounded surfaces + SmartHR's density on dashboards + Eva's state discipline**, coloured with TRUST black and gold.

## 2. Colour tokens

The logo is gold on near-black with cream lettering. In light mode, **ink (black) carries actions and gold carries emphasis**. Gold is never used for small body text on white (contrast too low); use `gold-700` for gold text.

```css
/* src/styles/tokens.css — single source of truth, consumed by Tailwind v4 @theme */
--ink-950: #0A0908;   /* logo background; primary buttons, sidebar active pill */
--ink-900: #161412;   /* headings */
--ink-700: #3A3631;   /* body text */
--ink-500: #6E675E;   /* secondary text */
--ink-400: #9A9288;   /* placeholders, icons */
--ink-300: #CBC4B9;   /* borders strong */
--ink-200: #E7E1D7;   /* borders */
--ink-100: #F1ECE4;   /* table header, subtle fills */

--canvas:  #F6F3ED;   /* app background (warm off-white) */
--surface: #FFFFFF;   /* cards */
--surface-2: #FBF9F5; /* nested panels inside cards */

--gold-50:  #FBF7EF;
--gold-100: #F5EBD8;
--gold-200: #EAD9B8;
--gold-300: #D9C197;
--gold-400: #C1A87F;  /* logo gold (sampled) */
--gold-500: #A88A5F;  /* accent fills, charts, focus ring */
--gold-600: #8D6F46;
--gold-700: #6F5735;  /* gold text on white (AA) */
--cream:    #F6E6CC;  /* logo lettering; text on ink buttons */

--gold-gradient: linear-gradient(135deg, #CDB48A 0%, #A88A5F 55%, #8D6F46 100%);

--success-600: #2E7D4F;  --success-50: #EAF5EE;
--warning-600: #B7791F;  --warning-50: #FDF4E3;  --warning-700: #8A5A10; /* warning text on -50 fills (AA) */
--danger-600:  #C0392B;  --danger-50:  #FBECEA;
--info-600:    #2C6E9B;  --info-50:    #EAF2F8;
```

Usage rules:
- **Primary button**: `ink-950` background, `cream` text. Hover `ink-900`. Focus ring 2px `gold-500` with 2px offset.
- **Secondary button**: white, 1px `ink-200` border, `ink-900` text.
- **Accent / hero card** (one per dashboard at most, like Finexy's orange card): `--gold-gradient` background, `ink-950` text.
- **Charts**: series 1 `ink-950`, series 2 `gold-500`, series 3 `gold-300`, plan vs actual uses striped gold (`repeating-linear-gradient`) for "planned" and solid ink for "actual".
- **Status chips**: dot + label on the `-50` fill with `-600` text. Never colour alone; always a label or icon.
- **Heatmaps** (attendance, stock variance): `gold-100 → gold-400 → gold-700`; danger red only for true exceptions.

## 3. Typography

| Role | Font | Notes |
|---|---|---|
| Display / headings / numbers in KPI cards | **Alexandria** (Google Fonts, Arabic + Latin, geometric like the logo wordmark) | weights 500–700 |
| Body / tables / forms | **IBM Plex Sans Arabic** | weights 400–600, excellent Arabic legibility |
| Numbers | `font-variant-numeric: tabular-nums` everywhere money or quantities appear | Western digits (0-9) by default, setting to switch to Arabic-Indic |

Scale (rem): 0.75 caption · 0.875 small/table · 1 body · 1.125 · 1.25 card title · 1.5 page title · 2 KPI · 2.5 hero KPI.
Load with `next/font/google`, `display: swap`, subsets `arabic` + `latin`.

## 4. Shape, spacing, elevation

- Radius: cards `24px`, inner panels `16px`, inputs/buttons `12px`, chips `999px`.
- Spacing scale 4px base: 4, 8, 12, 16, 20, 24, 32, 40, 48. Card padding 24 (desktop), 16 (mobile).
- Elevation: cards have no heavy shadow; `0 1px 2px rgba(10,9,8,.04), 0 0 0 1px var(--ink-200)`. Popovers `0 12px 32px rgba(10,9,8,.12)`.
- Grid: 12 columns, 24px gutters, max content width 1440px.

## 5. Layout shells

1. **Staff shell (desktop)**: right-side sidebar in RTL (240px, collapsible to 72px icons), grouped sections like SmartHR (الرئيسية، المبيعات، المقايسات، المشاريع، المخازن، الموارد البشرية، المالية، الإعدادات). Top bar: global search (Ctrl+K command palette), quick-create, notifications bell, user menu. Page header: title + breadcrumb + page actions + period switcher.
2. **Field shell (mobile PWA for engineers)**: bottom navigation with 4–5 tabs (اليوم، التاسكات، المخزن، العهدة، المزيد). A big primary action at the top of "Today" that changes by state: تشيك إن ← (working) ← تشيك أوت. Thumb-friendly 48px targets, offline-tolerant queue indicator.
3. **Client portal**: Finexy-style pill top nav (المتابعة، الصور، الشات، الفواتير), hero card with project progress %, gallery grid. Locked state = full-screen blurred background + centred invoice card.

## 6. Components (shadcn/ui based, restyled with the tokens)

Every component ships all Eva states (default, hover, active, focus-visible, disabled, loading) and status variants where relevant. Required set:

- Button (primary/secondary/ghost/danger; sizes lg/md/sm/icon), ButtonGroup, SegmentedControl (period switcher)
- Input, Textarea, Select, Combobox (async search — used heavily in estimates), NumberInput with unit suffix, MoneyInput (EGP), DatePicker (Arabic locale), FileDrop, CameraCapture (live only)
- Checkbox, Radio, Switch, Tabs (underline and pill), Badge/StatusChip, Avatar, Tooltip, Popover, Dialog, Sheet (side drawer), Toast, Command palette
- **KpiCard** (label, value, delta chip, optional sparkline, optional icon), **HeroKpiCard** (gold gradient), **ProgressBar** (plan vs actual, striped), **Heatmap**, **MiniBarChart**, **AreaChart**
- **DataTable** (TanStack): sticky header, column visibility, saved filters, row selection with bulk actions, inline status, RTL aware, dense mode, CSV export, empty state
- **ApprovalCard** (who asks, what, delta vs plan, approve/reject with reason) — used in every approvals queue
- **ExceptionList** (the "show only problems" pattern): grouped by severity with count chips and a one-line reason
- **Timeline / ActivityFeed**, **GalleryGrid** with selection mode (approve for client, download zip), **ChatThread**
- **EmptyState** (line illustration in ink + gold, one sentence, one action), **Skeletons** for every data card

## 7. Patterns

- **Exception-first**: every review page opens filtered to items needing attention, with a toggle "عرض الكل". Counts in tabs: `يحتاج مراجعة (4) · تمت (26)`.
- **Approvals**: one unified inbox for the manager with filters by type (مقايسة، زيادة عن المقايسة، صور للعميل، ديلي ريبورت، عهدة، مرتبات).
- **Plan vs actual** is always shown the same way: striped gold bar = plan, solid ink = actual, red tip when over.
- **Money**: `EGP 125,000.00`-style with Arabic label `ج.م`; negative values in danger colour with a minus sign, never only red.
- **Destructive actions** need a typed reason; irreversible ones (payroll lock, sending estimate) show a summary dialog.
- **Forms**: labels above inputs, helper text below, errors inline in Arabic, autosave drafts for estimates.
- **RTL**: use logical CSS properties only (`ms-*`, `me-*`, `ps-*`, `start`, `end`). Icons with direction (arrows, chevrons) flip; charts' time axes keep left→right.

## 8. Brand assets

- `public/brand/trust-logo-source.png` (black background original). Derive: `trust-mark.svg` (gold mark only), `trust-logo-dark.svg` (mark + ink wordmark for light backgrounds), `trust-logo-light.svg` (on ink), favicon and PWA icons 192/512 + maskable. Until vector files are provided, trace the mark and keep the PNG as reference; ask the owner for the original vector.
- PDF header uses the light-on-ink version on a thin ink band with a gold hairline.
- Watermark on client photos: mark + date, bottom-start, 40% opacity.
