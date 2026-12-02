import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Automated accessibility gate on representative guide states. Serious and
// critical findings fail the run — they get fixed, never filtered away.
const PAGES = [
  { name: 'cover', path: './' },
  { name: 'flow slide', path: './?slide=open-space-start' },
  { name: 'edit-mode slide with the teaching toggle', path: './?slide=edit-mode' },
  { name: 'two-path branch', path: './?slide=open-space-two-paths' },
  { name: 'edit-mode dependent group', path: './?slide=edit-mode-dependent' },
];

test.describe('accessibility', () => {
  for (const target of PAGES) {
    test(`axe scan: ${target.name}`, async ({ page }) => {
      await page.goto(target.path);
      await page.waitForLoadState('networkidle');
      const results = await new AxeBuilder({ page }).analyze();
      const blocking = results.violations.filter(
        (violation) => violation.impact === 'serious' || violation.impact === 'critical'
      );
      expect(
        blocking,
        blocking
          .map((violation) => `${violation.id}: ${violation.help} -> ${violation.nodes[0]?.target}`)
          .join('\n')
      ).toEqual([]);
    });
  }

  test('the table of contents is accessible', async ({ page }) => {
    await page.goto('./?slide=open-space-start');
    await page.getByRole('button', { name: 'תוכן העניינים', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'תוכן העניינים' })).toBeVisible();
    const results = await new AxeBuilder({ page }).analyze();
    const blocking = results.violations.filter(
      (violation) => violation.impact === 'serious' || violation.impact === 'critical'
    );
    expect(
      blocking,
      blocking.map((violation) => `${violation.id}: ${violation.help}`).join('\n')
    ).toEqual([]);
  });

  // The other two dialogs of the booklet: search with live results, and the
  // full-size capture. While either is open the page behind it is inert.
  test('the search dialog and the full-size capture are accessible', async ({ page }) => {
    await page.goto('./?slide=edit-mode');
    await page.getByRole('button', { name: 'חיפוש במצגת', exact: true }).click();
    await page.getByRole('textbox', { name: 'חיפוש שאלה, פעולה או כפתור' }).fill('משימה');
    await expect(page.getByRole('dialog').locator('.gb-result').first()).toBeVisible();
    for (const results of [await new AxeBuilder({ page }).analyze()]) {
      const blocking = results.violations.filter(
        (violation) => violation.impact === 'serious' || violation.impact === 'critical'
      );
      expect(blocking, blocking.map((violation) => `search: ${violation.id}: ${violation.help}`).join('\n')).toEqual([]);
    }
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const capture = page.locator('article[data-slide-id="edit-mode"] .gb-shot-button').first();
    await capture.scrollIntoViewIfNeeded();
    await capture.click();
    const lightbox = page.getByRole('dialog');
    await expect(lightbox).toBeVisible();
    await expect(page.locator('.gb-background')).toHaveAttribute('inert', '');
    const results = await new AxeBuilder({ page }).analyze();
    const blocking = results.violations.filter(
      (violation) => violation.impact === 'serious' || violation.impact === 'critical'
    );
    expect(blocking, blocking.map((violation) => `lightbox: ${violation.id}: ${violation.help}`).join('\n')).toEqual([]);

    // Closing returns the reader to the capture they opened.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(capture).toBeFocused();
  });
});
