import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PdfLayout } from "@/pdf/layout";

const head = (taxNo?: string) =>
  renderToStaticMarkup(
    // eslint-disable-next-line react/no-children-prop -- a .ts test builds the element by hand
    createElement(PdfLayout, {
      title: "فاتورة",
      company: { name: "TRUST", address: "القاهرة", phone: "01001234567", taxNo },
      children: null,
    }),
  );

describe("PDF header", () => {
  it("prints the tax number when it is set, and nothing when it is not", () => {
    expect(head("123-456-789")).toContain("الرقم الضريبي");
    expect(head("123-456-789")).toContain("123-456-789");
    expect(head("")).not.toContain("الرقم الضريبي");
    expect(head()).not.toContain("الرقم الضريبي");
  });
});
