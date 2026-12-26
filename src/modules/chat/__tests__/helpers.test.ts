import { describe, expect, it } from "vitest";
import { cardHref } from "../cards";
import { canDelete, canEdit } from "../rules";
import { applyMention, mentionedIds, mentionQuery, splitMentions } from "../mentions";

describe("mentions in the composer", () => {
  it("opens on @ at the start or after a space, with what was typed after it", () => {
    expect(mentionQuery("@", 1)).toEqual({ start: 0, q: "" });
    expect(mentionQuery("صباح الخير @أح", 14)).toEqual({ start: 11, q: "أح" });
    expect(mentionQuery("mail@trust", 10)).toBeNull(); // not an address
    expect(mentionQuery("@ أحمد", 6)).toBeNull();
    expect(mentionQuery("@م. أح", 6)).toEqual({ start: 0, q: "م. أح" }); // names have spaces
    expect(mentionQuery("@أحمد\nتمام", 10)).toBeNull(); // the caret left the mention
  });
  it("inserts the picked name and keeps the rest of the text", () => {
    expect(applyMention("يا @أح بص", 6, "م. أحمد")).toEqual({ text: "يا @م. أحمد  بص", caret: 12 });
  });
  it("sends only the picked people whose name is still in the text", () => {
    const picked = [
      { id: "1", name: "أحمد" },
      { id: "2", name: "منى" },
    ];
    expect(mentionedIds("@أحمد تعالى", picked)).toEqual(["1"]);
  });
  it("highlights full names, the longest first", () => {
    expect(splitMentions("يا @أحمد علي و @منى", ["أحمد", "أحمد علي"])).toEqual([
      { text: "يا ", mention: false },
      { text: "@أحمد علي", mention: true },
      { text: " و @منى", mention: false },
    ]);
  });
});

describe("cards open the right page of the reader's app", () => {
  it("client", () => {
    expect(cardHref("CLIENT", "p1", "invoice_request")).toBe("/portal/p1/invoices");
    expect(cardHref("CLIENT", "p1", "payment_received")).toBe("/portal/p1/invoices");
    expect(cardHref("CLIENT", "p1", "change_order")).toBe("/portal/p1/estimate");
    expect(cardHref("CLIENT", "p1", "photos_published")).toBe("/portal/p1/gallery");
  });
  it("office", () => {
    expect(cardHref("ACCOUNTANT", "p1", "invoice_request")).toBe("/projects/p1/finance");
    expect(cardHref("MANAGER", "p1", "change_order")).toBe("/projects/p1/change-orders");
    expect(cardHref("OWNER", "p1", "photos_published")).toBe("/projects/p1/photos");
  });
  it("field: photos only; no link to money pages", () => {
    expect(cardHref("SITE_ENGINEER", "p1", "photos_published")).toBe("/field/photos?projectId=p1");
    expect(cardHref("SITE_ENGINEER", "p1", "invoice_request")).toBeNull();
    expect(cardHref("STOREKEEPER", "p1", "change_order")).toBeNull();
  });
});

describe("edit and delete buttons", () => {
  const m = { mine: true, card: false, deleted: false, createdAt: new Date(0).toISOString() };
  const window = 15 * 60_000;
  it("disappear when the window has passed", () => {
    expect(canEdit(m, window - 1, window)).toBe(true);
    expect(canEdit(m, window + 1, window)).toBe(false);
    expect(canDelete(m, window + 1, window, false)).toBe(false);
  });
  it("a moderator may delete any message that is not a card, but edits none of others", () => {
    expect(canDelete({ ...m, mine: false }, window * 10, window, true)).toBe(true);
    expect(canEdit({ ...m, mine: false }, 0, window)).toBe(false);
    expect(canDelete({ ...m, card: true }, 0, window, true)).toBe(false);
    expect(canDelete({ ...m, deleted: true }, 0, window, true)).toBe(false);
  });
});
