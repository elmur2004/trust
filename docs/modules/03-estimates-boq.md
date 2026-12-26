# M2 — Estimates / BOQ (المقايسة)

## Goal

From "10 days" to "10 minutes". An estimate is built from the catalog, priced automatically, versioned, exported as a branded Arabic PDF, and, once accepted, becomes the project's budget and stock plan.

## Flow

1. Create from: blank, template, or copy of another estimate. Choose client (or lead), region (drives prices), title, area (m²) optional. All of these, the validity date, general terms and notes stay editable on the draft; a client can be left empty but is required to send, and an estimate past its draft with no client gets one once (while no project uses it). Once a version has been sent to a client, the client cannot be changed or cleared (copy to a new estimate instead). A copy keeps no hand-edited price of a catalog line, and says how many lines kept old costs or lost an archived contractor.
2. Add sections (كهرباء، سباكة، مباني، محارة، أرضيات، دهانات، جبس بورد، نجارة، ألوميتال، أعمال شركات…). Sections can come from the category tree automatically.
3. Add lines: Ctrl+K style combobox searching items by name/code/supplier; type quantity; Enter adds the next row. Keyboard-first grid (like a spreadsheet): arrow keys, Tab, paste a column of quantities.
4. Each line shows: item, unit, qty, materials/unit, labour/unit, unit price, total, contractor (optional, changes labour), flags (missing price, overridden).
5. Override unit price → reason required → line shows an "edited" chip; the original computed price is kept for comparison.
6. Totals panel (sticky): materials subtotal, labour subtotal, direct cost, **supervision % (default from settings, editable)**, supervision amount, discount (optional, reason; the reason is internal unless "show to the client" is ticked), **grand total**. Internal-only panel shows margin.
7. **Bundles** ("بند بياخد معاه"): when the user adds an item that has `suggestedWith` items (e.g. tiling suggests adhesive and grout), a one-click "add related items" chip appears. BOM already covers materials; bundles cover related _work items_.
8. Save as template.
9. Submit for internal review → MANAGER approves → **Send**: freezes the version (immutable snapshot), generates PDF, records `sentAt`. Further edits create v2. A version past its validity date cannot be accepted: make a new version and send it.
10. Client accepts (in portal or recorded by staff) → estimate status ACCEPTED → "Create project" button.

## Snapshot rule (critical)

When a version is sent, every line stores: unit, qty, material cost/unit, labour cost/unit, the resolved price sources (material price ids, labour rate id), override, and every BOM component row (material, qty/unit, waste, unit price). Nothing on a sent version reads live prices again. Draft versions compute live and show a "refresh prices" banner when any source changed.

## PDF templates (choose at export)

- `client-summary`: sections with totals per section + grand total, terms, validity, payment schedule. No unit breakdown of materials vs labour.
- `client-detailed`: every line with qty, unit price, total.
- `internal-costing`: materials vs labour vs margin, contractor names, component quantities. Never sent to clients.
- `materials-list`: BOM roll-up (all materials with total quantities) — used for purchasing.
  All templates: TRUST header, client and project data, version number, date, validity, page numbers "صفحة ١ من ٣", Arabic RTL, Alexandria + IBM Plex Sans Arabic embedded.

## Payment schedule

Optional milestones on the estimate (e.g. 30% advance, 30% after rough works, 30% after finishing, 10% handover). On acceptance they become `PaymentMilestone`s on the project.

## Acceptance

- Building a 60-line estimate with the keyboard takes under 10 minutes for a trained user (manual test script in `docs/testing/estimate-speed.md`).
- Total = Σ lines + supervision − discount, rounded to 2 decimals using Decimal (no floats). Property-based tests on the calculator.
- Changing a material price after sending v1 does not change v1's PDF or totals.
- BOM roll-up of an accepted version equals Σ(line qty × component qty × (1+waste)).
