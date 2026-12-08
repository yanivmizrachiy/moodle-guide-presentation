import { expect, test, type Page } from '@playwright/test';
import { EDIT_MODE_DEPENDENT_ACTIONS, PUBLISHED_GUIDE_SLIDES } from '../../src/data/guideDeck';

// The guide is one continuous booklet: every slide is a sheet of the same
// document, so "being on a slide" means its sheet is the one at the reading line
// and the address bar names it. Every check below therefore looks at the sheet's
// position on screen, not merely at its presence in the page.
function sheet(page: Page, slideId: string) {
  return page.locator(`article[data-slide-id="${slideId}"]`);
}

/** The sheet's top sits at the reading area, just under the fixed top bar. */
async function expectAtReadingLine(page: Page, slideId: string) {
  await expect
    .poll(
      async () =>
        sheet(page, slideId).evaluate((element) => {
          const top = element.getBoundingClientRect().top;
          const bar = document.querySelector('header.gb-topbar')?.getBoundingClientRect().bottom ?? 0;
          return top >= bar - 2 && top <= bar + window.innerHeight * 0.2;
        }),
      { message: `${slideId} should sit at the top of the reading area` }
    )
    .toBe(true);
}

test.describe('navigation', () => {
  test('the cover opens and התחל opens the table of contents', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('heading', { name: 'מדריך למורים במערכת Moodle' })).toBeInViewport();
    await page.getByRole('button', { name: 'התחל', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'תוכן העניינים' })).toBeVisible();
    // Chapters render collapsed; the editing chapter is one of them.
    await expect(page.getByRole('button', { name: 'מצב עריכה', exact: true })).toBeVisible();
  });

  test('a deep link lands on its slide and survives refresh', async ({ page }) => {
    await page.goto('./?slide=edit-mode');
    await expect(sheet(page, 'edit-mode').getByRole('heading', { name: 'איך נכנסים למצב עריכה?' })).toBeInViewport();
    await expectAtReadingLine(page, 'edit-mode');
    await page.reload();
    await expect(sheet(page, 'edit-mode').getByRole('heading', { name: 'איך נכנסים למצב עריכה?' })).toBeInViewport();
    await expectAtReadingLine(page, 'edit-mode');
    expect(page.url()).toContain('slide=edit-mode');
  });

  test('next/previous move between slides and the URL follows', async ({ page }) => {
    await page.goto('./?slide=open-space-start');
    await expect(page.getByRole('heading', { name: 'איך פותחים מרחב למידה במודל?' })).toBeInViewport();
    const index = PUBLISHED_GUIDE_SLIDES.findIndex((item) => item.id === 'open-space-start');
    const next = PUBLISHED_GUIDE_SLIDES[index + 1];

    await page.getByRole('button', { name: 'לשקף הבא', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`slide=${next.id}(&|$)`));
    await expectAtReadingLine(page, next.id);

    await page.getByRole('button', { name: 'לשקף הקודם', exact: true }).click();
    await expect(page).toHaveURL(/slide=open-space-start(&|$)/);
    await expectAtReadingLine(page, 'open-space-start');
  });

  test('a TOC entry deep-links to the exact slide', async ({ page }) => {
    await page.goto('./?slide=open-space-start');
    await page.getByRole('button', { name: 'תוכן העניינים', exact: true }).click();
    await page.getByRole('button', { name: 'מצב עריכה', exact: true }).click();
    await page.getByRole('button', { name: 'מה ניתן לעשות במצב עריכה?' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(
      sheet(page, 'edit-mode-dependent').getByRole('heading', { name: 'מה ניתן לעשות במצב עריכה?' })
    ).toBeInViewport();
    await expectAtReadingLine(page, 'edit-mode-dependent');
    expect(page.url()).toContain('slide=edit-mode-dependent');
  });

  // REQ-CONTENT-004: the edit-mode group is navigation. Every operation listed
  // there is a real button, and it opens the slide that teaches that operation.
  test('every edit-mode operation opens its own slide', async ({ page }) => {
    expect(EDIT_MODE_DEPENDENT_ACTIONS.length).toBeGreaterThan(0);

    for (const action of EDIT_MODE_DEPENDENT_ACTIONS) {
      const slide = PUBLISHED_GUIDE_SLIDES.find((item) => item.id === action.slideId);
      expect(slide, `"${action.slideId}" is listed but not published`).toBeDefined();

      await page.goto('./?slide=edit-mode-dependent');
      await sheet(page, 'edit-mode-dependent').getByRole('button', { name: action.label, exact: true }).click();

      await expect(page).toHaveURL(new RegExp(`slide=${action.slideId}(&|$)`));
      await expect(sheet(page, action.slideId).getByRole('heading', { name: slide!.title })).toBeInViewport();
    }
  });

  // REQ-PRESENTATION-008: reading on is plain scrolling. The address bar follows
  // the sheet being read, without a jump and without a history entry per sheet,
  // so a link copied at any point opens exactly there.
  test('scrolling through the booklet keeps the address on the sheet being read', async ({ page }) => {
    await page.goto('./?slide=open-space-start');
    await expectAtReadingLine(page, 'open-space-start');
    const historyBefore = await page.evaluate(() => history.length);

    const target = PUBLISHED_GUIDE_SLIDES[PUBLISHED_GUIDE_SLIDES.findIndex((item) => item.id === 'open-space-start') + 2];
    await sheet(page, target.id).evaluate((element) => {
      const bar = document.querySelector('header.gb-topbar')?.getBoundingClientRect().bottom ?? 0;
      window.scrollBy(0, element.getBoundingClientRect().top - bar);
    });

    await expect(page).toHaveURL(new RegExp(`slide=${target.id}(&|$)`));
    expect(await page.evaluate(() => history.length)).toBe(historyBefore);
    await expect(page.locator('.gb-where-title')).toHaveText(target.title);
  });

  // Back after a jump returns to the sheet the reader came from.
  test('browser back returns from a jump to where the reader was', async ({ page }) => {
    await page.goto('./?slide=open-space-start');
    await expectAtReadingLine(page, 'open-space-start');
    await page.getByRole('button', { name: 'תוכן העניינים', exact: true }).click();
    await page.getByRole('button', { name: 'מצב עריכה', exact: true }).click();
    await page.getByRole('button', { name: 'מה ניתן לעשות במצב עריכה?' }).click();
    await expectAtReadingLine(page, 'edit-mode-dependent');

    await page.goBack();
    await expect(page).toHaveURL(/slide=open-space-start(&|$)/);
    await expectAtReadingLine(page, 'open-space-start');
  });

  // With motion on, every jump fades the page out for a moment before it
  // moves. A newer move made inside that moment wins: the abandoned
  // jump may not land afterwards and leave the page on one sheet while the
  // address and the chapter indicator name another.
  async function startDistantJump(page: Page) {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('./?slide=open-space-start');
    await expectAtReadingLine(page, 'open-space-start');
    await page.getByRole('button', { name: 'תוכן העניינים', exact: true }).click();
    await page.getByRole('button', { name: 'מצב עריכה', exact: true }).click();
    return page.getByRole('button', { name: 'מה ניתן לעשות במצב עריכה?' });
  }

  /** Long enough for an abandoned jump's fade (240 ms) to have fired. */
  const settleTime = 600;

  test('browser back during a distant jump stays where the reader was', async ({ page }) => {
    const entry = await startDistantJump(page);
    await entry.evaluate((button) => {
      (button as HTMLButtonElement).click();
      history.back();
    });
    await page.waitForTimeout(settleTime);

    const origin = PUBLISHED_GUIDE_SLIDES.find((item) => item.id === 'open-space-start')!;
    await expect(page).toHaveURL(/slide=open-space-start(&|$)/);
    await expectAtReadingLine(page, 'open-space-start');
    await expect(page.locator('.gb-where-title')).toHaveText(origin.title);
    await expect(page.locator('.gb-doc')).not.toHaveAttribute('data-jumping', 'true');
    await expect(sheet(page, 'open-space-start')).toBeFocused();
  });

  test('a next press during a distant jump goes one past the jump', async ({ page }) => {
    const entry = await startDistantJump(page);
    await entry.evaluate(async (button) => {
      (button as HTMLButtonElement).click();
      // One frame: the contents dialog has closed and the page is live again.
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      document.querySelector<HTMLButtonElement>('nav.gb-pager button[aria-label="לשקף הבא"]')!.click();
    });
    await page.waitForTimeout(settleTime);

    const index = PUBLISHED_GUIDE_SLIDES.findIndex((item) => item.id === 'edit-mode-dependent');
    const target = PUBLISHED_GUIDE_SLIDES[index + 1];
    await expect(page).toHaveURL(new RegExp(`slide=${target.id}(&|$)`));
    await expectAtReadingLine(page, target.id);
    await expect(page.locator('.gb-where-title')).toHaveText(target.title);
    await expect(page.locator('.gb-doc')).not.toHaveAttribute('data-jumping', 'true');
    await expect(sheet(page, target.id)).toBeFocused();
  });

  // Owner decision 08.12.2026: the next sheet is reached by the same calm fade
  // as a far one. The page never runs through a scroll on the way: it moves
  // once, while faded out, from where the reader was to the sheet asked for.
  test('the next sheet is reached by a calm fade, never a running scroll', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('./?slide=open-space-start');
    await expectAtReadingLine(page, 'open-space-start');

    const run = await page.evaluate(async () => {
      const doc = document.querySelector('.gb-doc')!;
      const positions = [window.scrollY];
      const onScroll = () => positions.push(window.scrollY);
      window.addEventListener('scroll', onScroll, { passive: true });
      document.querySelector<HTMLButtonElement>('nav.gb-pager button[aria-label="לשקף הבא"]')!.click();
      const fadedOut = doc.getAttribute('data-jumping') === 'true';
      await new Promise((resolve) => setTimeout(resolve, 900));
      window.removeEventListener('scroll', onScroll);
      return { positions, fadedOut };
    });

    const index = PUBLISHED_GUIDE_SLIDES.findIndex((item) => item.id === 'open-space-start');
    const target = PUBLISHED_GUIDE_SLIDES[index + 1];
    const start = run.positions[0];
    const end = run.positions[run.positions.length - 1];
    expect(run.fadedOut).toBe(true);
    expect(end).toBeGreaterThan(start);
    expect(run.positions.filter((y) => y !== start && y !== end)).toEqual([]);
    await expect(page).toHaveURL(new RegExp(`slide=${target.id}(&|$)`));
    await expectAtReadingLine(page, target.id);
    await expect(page.locator('.gb-doc')).not.toHaveAttribute('data-jumping', 'true');
  });

  // The side rail on wide screens names the chapter being read and the sheet
  // inside it, and it is a direct way to any chapter.
  test('the chapter rail highlights the current chapter and jumps to another', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'The rail is a wide-screen control.');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./?slide=edit-mode');
    const rail = page.getByRole('navigation', { name: 'פרקי המדריך' });
    await expect(rail).toBeVisible();

    const editSlide = PUBLISHED_GUIDE_SLIDES.find((item) => item.id === 'edit-mode')!;
    await expect(rail.locator('[aria-current="location"]')).toHaveText(editSlide.title);
    await expect(rail.locator('[aria-current="true"]')).toHaveCount(1);

    const firstChapterSlide = PUBLISHED_GUIDE_SLIDES.find((item) => !item.cover)!;
    await rail.locator('.gb-rail-chapter').first().click();
    await expect(page).toHaveURL(new RegExp(`slide=${firstChapterSlide.id}(&|$)`));
    await expectAtReadingLine(page, firstChapterSlide.id);
  });

  // Search finds a question anywhere in the booklet and takes the reader there.
  test('search opens the matching sheet', async ({ page }) => {
    await page.goto('./?slide=open-space-start');
    await page.getByRole('button', { name: 'חיפוש במצגת', exact: true }).click();
    await page.getByRole('textbox', { name: 'חיפוש שאלה, פעולה או כפתור' }).fill('מצב עריכה');
    const results = page.getByRole('dialog').locator('.gb-result');
    await expect(results.first()).toBeVisible();
    await results.first().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/slide=/);
  });
});
