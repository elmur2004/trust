---
name: rtl-ui
description: How to build TRUST screens — RTL layout, design tokens, fonts, shadcn components, exception-first patterns, Arabic copy and numbers. Use for any UI work in staff, field or portal.
---

Read `design/DESIGN_SYSTEM.md` (tokens, components, patterns) and look at `design/references/*.png` for the feel.

Setup facts:
- `<html lang="ar" dir="rtl">` from next-intl locale; Radix `DirectionProvider dir="rtl"`.
- Fonts via `next/font/google`: Alexandria (display/KPIs) and IBM Plex Sans Arabic (body) → CSS vars `--font-display`, `--font-body`.
- Tokens in `src/styles/tokens.css`, mapped in Tailwind v4 `@theme` (`bg-canvas`, `bg-surface`, `text-ink-900`, `bg-gold-500`, `text-gold-700`, `rounded-card` = 24px…).
- shadcn components live in `src/components/ui`, restyled to tokens; product components in `src/components/trust` (KpiCard, HeroKpiCard, PlanActualBar, ApprovalCard, ExceptionList, DataTable, GalleryGrid, ChatThread, EmptyState, MoneyText, QtyText, StatusChip, PeriodSwitcher, CameraCapture).

Rules:
- Logical classes only (`ms-4`, `pe-2`, `start-0`, `text-start`). ESLint forbids physical ones.
- Every string from `useTranslations()`; keys in both `ar.json` and `en.json`.
- Money with `<MoneyText value=… />`, quantities with `<QtyText value=… unit=… />`; tabular numbers.
- Every data view has skeleton, empty and error states. Review lists open on "يحتاج مراجعة".
- Staff pages: header (title, breadcrumb, actions, period switcher) → KPI strip → content cards. Max one gold hero card.
- Field pages: bottom nav, one primary action, 48 px targets, test at 390 px.
- Portal: pill nav, hero progress card, gallery; locked state renders `<PortalLockedScreen />` only.
- Charts (Recharts): ink for actual, gold for planned/secondary, striped gold for plan bars.
