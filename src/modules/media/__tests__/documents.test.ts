import { describe, expect, it } from "vitest";
import { attachmentHeader, cleanFileName, sniffDocument } from "../documents";

const zip = (...names: string[]) =>
  Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(names.join("\0"), "latin1")]);

describe("sniffDocument: the bytes decide, not the name", () => {
  it("accepts PDF, XLSX, DOCX and DWG", () => {
    expect(sniffDocument(Buffer.from("%PDF-1.7\n…"))).toBe("pdf");
    expect(sniffDocument(zip("[Content_Types].xml", "xl/workbook.xml"))).toBe("xlsx");
    expect(sniffDocument(zip("[Content_Types].xml", "word/document.xml"))).toBe("docx");
    expect(sniffDocument(Buffer.from("AC1032\0\0\0"))).toBe("dwg");
  });
  it("refuses programs, web pages, plain zips and files with macros", () => {
    expect(sniffDocument(Buffer.from("MZ\x90\0"))).toBeNull();
    expect(sniffDocument(Buffer.from("<html><script>alert(1)</script>"))).toBeNull();
    expect(sniffDocument(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniffDocument(zip("photos/1.jpg"))).toBeNull();
    expect(sniffDocument(zip("[Content_Types].xml", "xl/workbook.xml", "xl/vbaProject.bin"))).toBeNull();
    expect(sniffDocument(Buffer.alloc(0))).toBeNull();
  });
});

describe("cleanFileName", () => {
  it("keeps an Arabic name and forces the real extension", () => {
    expect(cleanFileName("عقد المقاولة.pdf", "pdf")).toBe("عقد المقاولة.pdf");
    expect(cleanFileName("invoice.exe", "pdf")).toBe("invoice.pdf");
  });
  it("drops paths, control and direction characters", () => {
    expect(cleanFileName("..\\..\\etc/passwd", "pdf")).toBe("passwd.pdf");
    expect(cleanFileName("a\u202Efdp.exe\r\n", "xlsx")).toBe("afdp.xlsx");
    expect(cleanFileName("", "docx")).toBe("file.docx");
    expect(cleanFileName(null, "dwg")).toBe("file.dwg");
  });
  it("the header carries both an ASCII and a UTF-8 name on one line", () => {
    const h = attachmentHeader('عقد "1".pdf');
    expect(h).not.toMatch(/[\r\n]/);
    expect(h).toContain("filename*=UTF-8''");
    expect(h).toMatch(/^attachment; filename="[\x20-\x7e]*"/);
  });
});
