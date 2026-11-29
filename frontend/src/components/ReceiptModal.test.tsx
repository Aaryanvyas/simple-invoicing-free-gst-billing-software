import { describe, expect, test, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import ReceiptModal from './ReceiptModal';

vi.mock('../context/FYContext', () => ({ useFY: () => ({ fyList: [], activeFY: null }) }));

function render(overrides: Partial<Parameters<typeof ReceiptModal>[0]> = {}) {
  return renderToString(
    <ReceiptModal
      ledgerId={4}
      ledgerName="Demo Traders"
      invoiceId={12}
      invoiceNumber="INV-2026-012"
      amountDue={613}
      onClose={() => {}}
      onSuccess={() => {}}
      onError={() => {}}
      {...overrides}
    />,
  );
}

function textOf(html: string): string {
  return html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'").replace(/&amp;/g, '&');
}

describe('ReceiptModal opened for one bill (issue 1170)', () => {
  test('is the "Payment received" sheet for the preselected bill', () => {
    const html = render();
    expect(html).toContain('>Payment received</h2>');
    expect(textOf(html)).toContain('Demo Traders · INV-2026-012');
    expect(html).toContain('aria-label="Close payment received"');
  });

  test('fills in the full amount due and says nothing will be due', () => {
    const html = render();
    expect(html).toMatch(/<input[^>]*id="rcpt-amount"[^>]*value="613"/);
    expect(html).toMatch(/id="rcpt-amount"[^>]*inputMode="decimal"|inputMode="decimal"[^>]*id="rcpt-amount"/);
    expect(textOf(html)).toContain('Full amount due on this bill.');
    expect(textOf(html)).toContain('After this, nothing is due on this bill.');
  });

  test('has Cash chosen when no mode was used before', () => {
    const html = render();
    const chips = [...html.matchAll(/<button[^>]*class="scope-preset scope-preset--tap( scope-preset--on)?"[^>]*aria-pressed="(true|false)"[^>]*>([^<]+)<\/button>/g)];
    expect(chips.map((chip) => chip[3])).toEqual(['Cash', 'UPI', 'Bank transfer', 'Cheque']);
    expect(chips.filter((chip) => chip[2] === 'true').map((chip) => chip[3])).toEqual(['Cash']);
  });

  test('puts Save payment under the form, and the rest behind More details', () => {
    const html = render();
    const text = textOf(html);
    expect(html).toContain('novalidate=""');
    expect(text).toContain('Save payment');
    expect(text).toContain('Change date');
    expect(text).toContain('More details: account, reference, note, other bills');
    expect(text.indexOf('Save payment')).toBeLessThan(text.indexOf('More details'));
    // Not on the main sheet until More details is opened.
    expect(html).not.toContain('id="rcpt-account"');
    expect(html).not.toContain('id="rcpt-ref"');
    expect(text).not.toMatch(/Receipt|Allocate|Unallocated/);
  });
});

describe('ReceiptModal without a bill', () => {
  test('keeps the whole receipt form', () => {
    const html = render({ invoiceId: undefined, invoiceNumber: undefined, amountDue: undefined });
    expect(textOf(html)).toContain('Record Receipt — Demo Traders');
    expect(html).toContain('id="rcpt-account"');
    expect(textOf(html)).toContain('Save Receipt');
    expect(html).not.toContain('scope-preset--tap');
  });
});
