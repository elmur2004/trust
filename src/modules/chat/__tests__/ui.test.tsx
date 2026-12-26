/** The composer and thread rules that need no browser: mutation ids, the hidden tab, and the markup of the states. */
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import ar from "@/i18n/messages/ar.json";
import { nextAttempt } from "../components/attempt";
import { DraftChip, type Draft } from "../components/draft-chip";
import { LoadFailed } from "../components/load-failed";
import { DeletePanel, EditPanel } from "../components/message-bubble";
import { followVisibility } from "../components/visibility";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const html = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="ar" messages={ar} timeZone="Africa/Cairo">
      {node}
    </NextIntlClientProvider>,
  );

describe("the composer's mutation id", () => {
  let n = 0;
  const id = () => `id${++n}`;
  const content = { body: "تمام", attachmentIds: ["a"], mentionUserIds: [] as string[] };

  it("stays for the same content, and changes with a new file or mention, naming what was tried", () => {
    const first = nextAttempt([], content, id);
    expect(first.retryOf).toEqual([]);
    const retry = nextAttempt(first.tried, content, id);
    expect(retry).toMatchObject({ clientMutationId: first.clientMutationId, retryOf: [] });
    const withPhoto = nextAttempt(retry.tried, { ...content, attachmentIds: ["a", "b"] }, id);
    expect(withPhoto.clientMutationId).not.toBe(first.clientMutationId);
    expect(withPhoto.retryOf).toEqual([first.clientMutationId]);
    const mention = nextAttempt(withPhoto.tried, { ...content, mentionUserIds: ["u"] }, id);
    expect(mention.retryOf).toEqual([first.clientMutationId, withPhoto.clientMutationId]);
  });
});

describe("the live connection follows the tab", () => {
  it("closes while hidden and reopens, saying the person came back", () => {
    let listener = () => {};
    const doc = {
      visibilityState: "visible",
      addEventListener: (_: string, fn: () => void) => void (listener = fn),
      removeEventListener: () => {},
    };
    const calls: string[] = [];
    const off = followVisibility(doc, {
      open: (returned) => calls.push(returned ? "back" : "open"),
      close: () => calls.push("close"),
    });
    for (const state of ["hidden", "visible"]) {
      doc.visibilityState = state;
      listener();
    }
    off();
    expect(calls).toEqual(["open", "close", "back", "close"]);
  });
});

describe("chat states", () => {
  const draft: Draft = {
    key: "k",
    name: "crack.jpg",
    file: null as unknown as File,
    fromLibrary: false,
    mediaId: null,
    failed: true,
    preview: null,
  };

  it("a failed upload keeps the file with a retry, which waits for the connection", () => {
    const up = html(<DraftChip draft={draft} online onRetry={() => {}} onRemove={() => {}} />);
    expect(up).toContain("ارفع crack.jpg تاني");
    expect(up).not.toContain(' disabled=""');
    expect(html(<DraftChip draft={draft} online={false} onRetry={() => {}} onRemove={() => {}} />)).toContain(
      ' disabled=""',
    );
  });

  it("a failed first load offers to try again", () => {
    expect(html(<LoadFailed onRetry={() => {}} />)).toContain("حاول تاني");
  });

  it("editing and deleting sit on a light surface with 44 px buttons", () => {
    const edit = html(<EditPanel value="x" busy={false} onChange={() => {}} onSave={() => {}} onCancel={() => {}} />);
    const del = html(
      <DeletePanel mine reason="" busy={false} onReason={() => {}} onDelete={() => {}} onCancel={() => {}} />,
    );
    for (const panel of [edit, del]) {
      expect(panel).toContain("bg-surface");
      expect(panel.match(/<button[^>]*min-h-11/g)).toHaveLength(2);
    }
  });
});
