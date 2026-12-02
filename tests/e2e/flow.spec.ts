import { expect, test, type Locator } from '@playwright/test';

// REQ-GUIDE-001/002/003: a procedure is a numbered vertical sequence whose
// screenshots really load. Red focus appears only on screenshot uses that
// explicitly request one verified hotspot.
//
// The booklet keeps every sheet in one document and loads captures lazily, as
// the reader approaches them; each check is scoped to its own sheet and brings a
// capture into view before asking whether it painted.
async function expectLoaded(images: Locator) {
  const count = await images.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    const image = images.nth(index);
    await image.scrollIntoViewIfNeeded();
    await expect(image).toBeVisible();
    await expect
      .poll(() => image.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth), {
        message: `screenshot ${index} failed to load`,
      })
      .toBeGreaterThan(0);
  }
  return count;
}

test.describe('flow slides and hotspots', () => {
  test('the edit-mode flow renders ordered steps with loaded, clean screenshots', async ({ page }) => {
    await page.goto('./?slide=edit-mode');
    const flow = page.locator('article[data-slide-id="edit-mode"]').getByRole('region', { name: 'רצף הפעולות' });
    await expect(flow).toBeVisible();

    // Numbered badges appear in order.
    await expect(flow.getByText('1', { exact: true }).first()).toBeVisible();
    await expect(flow.getByText('2', { exact: true }).first()).toBeVisible();

    // Every screenshot in the flow actually painted pixels.
    const count = await expectLoaded(flow.locator('img'));

    // REQ-GUIDE-002/007: every step of this flow is a click on the toggle, so
    // each of its screenshot uses marks that one control — one mark per use.
    await expect(flow.locator('svg title', { hasText: 'עריכה' })).toHaveCount(count);
  });

  test('a screenshot shown without a requested mark stays clean', async ({ page }) => {
    await page.goto('./?slide=open-space-start');
    const flow = page.locator('article[data-slide-id="open-space-start"]').getByRole('region', { name: 'רצף הפעולות' });
    await expect(flow).toBeVisible();
    // 46-open-space-form is shown twice in this procedure: clean while the
    // details are checked, then marked on „הבא" — never two circles on one use.
    const steps = flow.locator('li', { has: page.locator('img[src*="46-open-space-form"]') });
    await expect(steps).toHaveCount(2);
    await expect(steps.filter({ has: page.locator('svg title') })).toHaveCount(1);
  });

  test('the honest failure state never appears on published slides', async ({ page }) => {
    await page.goto('./?slide=open-space-start');
    await expectLoaded(page.locator('article[data-slide-id="open-space-start"] img'));
    await expect(page.getByText('הצילום לא נטען')).toHaveCount(0);
  });
});
