import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { useInvoiceComposerStore } from '../../store/useInvoiceComposerStore';

/* #1297. The tests run without a DOM, so the wiring between the item box, the
   page and the add-item sheet is read from the source. */
const source = (file: string) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');
const page = source('./InvoicesPageView.tsx');
const box = source('../../components/ProductCombobox.tsx');

describe('the bill line keeps what was typed in its item box', () => {
  it('hands the typed text to the page and says when the box is left with it', () => {
    expect(page).toContain('onQueryChange={(text) => setTypedName(item.id, text)}');
    expect(page).toContain('onLeaveUnpicked={(text) => runAfterPress(item.id, () => void checkTypedName(item.id, text, true))}');
    expect(box).toMatch(/if \(match\.kind === 'exact'\) handleSelect\(match\.product, 'typed'\);\s*else onLeaveUnpicked\?\.\(query\);/);
  });

  it('opens the list on the matches when a box holding typed text is focused', () => {
    expect(box).toContain('onFocus={handleFocus}');
    expect(box).toMatch(/const filter = filtersOnFocus\(query,/);
    expect(box).toContain('setSearching(filter);');
  });

  it('picks exact matches on Create invoice before the fields are checked', () => {
    const submit = page.slice(page.indexOf('async function handleSubmitInvoice'));
    const pick = submit.indexOf('matchTypedItem(item.typedName');
    const check = submit.indexOf('checkValidity()');
    expect(pick).toBeGreaterThan(0);
    expect(pick).toBeLessThan(check);
  });
});

/* Follow-up to #1298: the page must say "picked by the page" at every place it
   auto-picks, or a typed price is overwritten. Each call site is checked on its own. */
describe('auto-picks keep a typed price', () => {
  it('passes byPage when the box is left with an exact name', () => {
    expect(page).toContain('pickLineProduct(itemId, match.product, true);');
  });

  it('passes byPage when Create invoice picks exact names', () => {
    expect(page).toContain("if (match.kind === 'exact') pickLineProduct(item.id, match.product, true);");
  });

  it('passes byPage when the box picked the item by its typed text, not from the list', () => {
    expect(page).toContain("onChange={(_productId, newProduct, how) => pickLineProduct(item.id, newProduct, how === 'typed')}");
  });

  it('applies byPage through linePickedWith', () => {
    expect(page).toContain('? linePickedWith(item, product, byPage)');
  });

  it('keeps the typed cost on a purchase after Add', () => {
    expect(page).toContain('unit_price: priceAfterAdd(item.unit_price, product.price, isSaleLike, Boolean(item.productId))');
  });
});

describe('"Add … as a new item"', () => {
  it('opens the sheet with the line\'s name and price, marked as the line\'s button', () => {
    expect(page).toContain("onAdd={() => openProductCreateFromLine(item.typedName?.trim() ?? '', item.id, sheetPriceFromLine(item, isSaleLike), true)}");
    useInvoiceComposerStore.getState().openProductCreateFromLine('Tata Salt 1kg', 2, ' 28 ', true);
    const state = useInvoiceComposerStore.getState();
    expect([state.productCreateName, state.productCreatePrice, state.productCreateLineId, state.productCreateFromFix])
      .toEqual(['Tata Salt 1kg', '28', 2, true]);
    useInvoiceComposerStore.getState().openProductCreateModal();
    expect(useInvoiceComposerStore.getState().productCreatePrice).toBe('');
    expect(useInvoiceComposerStore.getState().productCreateFromFix).toBe(false);
    useInvoiceComposerStore.getState().closeProductCreateModal();
  });

  it('moves on to the next unsaved line after Save, only when opened from the button', () => {
    expect(page).toContain('if (productCreateFromFix) focusNextUnsavedLine(itemId, rechecked.lines, rechecked.checks);');
    expect(page).toContain("document.getElementById(`invoice-product-${nextId}-fix`)");
    expect(page).toContain("scrollIntoView({ block: 'center'");
  });
});

/* #1374: typing over a picked item drops the pick, on every form that shares the box. */
describe('typing over a picked item drops the pick', () => {
  const modal = source('../../components/CreateInvoiceModal.tsx');
  const challan = source('../DeliveryChallanFormPage.tsx');

  it('the box tells the page on the key that makes the text differ, before the text is stored', () => {
    expect(box).toContain('onUnpick?: (previous: Product) => void;');
    expect(box).toMatch(/if \(value && onUnpick && selectedProduct && isTypedOver\(val, selectedProduct\)\) \{\s*unpickedRef\.current = selectedProduct;\s*onUnpick\(selectedProduct\);/);
  });

  it('Escape puts the picked item back, as typed so a typed price stays', () => {
    expect(box).toContain("if (unpickedRef.current && !value) { handleSelect(unpickedRef.current, 'typed'); return; }");
  });

  it('leaving the box with the old name typed back keeps the pick; the memory goes when the box is left', () => {
    expect(box).toContain("if (previous && !isTypedOver(query, previous)) { handleSelect(previous, 'typed'); return; }");
    expect(box).toContain('unpickedRef.current = null;');
  });

  it('the cleared pick does not wipe the typed text', () => {
    expect(box).toContain("if (next === '' && unpickedRef.current) return;");
  });

  it('the composer clears the item, the old catalogue price and the serials', () => {
    expect(page).toContain('onUnpick={(previous) => unpickLine(item.id, previous)}');
    expect(page).toContain("{ ...item, productId: '', unit_price: priceAfterUnpick(item.unit_price, previous.price), serials: [], autoFilled: false }");
  });

  it('the Create invoice window and the delivery challan clear the item and the old price', () => {
    expect(modal).toContain('onUnpick={(previous) => {');
    expect(modal).toContain("updateItem(item.id, 'productId', '');");
    expect(modal).toContain("updateItem(item.id, 'unit_price', priceAfterUnpick(item.unit_price, previous.price));");
    expect(challan).toContain('onUnpick={(previous) => updateLine(line.id, {');
    expect(challan).toContain('unitPrice: priceAfterUnpick(line.unitPrice, previous.price),');
  });

  it('the other users of the box keep today\'s behaviour (no onUnpick)', () => {
    for (const file of ['../../components/BOMConfigModal.tsx', 'components/StockUpdateModal.tsx', 'components/SerialPickerModal.tsx', '../marketplace/components/ListingFormModal.tsx', '../analytics/AnalyticsFilters.tsx']) {
      expect(source(file)).not.toContain('onUnpick');
    }
  });
});

/* #1373: the hint waits for the press on a control below the box to end. */
describe('the "isn\'t saved" hint waits for a press to end', () => {
  it('the page holds the check while the box is left by a press, and checks the line again before it shows', () => {
    expect(page).toContain("import { runAfterPress, pressInProgress } from './afterPointerRelease';");
    expect(page).toContain('if (afterPress && !stillTyped()) return;');
  });

  it('a server answer that arrives during a press shows after it', () => {
    expect(page).toContain('if (pressInProgress()) {');
    expect(page).toContain('runAfterPress(itemId, () => { if (stillTyped()) applyTypedMatch(itemId, name, answered); });');
  });

  it('Create invoice checks the typed names at once, not after a press', () => {
    const submit = page.slice(page.indexOf('async function handleSubmitInvoice'));
    expect(submit).toContain('void checkTypedName(item.id, item.typedName ?? \'\')');
  });
});
