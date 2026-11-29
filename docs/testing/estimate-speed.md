# Manual test — estimate speed (Phase 2 acceptance)

Goal: a trained user builds a 60-line estimate for "شقة 150م² تشطيب كامل" in under 10 minutes.

1. Start a timer. New estimate → client "أ. محمد سامي" → region الشروق → from template "شقة تشطيب كامل".
2. Delete the نجارة section; add a section "أعمال شركات" and add 3 supplier items filtered by supplier.
3. Using only the keyboard, adjust quantities for 40 lines (Tab/Enter/arrows), paste a column of 10 quantities from Excel.
4. Override one unit price with a reason; change the contractor on two lines and see labour update.
5. Set supervision to 12%, add a 2,000 EGP discount with a reason.
6. Submit for review → approve as manager → send → export `client-summary` and `internal-costing` PDFs.
7. Stop the timer. Record time, friction points and bugs in `docs/STATUS.md`.
