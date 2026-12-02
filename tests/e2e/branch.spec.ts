import { expect, test, type Page } from '@playwright/test';

// REQ-GUIDE-004: a genuine two-path split must be visibly split — two lanes
// on desktop, a connected vertical stack on mobile — never prose alone.
// Every sheet of the booklet is in the same document, so each check is scoped
// to the sheet of the slide it is about.
function branchSheet(page: Page) {
  return page.locator('article[data-slide-id="open-space-two-paths"]');
}

test.describe('two-path branch', () => {
  test('both paths and the connector are visible, laid out per viewport', async ({ page }, testInfo) => {
    await page.goto('./?slide=open-space-two-paths');
    const withPath = branchSheet(page).getByRole('region', { name: 'עם קבוצת לימוד' });
    const withoutPath = branchSheet(page).getByRole('region', { name: 'ללא קבוצת לימוד' });
    await expect(withPath).toBeVisible();
    await expect(withoutPath).toBeVisible();
    await expect(branchSheet(page).getByText('או', { exact: true })).toBeVisible();

    const a = await withPath.boundingBox();
    const b = await withoutPath.boundingBox();
    if (!a || !b) throw new Error('branch paths have no layout boxes');
    if (testInfo.project.name === 'desktop') {
      // Side by side: same band vertically, clearly separated horizontally.
      expect(Math.abs(a.y - b.y)).toBeLessThan(48);
      expect(Math.abs(a.x - b.x)).toBeGreaterThan(a.width * 0.5);
    } else {
      // Stacked: the second lane starts below the first.
      const first = a.y < b.y ? a : b;
      const second = a.y < b.y ? b : a;
      expect(second.y).toBeGreaterThan(first.y + first.height * 0.6);
      expect(Math.abs(a.x - b.x)).toBeLessThan(24);
    }
  });

  test('the with-group path circles only its own card on the shared choice screen', async ({ page }) => {
    await page.goto('./?slide=open-space-two-paths');
    const withPath = branchSheet(page).getByRole('region', { name: 'עם קבוצת לימוד' });
    await expect(withPath.locator('svg title')).toHaveText(['עם קבוצת לימוד']);
  });

  // REQ-CONTENT-008/009: the "without study group" card is a real vertical process
  // that continues downward, in one source, into the full add-students how-to —
  // opening steps, then sending the link and the student's enrolment on real
  // captures — joined by the canonical down-arrows, with no red circle.
  test('the without-group card continues downward into the real add-students flow', async ({ page }) => {
    await page.goto('./?slide=open-space-two-paths');
    const withoutPath = branchSheet(page).getByRole('region', { name: 'ללא קבוצת לימוד' });
    const step1 = withoutPath.getByText('פתחנו מרחב ללא תלמידים.');
    const sendLink = withoutPath.getByText('המורה שולח לתלמיד את הקישור שהועתק.');
    const enrol = withoutPath.getByText('התלמיד לוחץ על הכפתור „רשום אותי”.');
    await expect(step1).toBeVisible();
    await expect(sendLink).toBeVisible();
    await expect(enrol).toBeVisible();

    // A genuine top-to-bottom sequence: the enrolment continuation sits below the opener.
    const bTop = await step1.boundingBox();
    const bEnrol = await enrol.boundingBox();
    if (!bTop || !bEnrol) throw new Error('without-group flow steps have no layout boxes');
    expect(bEnrol.y).toBeGreaterThan(bTop.y);

    // Multiple canonical down-arrows carry the card downward through its steps.
    expect(await withoutPath.locator('svg.lucide-chevrons-down').count()).toBeGreaterThanOrEqual(2);

    // The real Moodle captures actually load inside the card. They load lazily,
    // as the reader reaches them, so each one is brought into view first.
    const images = withoutPath.locator('img');
    const count = await images.count();
    expect(count).toBeGreaterThan(0);
    for (let index = 0; index < count; index += 1) {
      const image = images.nth(index);
      await image.scrollIntoViewIfNeeded();
      await expect
        .poll(() => image.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth), {
          message: `capture ${index} failed to load`,
        })
        .toBeGreaterThan(0);
    }

    // The action of each step is marked red — copying the space address, then
    // „רשום אותי" and the success banner.
    await expect(withoutPath.locator('svg title')).toHaveText([
      'העתקת כתובת מרחב הלמידה ללוח',
      'רשום אותי',
      'נרשמתם לקורס בהצלחה',
    ]);
  });
});
