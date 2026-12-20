import { expect, test, type Page } from '@playwright/test';
import { PUBLISHED_GUIDE_SLIDES } from '../../src/data/guideDeck';

// The guide is one continuous booklet (owner decision 02.12.2026): every slide
// is a sheet of a single document that the reader scrolls naturally. This file
// holds the presentation-viewport invariants of SSOT.md for that model:
//
// REQ-PRESENTATION-001  the cover, the first sheet, is as wide as every other
//                       sheet and is one whole screen: its frame is closed and
//                       in view the moment the guide opens, nothing scrolls and
//                       nothing of the next sheet shows until the reader moves
//                       into the guide (owner decision 08.12.2026).
// REQ-PRESENTATION-002  a content sheet is an A4 page that grows with what it
//                       teaches (owner decision 08.12.2026); the document
//                       scrolls, a sheet never scrolls inside itself and is
//                       never clipped shut.
// REQ-PRESENTATION-003  the document is the one scroll surface: no nested
//                       scroll areas, no blank gaps, no jumps when captures load.
// REQ-PRESENTATION-005  the cover carries no navigation controls.
// REQ-PRESENTATION-006  nothing scrolls sideways at any width from 320px up,
//                       and every control a thumb reaches is at least 44px.

// Short browser-content areas are realistic on laptops once browser chrome and
// toolbars take part of the physical screen.
const LAPTOP_VIEWPORTS = [
  { width: 1280, height: 640 },
  { width: 1280, height: 720 },
  { width: 1366, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];

// The widths the owner listed (02.12.2026), split by the project that carries
// the matching device traits: touch phones, then tablets and desktops.
const PHONE_WIDTHS = [320, 360, 375, 390, 412];
const WIDE_WIDTHS = [768, 1024, 1280, 1440, 1920];

const CONTENT_SHEETS = PUBLISHED_GUIDE_SLIDES.filter((item) => !item.cover);

/**
 * What the first screen shows of the cover: the whole closed frame, the whole
 * page, no way to scroll, and none of the sheets behind the gate.
 */
async function expectWholeCover(page: Page, size: string) {
  const cover = page.locator('article[data-cover="true"]');
  const frame = cover.locator('.gb-cover-frame');
  await expect(frame, `${size}: the whole frame is on the first screen`).toBeInViewport({ ratio: 1 });
  await expect(cover.getByRole('heading', { level: 1 }), `${size}: title`).toBeInViewport({ ratio: 1 });
  await expect(cover.getByRole('button', { name: 'התחל', exact: true }), `${size}: התחל`).toBeInViewport({ ratio: 1 });
  await expect(cover.getByRole('link'), `${size}: follow link`).toBeInViewport({ ratio: 1 });

  const metrics = await page.evaluate(() => {
    const root = document.scrollingElement ?? document.documentElement;
    const frameStyle = getComputedStyle(document.querySelector('.gb-cover-frame') as HTMLElement);
    const behindTheGate = [...document.querySelectorAll<HTMLElement>('article[data-slide-id]:not([data-cover])')];
    return {
      scrollHeight: root.scrollHeight,
      viewportHeight: window.innerHeight,
      scrollY: window.scrollY,
      closedFrame: ['Top', 'Right', 'Bottom', 'Left'].every((side) => parseFloat(frameStyle[`border${side}Width` as 'borderTopWidth']) > 0),
      gate: document.querySelector('main.gb-doc')?.getAttribute('data-gate'),
      sheetsShown: behindTheGate.filter((sheet) => sheet.getBoundingClientRect().height > 0).length,
    };
  });
  expect(metrics.scrollY, `${size}: the guide must open at its cover`).toBe(0);
  expect(metrics.gate, `${size}: the gate is closed on the cover`).toBe('closed');
  expect(metrics.closedFrame, `${size}: the frame is closed on all four sides`).toBe(true);
  expect(metrics.scrollHeight, `${size}: the cover page scrolls before the guide is entered`).toBeLessThanOrEqual(metrics.viewportHeight + 1);
  expect(metrics.sheetsShown, `${size}: part of the next sheets is on the page behind the gate`).toBe(0);
}

async function settleFonts(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

/** Problems that would make any part of the booklet unreachable at this width. */
async function sideways(page: Page) {
  return page.evaluate(() => {
    const viewportWidth = document.documentElement.clientWidth;
    const problems: string[] = [];
    const root = document.scrollingElement ?? document.documentElement;
    if (root.scrollWidth > viewportWidth + 1) problems.push(`document scrolls sideways ${root.scrollWidth}>${viewportWidth}`);

    for (const sheet of document.querySelectorAll<HTMLElement>('article[data-slide-id]')) {
      const id = sheet.dataset.slideId;
      // A sheet that is wider than its own box pushes content off the page.
      if (sheet.scrollWidth > sheet.clientWidth + 1) problems.push(`${id}: sheet overflows sideways ${sheet.scrollWidth}>${sheet.clientWidth}`);
      const rect = sheet.getBoundingClientRect();
      if (rect.left < -1 || rect.right > viewportWidth + 1) problems.push(`${id}: sheet off screen ${Math.round(rect.left)}..${Math.round(rect.right)}`);

      // Text and controls inside the sheet stay on the screen.
      for (const element of sheet.querySelectorAll<HTMLElement>('h1, h2, h3, h4, p, li, button, a, img, [role="switch"]')) {
        const box = element.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) continue;
        if (box.left < -1 || box.right > viewportWidth + 1) {
          const label = element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 24) ?? element.tagName;
          problems.push(`${id}: „${label}" off screen ${Math.round(box.left)}..${Math.round(box.right)} of ${viewportWidth}`);
        }
      }
    }

    // The fixed chrome — top bar, pager and the side actions — never pushes a control off the edge.
    for (const element of document.querySelectorAll<HTMLElement>(
      'header.gb-topbar button, nav.gb-pager button, nav.gb-dock button, nav.gb-dock a'
    )) {
      const box = element.getBoundingClientRect();
      if (box.width === 0) continue;
      if (box.left < -1 || box.right > viewportWidth + 1) {
        problems.push(`control „${element.getAttribute('aria-label') ?? element.textContent?.trim()}" off screen ${Math.round(box.left)}..${Math.round(box.right)}`);
      }
    }
    return problems;
  });
}

test('the cover fills the first screen and fits it whole', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'Laptop viewport invariant is exercised by the desktop project.');

  for (const viewport of LAPTOP_VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.goto('./');
    await settleFonts(page);

    const cover = page.locator('article[data-cover="true"]');
    await expect(cover).toBeVisible();
    const size = `${viewport.width}x${viewport.height}`;

    // Everything the cover says and offers is on the first screen, whole, in a
    // closed frame, and the page cannot scroll.
    await expectWholeCover(page, size);

    const metrics = await cover.evaluate((element) => {
      const article = element as HTMLElement;
      const style = getComputedStyle(article);
      const rect = article.getBoundingClientRect();
      return {
        scrollY: window.scrollY,
        top: rect.top,
        bottom: rect.bottom,
        viewportHeight: window.innerHeight,
        clientHeight: article.clientHeight,
        scrollHeight: article.scrollHeight,
        clientWidth: article.clientWidth,
        scrollWidth: article.scrollWidth,
        overflowY: style.overflowY,
      };
    });

    expect(metrics.scrollY, `${size}: the guide must open at its cover`).toBe(0);
    expect(metrics.top, `${size}: cover starts above the screen`).toBeGreaterThanOrEqual(0);
    // The page fills the first screen, margin to margin, and not a pixel more.
    expect(metrics.bottom, `${size}: the cover page is cut off by the first screen`).toBeLessThanOrEqual(metrics.viewportHeight);
    expect(metrics.bottom, `${size}: the cover page does not reach the bottom margin`).toBeGreaterThanOrEqual(metrics.viewportHeight - 24);
    // The cover never scrolls inside itself and nothing in it is clipped away.
    expect(metrics.overflowY, `${size}: the cover must not be a scroll area`).toBe('visible');
    expect(metrics.scrollHeight, `${size}: cover content overflowed vertically`).toBeLessThanOrEqual(metrics.clientHeight + 1);
    expect(metrics.scrollWidth, `${size}: cover content overflowed horizontally`).toBeLessThanOrEqual(metrics.clientWidth + 1);
  }
});

test('a sheet never scrolls inside itself and every sheet renders in deck order', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'Laptop viewport invariant is exercised by the desktop project.');

  for (const viewport of [{ width: 1280, height: 640 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    // The cover alone is laid out behind its gate; a deep link opens the guide
    // at once, and from the top of the document every sheet is there to measure.
    await page.goto(`./?slide=${CONTENT_SHEETS[0].id}`);
    await settleFonts(page);
    await page.evaluate(() => window.scrollTo(0, 0));

    const order = await page.locator('article[data-slide-id]').evaluateAll((elements) =>
      elements.map((element) => (element as HTMLElement).dataset.slideId)
    );
    expect(order, 'the booklet shows every published slide once, in deck order').toEqual(
      PUBLISHED_GUIDE_SLIDES.map((item) => item.id)
    );

    const failures = await page.evaluate((ids) => {
      const problems: string[] = [];
      for (const id of ids) {
        const sheet = document.querySelector<HTMLElement>(`article[data-slide-id="${id}"]`);
        if (!sheet) {
          problems.push(`${id}: sheet did not render`);
          continue;
        }
        const style = getComputedStyle(sheet);
        // REQ-PRESENTATION-002: as tall as what it teaches — never a scroll area
        // of its own, never clipped shut.
        if (style.overflowY !== 'visible' || style.overflowX !== 'visible') problems.push(`${id}: overflow ${style.overflowX}/${style.overflowY}`);
        if (sheet.scrollHeight > sheet.clientHeight + 1) problems.push(`${id}: content taller than its sheet`);
        if (sheet.getBoundingClientRect().height < 120) problems.push(`${id}: sheet is nearly empty`);
      }
      return problems;
    }, CONTENT_SHEETS.map((item) => item.id));

    expect(failures, `${viewport.width}x${viewport.height}: sheets that violate REQ-PRESENTATION-002`).toEqual([]);
  }
});

test('the document is the one scroll surface, without gaps or jumps', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'Layout-stability invariant is exercised by the desktop project.');
  test.setTimeout(120_000);

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./?slide=open-space-start');
  await settleFonts(page);

  const layout = await page.evaluate(() => {
    const sheets = [...document.querySelectorAll<HTMLElement>('article[data-slide-id]')];
    const gaps: string[] = [];
    for (let index = 1; index < sheets.length; index += 1) {
      const gap = sheets[index].getBoundingClientRect().top - sheets[index - 1].getBoundingClientRect().bottom;
      if (Math.abs(gap) > 1) gaps.push(`${sheets[index - 1].dataset.slideId} → ${sheets[index].dataset.slideId}: ${Math.round(gap)}px`);
    }

    // Any element that scrolls on its own inside the page. The chapter rail is
    // the one exception by design: a fixed navigation column whose list may be
    // longer than a short screen scrolls by itself and never moves the content.
    const nested: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>('body *')) {
      if (element.closest('nav.gb-rail')) continue;
      const style = getComputedStyle(element);
      const scrollsY = /(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 1;
      const scrollsX = /(auto|scroll)/.test(style.overflowX) && element.scrollWidth > element.clientWidth + 1;
      if (scrollsY || scrollsX) nested.push(`${element.tagName.toLowerCase()}.${element.className}`);
    }

    return {
      gaps,
      nested,
      scrollHeight: (document.scrollingElement ?? document.documentElement).scrollHeight,
      viewportHeight: window.innerHeight,
    };
  });

  expect(layout.gaps, 'blank space between consecutive sheets').toEqual([]);
  expect(layout.nested, 'scroll areas nested inside the page').toEqual([]);
  expect(layout.scrollHeight, 'the booklet is read by scrolling the document').toBeGreaterThan(layout.viewportHeight * 10);

  // Captures arrive lazily. Each <img> carries its real size, so the page must
  // not grow or shrink when they load — a reader never loses their place.
  const before = await page.evaluate(() => ({
    height: (document.scrollingElement ?? document.documentElement).scrollHeight,
    top: document.querySelector('article[data-slide-id="open-space-start"]')!.getBoundingClientRect().top,
  }));
  await page.evaluate(async () => {
    const images = [...document.querySelectorAll<HTMLImageElement>('article img')];
    for (const image of images) image.loading = 'eager';
    await Promise.all(
      images.map((image) =>
        image.complete && image.naturalWidth > 0
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              image.addEventListener('load', () => resolve(), { once: true });
              image.addEventListener('error', () => resolve(), { once: true });
            })
      )
    );
  });
  const after = await page.evaluate(() => ({
    height: (document.scrollingElement ?? document.documentElement).scrollHeight,
    top: document.querySelector('article[data-slide-id="open-space-start"]')!.getBoundingClientRect().top,
    distorted: [...document.querySelectorAll<HTMLImageElement>('article img')]
      .filter((image) => {
        if (!image.naturalWidth || image.closest('.gb-shot-zoom-inner')) return false;
        const box = image.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return false;
        return Math.abs(box.width / box.height - image.naturalWidth / image.naturalHeight) > 0.02;
      })
      .map((image) => image.currentSrc.split('/').pop()),
  }));

  expect(Math.abs(after.height - before.height), 'the document height changed when the captures loaded').toBeLessThanOrEqual(1);
  expect(Math.abs(after.top - before.top), 'the sheet being read moved when the captures loaded').toBeLessThanOrEqual(1);
  expect(after.distorted, 'captures drawn out of their real proportions').toEqual([]);
});

test('nothing scrolls sideways at any listed width', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const widths = testInfo.project.name === 'mobile' ? PHONE_WIDTHS : WIDE_WIDTHS;
  const failures: string[] = [];

  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 768 ? 740 : 900 });
    // A content position: the full top bar and the pager are on screen too.
    await page.goto('./?slide=edit-mode');
    await settleFonts(page);
    for (const problem of await sideways(page)) failures.push(`${width}px ${problem}`);
  }

  expect(failures, 'REQ-PRESENTATION-006: content pushed off the side of the screen').toEqual([]);
});

test('the cover carries no navigation controls', async ({ page }) => {
  // REQ-PRESENTATION-005: the cover IS the home page, so a house pointing at it,
  // a „back" with nothing behind it, a contents button beside „התחל" and a slide
  // counter are all noise. Search and the fullscreen control stay.
  await page.goto('./');
  await expect(page.locator('article[data-cover="true"]')).toBeInViewport();

  // The chrome around the cover, and the cover itself.
  const coverScreen = page.locator('header.gb-topbar, nav.gb-pager, nav.gb-rail, nav.gb-dock, article[data-cover="true"]');
  for (const label of ['עמוד הבית', 'תוכן העניינים', 'חזרה שלב אחד אחורה', 'לשקף הקודם', 'לשקף הבא']) {
    await expect(coverScreen.getByRole('button', { name: label, exact: true }), `the cover must not offer „${label}”`).toHaveCount(0);
  }
  // The chapter rail keeps its place but shows nothing while the cover is read.
  await expect(page.locator('nav.gb-rail .gb-rail-list')).toBeHidden();

  // „התחל" opens the table of contents, which is why a contents button beside it
  // would be a second door to the same room.
  await expect(page.getByRole('button', { name: 'חיפוש במצגת', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'התחל', exact: true })).toBeVisible();
  // The way in and out of fullscreen stays on the cover too (REQ-PRESENTATION-004).
  await expect(page.getByRole('button', { name: /מסך מלא/ })).toBeVisible();

  // Moving on from the cover brings the full navigation in.
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('button', { name: 'תוכן העניינים', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'לשקף הבא', exact: true })).toBeVisible();

  // Every other slide keeps the full navigation.
  await page.goto('./?slide=edit-mode');
  await expect(page.getByRole('button', { name: 'עמוד הבית', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'תוכן העניינים', exact: true })).toBeVisible();
});

test('every control a thumb reaches is at least 44px on a phone', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'Touch-target invariant is exercised by the mobile project.');

  // REQ-PRESENTATION-006. Checked at a content position, which carries the full
  // top bar and the pager, across every sheet of the booklet. Inline links
  // inside a sentence stay text by design and are excluded.
  for (const viewport of [{ width: 375, height: 667 }, { width: 320, height: 640 }]) {
    await page.setViewportSize(viewport);
    await page.goto('./?slide=edit-mode');
    await settleFonts(page);

    const tooSmall = await page.evaluate(() => {
      const controls = [
        ...document.querySelectorAll<HTMLElement>(
          'header.gb-topbar button, nav.gb-pager button, article button, article a[href]:not([data-inline-link]), article [role="switch"]'
        ),
      ];
      return controls
        .map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            label: element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 32) ?? '?',
            sheet: element.closest('article')?.getAttribute('data-slide-id') ?? 'chrome',
            w: Math.round(rect.width),
            h: Math.round(rect.height),
          };
        })
        .filter((box) => box.w > 0 && (box.w < 44 || box.h < 44));
    });

    expect(tooSmall, `${viewport.width}x${viewport.height}: controls below the 44px touch target`).toEqual([]);
  }
});

test('on a phone the cover is one whole screen, edge to edge, that does not scroll', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'Phone invariant is exercised by the mobile project.');

  for (const viewport of [
    { width: 320, height: 640 },
    { width: 360, height: 740 },
    { width: 393, height: 851 },
    { width: 412, height: 915 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('./');
    await settleFonts(page);

    const size = `${viewport.width}x${viewport.height}`;
    await expectWholeCover(page, size);
    const width = await page.locator('article[data-cover="true"]').evaluate((element) => element.getBoundingClientRect().width);
    expect(width, `${size}: the cover is not edge to edge`).toBeGreaterThanOrEqual(viewport.width - 1);
  }
});

test('the guide opens at its cover alone; moving into the guide lifts the gate', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'The gate is exercised by the desktop project.');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  await settleFonts(page);
  await expectWholeCover(page, '1440x900');

  // Nothing the reader does with the wheel or the keyboard scrolls it.
  await page.mouse.move(700, 450);
  await page.mouse.wheel(0, 1200);
  await page.keyboard.press('PageDown');
  await page.keyboard.press('End');
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => window.scrollY), 'the wheel and the keys must not scroll the cover').toBe(0);

  // Search leads in, as „התחל” does: a chosen slide lifts the gate and the
  // document is the long booklet again — scrollable, every sheet laid out.
  await page.getByRole('button', { name: 'התחל', exact: true }).click();
  await page.getByRole('button', { name: 'מצב עריכה', exact: true }).click();
  await page.getByRole('button', { name: 'מה ניתן לעשות במצב עריכה?' }).click();
  await expect(page.locator('main.gb-doc')).not.toHaveAttribute('data-gate', 'closed');
  await expect(page.locator('article[data-slide-id="edit-mode-dependent"]').getByRole('heading', { name: 'מה ניתן לעשות במצב עריכה?' })).toBeInViewport();
  const scrollable = await page.evaluate(() => (document.scrollingElement ?? document.documentElement).scrollHeight > window.innerHeight * 3);
  expect(scrollable, 'once the guide is entered the document scrolls').toBe(true);

  // Back at the cover the page is the same width as every other sheet.
  const widths = await page.evaluate(() => {
    const sheets = [...document.querySelectorAll<HTMLElement>('article[data-slide-id]')];
    return { cover: sheets[0].getBoundingClientRect().width, next: sheets[1].getBoundingClientRect().width };
  });
  expect(Math.abs(widths.cover - widths.next), 'the cover is as wide as every other sheet').toBeLessThanOrEqual(1);
});

test('a deep link opens the guide at once, with no gate', async ({ page }) => {
  await page.goto('./?slide=open-space-start');
  await expect(page.locator('main.gb-doc')).not.toHaveAttribute('data-gate', 'closed');
  await expect(page.getByRole('heading', { name: 'איך פותחים מרחב למידה במודל?' })).toBeInViewport();
});

test('short mobile screens never clip the cover start control', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'Mobile reachability invariant is exercised by the mobile project.');

  for (const viewport of [
    { width: 393, height: 851 },
    { width: 851, height: 393 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('./');
    await settleFonts(page);

    const cover = page.locator('article[data-cover="true"]');
    const start = cover.getByRole('button', { name: 'התחל', exact: true });
    // On a phone held sideways the cover may be taller than the screen; the
    // document then simply continues, and „התחל" is reached by scrolling.
    await start.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await expect(start, `${viewport.width}x${viewport.height}: start control must remain reachable`).toBeInViewport({ ratio: 1 });

    const inside = await cover.evaluate((element) => {
      const article = element.getBoundingClientRect();
      const button = element.querySelector('button.gb-start')?.getBoundingClientRect();
      return Boolean(button && button.top >= article.top - 1 && button.bottom <= article.bottom + 1);
    });
    expect(inside, `${viewport.width}x${viewport.height}: start control spilled out of the cover`).toBe(true);
  }
});

// Owner decision 08.12.2026: from tablets up a content sheet is an A4 page, as
// in the booklet, and on a wide screen the page's actions stand at its side,
// opposite the colored chapter rail. The top bar then keeps only the chapter
// being read, and the bottom pager steps aside.
test('on a wide screen every content sheet is an A4 page with the actions at its side', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'The side actions are a wide-screen layout.');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./?slide=edit-mode');
  await settleFonts(page);

  const layout = await page.evaluate(() => {
    const sheets = [...document.querySelectorAll<HTMLElement>('article[data-slide-id]:not([data-cover])')];
    const notA4 = sheets
      .map((sheet) => ({ id: sheet.dataset.slideId, box: sheet.getBoundingClientRect() }))
      .filter(({ box }) => Math.abs(box.width - 794) > 1 || box.height < (box.width * 297) / 210 - 1)
      .map(({ id, box }) => `${id}: ${Math.round(box.width)}x${Math.round(box.height)}`);
    const sheet = sheets[0].getBoundingClientRect();
    const dock = document.querySelector('nav.gb-dock')!.getBoundingClientRect();
    const rail = document.querySelector('nav.gb-rail')!.getBoundingClientRect();
    return { notA4, sheetLeft: sheet.left, sheetRight: sheet.right, dockRight: dock.right, railLeft: rail.left };
  });
  expect(layout.notA4, 'content sheets that are not A4 pages').toEqual([]);
  expect(layout.dockRight, 'the side actions cover the page').toBeLessThanOrEqual(layout.sheetLeft + 1);
  expect(layout.sheetRight, 'the page runs under the chapter rail').toBeLessThanOrEqual(layout.railLeft + 1);

  const dock = page.locator('nav.gb-dock');
  for (const name of ['עמוד הבית', 'תוכן העניינים', 'חיפוש במצגת', 'לשקף הקודם', 'לשקף הבא']) {
    await expect(dock.getByRole('button', { name, exact: true }), `the side actions lack „${name}”`).toBeVisible();
  }
  const booklet = dock.getByRole('link', { name: 'מה צריך לעשות במודל?' });
  await expect(booklet).toHaveAttribute('href', 'https://yaniv-raz-math-presentation.vercel.app/questions/');
  await expect(booklet).toHaveAttribute('target', '_blank');
  await expect(page.locator('header.gb-topbar button:visible')).toHaveCount(0);
  await expect(page.locator('nav.gb-pager')).toBeHidden();

  const index = PUBLISHED_GUIDE_SLIDES.findIndex((item) => item.id === 'edit-mode');
  await dock.getByRole('button', { name: 'לשקף הבא', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`slide=${PUBLISHED_GUIDE_SLIDES[index + 1].id}(&|$)`));
});

test('district iframe keeps the cover centered and sends the selected sheet to its parent', async ({ page, baseURL }) => {
  // Use the real production bundle at the widths allocated by the district reader.
  const parent = new URL('district-reader-test', baseURL).href;
  await page.route(parent, route => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}</style>
      <iframe title="Moodle" style="border:0;width:min(100%,960px);height:100dvh;display:block;margin:auto"></iframe>
      <script>
        const frame = document.querySelector('iframe');
        addEventListener('message', event => {
          if (event.origin === location.origin && event.source === frame.contentWindow &&
              event.data?.type === 'moodle-guide:location') frame.dataset.location = event.data.href;
        });
        frame.src = './?embed=1';
      </script>`,
  }));
  await page.goto(parent);
  const frame = page.frameLocator('iframe');
  const cover = frame.locator('.gb-cover');
  await expect(cover.getByRole('button', { name: 'התחל', exact: true })).toBeVisible();
  const offset = await cover.evaluate(element => {
    const rect = element.getBoundingClientRect();
    return Math.abs(rect.left + rect.width / 2 - window.innerWidth / 2);
  });
  expect(offset).toBeLessThanOrEqual(1);
  await expect(frame.locator('.gb-topbar')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(frame.locator('.gb-topbar-progress')).toBeHidden();
  await expect(frame.locator('.gb-rail')).toBeHidden();
  await expect(frame.locator('.gb-dock')).toBeHidden();
  await expect(frame.getByRole('button', { name: 'מעבר למסך מלא' })).toHaveCount(0);
  await frame.getByRole('button', { name: 'חיפוש במצגת', exact: true }).click();
  await frame.getByRole('textbox', { name: 'חיפוש שאלה, פעולה או כפתור' }).fill('איך נכנסים למצב עריכה');
  await frame.locator('.gb-result-title').filter({ hasText: 'איך נכנסים למצב עריכה?' }).first().click();
  await expect(frame.locator('article[data-slide-id="edit-mode"]')).toBeInViewport();
  await expect(page.locator('iframe')).toHaveAttribute('data-location', new URL('?slide=edit-mode', baseURL).href);

  // History traversal changes the frame URL without a fresh search or scroll.
  await frame.locator('body').evaluate(() => window.history.back());
  await expect(page.locator('iframe')).toHaveAttribute('data-location', new URL('./', baseURL).href);
  await expect(cover).toBeInViewport();
  await frame.locator('body').evaluate(() => window.history.forward());
  await expect(page.locator('iframe')).toHaveAttribute('data-location', new URL('?slide=edit-mode', baseURL).href);
  await expect(frame.locator('article[data-slide-id="edit-mode"]')).toBeInViewport();
});
