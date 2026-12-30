import { describe, expect, it } from "bun:test";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import InvoiceModal from "@/components/InvoiceModal";
import type { InvoiceRecord } from "@/lib/invoices";

const example: InvoiceRecord = {
  _id: "fixture-invoice",
  userId: "fixture-user",
  companyName: "Fictional Studio",
  billTo: "Example Client",
  invoiceNumber: "DEMO/2026/0001",
  invoiceDate: "2026-01-01",
  dueDate: "2026-01-15",
  currency: "INR",
  items: [{ name: "Design service", price: 100, quantity: 1 }],
  total: 100,
  convenienceCharge: 0,
  status: "sent",
  createdAt: "2026-01-01",
};

type Props = ComponentProps<typeof InvoiceModal>;
const noop = () => {};
const allHandlers = {
  onEdit: noop,
  onDuplicate: noop,
  onCreateNote: noop,
  onConvert: noop,
  onSettle: noop,
  onDelete: noop,
};
const render = (props: Partial<Props> = {}) =>
  renderToStaticMarkup(createElement(InvoiceModal, {
    invoice: example,
    onClose: noop,
    ...allHandlers,
    ...props,
  }));

const between = (html: string, first: string, last: string) => {
  const start = html.indexOf(first);
  const end = html.indexOf(last, start + first.length);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return html.slice(start, end);
};

describe("InvoiceModal responsive action toolbar", () => {
  it("keeps one close button in the title row above the scrollable action groups", () => {
    const html = render();
    const heading = between(html, "<header", "</header>");
    expect(heading).toContain("DEMO/2026/0001");
    expect(heading).toContain('aria-label="Close dialog"');
    expect(heading).not.toContain("Share on WhatsApp");
    expect(heading).not.toContain("Duplicate");
    expect(html.match(/aria-label="Close dialog"/g)).toHaveLength(1);
    const scrollingBody = between(html, "overflow-y-auto", "<article");
    expect(scrollingBody).toContain('aria-label="Manage invoice"');
    expect(scrollingBody).toContain('aria-label="Export invoice"');
    expect(scrollingBody).toContain('aria-label="Share invoice"');
  });

  it("groups management separately from delivery and uses the same compact size for every action", () => {
    const html = render();
    const management = between(html, 'aria-label="Manage invoice"', 'aria-label="Export invoice"');
    for (const label of ["Edit", "Duplicate", "Credit note", "Debit note", "Settle", "Delete"]) {
      expect(management).toContain(`>${label}</button>`);
    }
    const exports = between(html, 'aria-label="Export invoice"', 'aria-label="Share invoice"');
    for (const label of ["Print / PDF", "HTML", "CSV", "JSON"]) {
      expect(exports).toContain(`>${label}</button>`);
    }
    const toolbar = between(html, 'aria-label="Manage invoice"', "Opens WhatsApp with the message ready.");
    const buttons = toolbar.match(/<button\b[^>]*>/g) ?? [];
    expect(buttons.length).toBeGreaterThanOrEqual(11);
    expect(buttons.every((button) => /\bh-9\b/.test(button))).toBe(true);
  });

  it("puts the share guidance below its buttons and links it to WhatsApp", () => {
    const html = render();
    const share = between(html, 'aria-label="Share invoice"', "<article");
    const describedBy = share.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(describedBy).toBeTruthy();
    expect(share.indexOf("Share on WhatsApp")).toBeLessThan(share.indexOf("Opens WhatsApp with the message ready."));
    expect(share).toContain(`id="${describedBy}"`);
    expect(share).toContain("Invoicey never sends anything for you.");
  });

  it("preserves document-specific and disabled management actions", () => {
    const paid = render({ invoice: { ...example, status: "paid" } });
    expect(paid).not.toContain(">Settle</button>");
    const draft = render({ invoice: { ...example, status: "draft" } });
    expect(draft).not.toContain(">Credit note</button>");
    expect(draft).not.toContain(">Debit note</button>");
    const proforma = render({ invoice: { ...example, documentKind: "proforma" } });
    expect(proforma).toContain(">Convert to invoice</button>");
    expect(proforma).not.toContain(">Credit note</button>");
    const pending = render({ isMutating: true });
    const manage = between(pending, 'aria-label="Manage invoice"', 'aria-label="Export invoice"');
    expect(manage.match(/<button\b[^>]*disabled/g)).toHaveLength(6);
  });
});
