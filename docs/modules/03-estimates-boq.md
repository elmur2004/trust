# M2 — Estimates / BOQ (المقايسة)

## Goal

From "10 days" to "10 minutes". An estimate is built from the catalog, priced automatically, versioned, exported as a branded Arabic PDF, and, once accepted, becomes the project's budget and stock plan.

## Flow

1. Create from: blank, template, or copy of another estimate. Choose client (or lead), region (drives prices), title, area (m²) optional. All of these, the validity date, general terms and notes stay editable on the draft; a client can be left empty but is required to send, and an estimate past its draft with no client gets one once (while no project uses it). Once a version has been sent to a client, the client cannot be changed or cleared (copy to a new estimate instead). A copy of an estimate keeps no hand-edited price of a catalog line, and says how many lines kept old costs or lost an archived contractor; a price edited on a template goes into the estimates made from it, until the item is given another fixed price in the catalog (refreshing the template's prices takes that one too). The title and area of the copied estimate are offered only while the client is the same.
2. Add sections (كهرباء، سباكة، مباني، محارة، أرضيات، دهانات، جبس بورد، نجارة، ألوميتال، أعمال شركات…). Sections can come from the category tree automatically.
3. Add lines: Ctrl+K style combobox searching items by name/code/supplier; type quantity; Enter adds the next row. Keyboard-first grid (like a spreadsheet): arrow keys, Tab, paste a column of quantities.
4. Each line shows: item, unit, qty, materials/unit, labour/unit, unit price, total, contractor (optional, changes labour), flags (missing price, overridden).
5. Override unit price → reason required → line shows an "edited" chip; the original computed price is kept for comparison.
6. Totals panel (sticky): materials subtotal, labour subtotal, direct cost, **supervision % (default from settings, editable)**, supervision amount, discount (optional, reason; the reason is internal unless "show to the client" is ticked), **grand total**. Internal-only panel shows margin.
7. **Bundles** ("بند بياخد معاه"): when the user adds an item that has `suggestedWith` items (e.g. tiling suggests adhesive and grout), a one-click "add related items" chip appears. BOM already covers materials; bundles cover related _work items_.
8. Save as template.
9. Submit for internal review → MANAGER approves → **Send**: freezes the version (immutable snapshot), generates PDF, records `sentAt`. Further edits create v2. A version past its validity date cannot be accepted: make a new version and send it.
10. Client accepts (in portal or recorded by staff) → estimate status ACCEPTED → "Create project" button.

## Fast estimate

A new client's estimate should need the client's sizes and nothing else. Once the office has one template, that is: new estimate from the template → give the office's take-off workbook, or type the sizes → review → send.

### Take-off (الحصر)

- A version has **rooms**: name, kind, how many identical ones, length, width, height, doors and windows. Folded away: floor area and perimeter read from a drawing (they replace the sides), tile height, how high its insulation climbs (empty = the version's own height), ceiling drops, m² added to its walls (a parapet) or taken from them, door and window sizes, openings of other sizes (a door, a window, or a gap with neither), light, socket and water points, AC units. Rows can be pasted from Excel: name, length, width, height, doors, windows. A size can be typed as a sum ("3.6+1.4").
- A building's rooms stand **floor by floor** (الدور). A floor shows its rooms and the area of one of it, folds away, and says how many floors are like it: a typical floor (الدور المتكرر) × 4 counts each of its rooms four times. That number is the floor's own, so two identical baths on one floor stay two baths. A floor is renamed as a whole and keeps its number; a room moved to another floor stands with its rooms and counts as often as it does, and once on a new one. The measure sheets do not repeat with it.
- A line can be **measured**: one measure × factor + extra, in the rooms it names: kinds of rooms, rooms by their own name, or both (none = all). The rule comes from the template, the catalog item, or a guess from the line's words and unit that the person checks before saving. Formulas: `takeoff.ts`; the quantity is rounded once, at the line.
- Saving the rooms rewrites the quantity, materials and total of every measured line. A quantity typed beside a measured one becomes the person's own and stays; one typed before there were rooms only fills the line until they are entered. A line whose rooms, sheet rows or area are gone comes to zero: its quantity was of what is no longer there. A measured line that comes to zero is shown and can be removed in one step; a version with an empty line cannot leave the draft.
- An item added while there are rooms needs no quantity. "Unit area" is the area in the estimate's header.
- Rooms, sheets and rules go with a new version and with a copy for the same client, and freeze with the version. A copy for another client (or for none yet), and a template saved from an estimate, get the rules and the sheets' names only: rooms are drawn on the client's cover. Whatever they measured, typed over by hand or not, starts at zero there; a line nothing measured yet keeps its quantity. Saving a template asks whether the apartment is a typical one: then its rooms and sheets go in it with their sizes. What a template holds (rooms, rows, extras) is in every estimate made from it, to be changed there.
- An estimate that holds pictures, rooms, sheet rows, client materials, notes to the client, a discount or edited prices asks before it is given to another client; the answer is in the audit log. It cannot be left without a client.
- Notes written to a client, under the conditions or beside a line, go with a new version and a copy for the same client, never to another or into a template. The usual sentence of the settings and what is typed on a template go to everybody.

### Measure sheets (كشوف الحصر)

- What is measured piece by piece and not by the room (masonry, façades, gypsum and light lines, cornices, doors, fittings) is a list of its own: a name, a unit, and rows of place, wording, number and sizes. A row can be taken away (an opening in a measured wall). m² multiplies the number by two sizes, running metres by one, m³ by three; any other unit counts the number alone. An empty cell does not multiply, so an area written as one figure stands for itself; a size its unit has no place for is refused.
- A sheet comes to one total, rounded once, never below zero. A line takes that total × factor + extra. A sheet stays while a line is measured from it, filled or not.
- Rows can be pasted from Excel. Limits per version: 200 rooms, 60 sheets, 500 rows in a sheet, 3,000 rows in all.

### From the office's take-off workbook

- The take-off page and "new estimate" read the .xlsx the office measures in. Its walls room by room become rooms, with their own openings, ceilings and insulation height; every other table becomes a measure sheet of its unit. Tabs of prices, purchases, payments and labour days are left out, and so are hidden tabs.
- Quantities are worked out again from the sizes. A total printed in the file that its own rows do not give is listed, with both figures; ours is the one used. A row whose figure its own sizes do not give keeps the file's figure and is listed too. Figures under a table's total that belong to no floor are listed and not read.
- Nothing is written before the person has seen it: rooms, sheets, the totals that differ, the tabs nothing was read from. On the take-off page the file replaces what is there or is added to it, and stays a draft until the page is saved. Replacing is for another unit: the quantities and additions typed by hand for the first one go too, and the page says how many and which area the estimate still has.
- Each line looks for the sheet or the rooms it is about, by its words, unit and the rooms it names. The guess is shown on the page, to change. A sheet two lines fit equally is given to neither: one total in two lines would be paid twice. A sheet about the very work of a line takes the place of a template's plain room measure, never of one with a factor or an extra, or of a typed quantity.
- **Each surface is in one line.** The guesses for the lines of one estimate share the rooms out: the floors one line of tiles lays are left out of "walls and floors" of another; tiles that name no floors go on those no other line lays (all but the bedrooms, with parquet there); a guests' bathroom is the main one under another name, unless the main one has tiles of its own; white boards go where the green ones don't, and the tiles' skirting where the parquet's doesn't. Porcelain under the parquet goes where the parquet goes. A line about a part of a room's walls ("the short wall", "3 walls"), or the paint of doors and windows, is measured by nobody: its quantity is typed. "Walls alone" set by hand on a line of walls and floors stays while another line measures those floors.
- A list of the doors also counts them, without the apartment's own, for the line of the doors and the lines of what a door is fitted with. The threshold of the apartment's own door leaves the list of thresholds when the estimate has a line for it.
- The page says what to look at, and can show those lines alone ("محتاج مراجعة"): a floor measured in two lines, of tiles, parquet or marble, a line that says walls and floors while no line has the floor, a room the apartment doesn't have, a line that comes to zero. Above the lines it names the rooms whose floor no line finishes.
- A new estimate given a take-off file starts from the first template unless the person picks where from. An estimate started from a template or an older estimate **with** a take-off file takes its lines only: every quantity in metres, and every one a rule measures, goes to zero until it is measured; other counts and lump sums stay. Lines left at zero are marked and keep the version in draft.

### From Excel

`/estimates/import` reads an .xlsx or .csv estimate: it finds the table by its headings, the sections, units, quantities, rates, notes and what the client supplied; totals and supervision rows are skipped and listed. A row with a name and a total only is read as a section and listed when its lines do not add up to it; a line whose quantity × price is not the sheet's total is marked, and so are one that repeats a line of its section and one whose row is hidden (or squeezed to nothing) in Excel, which the sheet's total still holds and its paper does not show. Any line can be left out, the marked ones can be shown alone, and the total of the lines to bring in is shown to check against the sheet. The file is measured as it unpacks (60 MB and 100 sheets at most; a .csv is 5 MB and 300,000 cells at most) and only its cells are read. Everything is shown before anything is written. The result is a template or an estimate; lines found in the catalog are linked to it and keep the sheet's price as an edited price; unknown ones can be added to the catalog at a fixed price under a category named like their section. The same words at two prices in one sheet ("cleaning", a lump sum at the end of each section) are two works, each with its own item and price; read again, each is found by its section and its price.

### What the client buys

- A register per estimate of the client's own papers: invoice, return or deposit; counted, duplicate, without a value, or out of scope; its lines, net after discount (spread over them), scan and payments. Totals: bought, paid, still open.
- A line of a paper can name a line of the estimate. On a draft, the line's client materials are the sum of its counted papers (returns taken off); without papers they can be typed. A version in review or sent keeps its figures; back in draft, or in the next version, the lines follow the register again, and a paper moved or deleted meanwhile leaves nothing on its old line.
- An estimate with papers cannot be given to another client.
- The line's total stays TRUST's work. The client's materials are a total of their own, and "cost of the whole finishing" adds the two. Supervision covers them only when switched on for the version.
- A line can say what its quantity or price rests on (**basis**), internal only.

### Comparing versions

Line by line between any two versions: quantity, price, both, new or removed, with the saving on works, supervision, discount and tax, and in total. Lines are matched across versions by `lineKey`, so renaming or moving one does not break the match.

### Excel out

Client and internal workbooks of a version, with live formulas (change a quantity and the total follows) and ready to print on A4: the estimate, the rooms and the comparison with the version before. The internal one also holds the measure sheets, with the quantities of their lines tied to them, and the register of the client's papers as it stands on the day.

## Snapshot rule (critical)

When a version is sent, every line stores: unit, qty, material cost/unit, labour cost/unit, the resolved price sources (material price ids, labour rate id), override, and every BOM component row (material, qty/unit, waste, unit price). Nothing on a sent version reads live prices again. Draft versions compute live and show a "refresh prices" banner when any source changed.

## PDF templates (choose at export)

- `client-summary`: sections with totals per section + grand total, terms, validity, payment schedule. No unit breakdown of materials vs labour.
- `client-detailed`: every line with qty, unit price, total.
- `internal-costing`: materials vs labour vs margin, contractor names, component quantities. Never sent to clients.
- `materials-list`: BOM roll-up (all materials with total quantities) — used for purchasing.
  All templates: TRUST header, client and project data, version number, date, validity, page numbers "صفحة ١ من ٣", Arabic RTL, Alexandria + IBM Plex Sans Arabic embedded.

The client's two are one document on landscape A4 (`src/pdf/templates/estimate-client.tsx`):

1. **Cover**: a plan drawn from the version's own rooms with their names and areas, one per floor (up to four; the repeats of a typical floor are said under it), and marked as an illustration; a general drawing when there are no rooms. A cover picture takes its place. Title, client, and a plate with site, area, dates and number.
2. **At a glance**: the grand total and what makes it, the share of each section, the payments on one line (up to six).
3. **Sections** (`client-detailed` only): numbered, each on as few pages as it needs; every line starts with how it is counted (بالمتر المسطح، بالمقطوعية…) and its name in bold, then the rest of its wording.
4. **Closing sheet**: totals, general terms, the client's own materials, payments, and two boxes to sign; under the last section when all of it fits there, else on a page of its own.

A draft is marked "مسودة" on every page. A version keeps the file made when it was sent, whatever changes in the template later.

### Pictures

One picture for the cover and up to three under each section, with captions of up to 120 letters, on a draft only and in the client's document only. They go to the next version, and from a template to its estimates; never into a copy for another client, or into a template saved from a client's estimate. They freeze with the version, and the files are never deleted.

## Payment schedule

Optional milestones on the estimate (e.g. 30% advance, 30% after rough works, 30% after finishing, 10% handover). On acceptance they become `PaymentMilestone`s on the project.

## Acceptance

- Building a 60-line estimate with the keyboard takes under 10 minutes for a trained user (manual test script in `docs/testing/estimate-speed.md`).
- Total = Σ lines + supervision − discount, rounded to 2 decimals using Decimal (no floats). Property-based tests on the calculator.
- Changing a material price after sending v1 does not change v1's PDF or totals.
- Fast estimate: a new estimate from a template whose lines are measured opens on the rooms; changing one size changes exactly the lines measured from it; the sum of a room's measures equals a hand calculation (4 × 5 × 3 m with one door and one window, in `takeoff.test.ts`).
- Fast estimate: an estimate exported from Excel comes in with the same quantities, prices and section totals; reading it writes nothing. An estimate made from its template has the sheet's price on every line, also where the catalog had an older one or the sheet has the same words at two prices; once an item gets a new fixed price, the next estimates take it.
- Fast estimate: a purchase, its return and its discount leave the line's client materials equal to the money the client spent on it; a sent version does not move; the saving between two versions equals the difference of their grand totals.
- Measure sheets: a line measured from a sheet has the sheet's total, and its materials follow; the total is the hand calculation of its rows (openings taken away, rounded once). Another version or estimate cannot use the sheet, one that a line needs cannot be deleted, and a sent version's sheets do not change.
- Take-off: an estimate made for another client, by a copy or through a template, has no room, no sheet row, no extra and no note of the first one, draws none of them, and has zero where they gave the quantity; a line that loses its rooms or its sheet's rows comes to zero and keeps the version in draft.
- Measure sheets: a kitchen whose floor is in the line of the reception's floors has its walls alone in its own line; the same floor in two lines is said at both, and a floor in none is named.
- Measure sheets: reading the office's workbook writes nothing; each room has the way around it, its height and its own openings; a total the file got wrong is listed and not copied; a typical floor × 4 gives four times its rooms.
- Pictures: a new cover replaces the old one; a fourth picture under a section is refused; an upload sent twice is one picture; a copy for another client has none; a sent version keeps its own.
- BOM roll-up of an accepted version equals Σ(line qty × component qty × (1+waste)).
