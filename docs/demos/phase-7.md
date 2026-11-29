# Phase 7 demo — custody, client finance, portal lock, client portal, chats

Seeded data: `pnpm db:seed` (password `Trust@2026`).

- **Custody**: م. شيماء got 5,000 and spent 350 (with a receipt) and 120 (no receipt, with a reason). Both were approved and settled. Two new spends wait for review (900 with a receipt, 85 without). م. يوسف got 3,000 and spent 2,400 on the Zagazig flat (approved).
- **Villa**: the first milestone was invoiced and paid by bank transfer. The second was invoiced, is overdue and partly paid (60,000 by InstaPay); it has an open "فاتورة متأخرة" suggestion.
- **Zagazig flat**: a manual 45,000 down-payment invoice, overdue. Its portal is locked with a message, and its "مركز بالسالب" suggestion is still open.
- **Chats**: a few internal and client messages on both projects, plus the cards the services posted (photos published, payment received, invoice request).

1. **Accountant (ahmed.acc)** → العهد: the engineers with spends waiting come first. Open م. شيماء:
   - The pending spends show their receipt thumbnails, or the "بدون فاتورة" reason.
   - "اختار الكل" → "قبول المختار": they become project costs.
   - "صرف عهدة" / "رد عهدة" move cash; "تصحيح" reverses an approved line; "تسوية" closes the period, and the settlements table shows it.
2. **Site engineer (shaimaa) on a phone** → العهدة:
   - The balance card and "مصروف جديد": amount, category, note, then "صوّر الفاتورة".
   - Or tick "مفيش فاتورة" and write why; without a photo or a reason the form explains what is missing.
   - With no signal the spend waits in "قيد الإرسال" and goes out by itself, photo first. A pending spend can be cancelled.
   - المزيد → المحادثات: the site's internal and client chats.
3. **Accountant** → المالية:
   - الفواتير; the villa → المالية tab: collected, spent and the position, the milestones ("فاتورة من الدفعة"), and "فاتورة يدوية".
   - الدفعات → "تسجيل دفعة": it goes to the oldest due invoice and the rest stays as credit ("توزيع الرصيد" later). "إلغاء الدفعة" needs a reason.
   - المراكز المالية: every active project's collected, spent and position, plus whether it is locked or has suggestions.
4. المالية → قفل البوابة:
   - The suggestions explain themselves ("فاتورة متأخرة · متأخرة 13 يوم", "مركز بالسالب").
   - "قفل البوابة": choose the invoice the client will see, add a message, optionally send the invoice card in the client chat.
   - "تجاهل" needs a reason; the suggestion comes back after 7 days if the condition stays.
   - Active locks: "فتح البوابة" (with a reason) and "سماح مؤقت" (the portal opens until a date, and the client never sees why).
5. **Client of the flat (mona.zag)** → /portal:
   - Every page shows only the card "المتابعة متوقفة لحد سداد المستحق": the amount, invoice number, due date, the accountant's message, payment instructions, the invoice PDF and a call button.
   - Media, ZIP and chat answer 423.
6. **Accountant** records 45,000 for منى فؤاد: "اتسجلت الدفعة — البوابة اتفتحت تلقائي". The client reloads and sees the portal again.
7. **Client of the villa (karim.villa)**:
   - Home: progress, the stage, the next milestone and the next payment.
   - الصور, الفواتير (invoices with paid/open amounts and PDFs, payments without internal names), and المقايسة (the client view, where a submitted change order can be accepted or rejected).
   - الشات: the client chat only.
8. **Manager (mahmoud)** opens the villa → الشات → شات العميل while karim has the portal chat open. Messages appear on the other side within a second (SSE; it falls back to 15 s polling). Edit or delete works for 15 minutes; the manager can delete the client's message (moderation).

Acceptance covered by tests:

- **Money helpers**: open amount, oldest-first allocation, custody balance, position, tolerance.
- **Finance**: partial then full payment, auto-release of the lock on full payment only, a partial payment keeps the lock, payment void, credit allocation, idempotent payments, the allocation cap under the DB trigger, the 423 matrix for a locked portal (media, ZIP, gallery, feed, chat list/post/read, SSE).
- **Custody**: idempotent offline spend, no self-approval, approval posts cost, correction negates it, settle requires no pending spends.
- **Chat**: the client never opens the internal chat, the edit window, moderation.
- **Portal DTOs**: whitelisted keys only (no cost, labour, contractor, margin or internal names).
- **e2e**: custody spend at 390 px (no receipt with a reason, receipt photo with the fake camera, cancel), the accountant approving a pending spend, lock from a suggestion → client card and 423 → release, payment releases the lock by itself, live client chat in both directions.
