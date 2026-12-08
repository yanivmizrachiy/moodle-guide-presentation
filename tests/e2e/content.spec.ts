import { expect, test } from '@playwright/test';
import {
  EDIT_MODE_DEPENDENT_ACTIONS,
  EDIT_MODE_TOGGLE_COPY,
  GUIDE_ATTRIBUTION,
  GUIDE_SECTIONS,
  GUIDE_TOPICS,
  PUBLISHED_GUIDE_SLIDES,
  collectSlideScreenshots,
  type GuideFlowStep,
  type GuideSlide,
} from '../../src/data/guideDeck';
import { getVisibleGuideHotspots } from '../../src/data/hotspotPolicy';

// Owner decision 02.12.2026: moving the guide into the booklet layout may not
// lose a single word, capture, red mark or link. This spec reads the canonical
// deck (src/data/guideDeck.ts) and proves that every published slide is on its
// own sheet, whole, and that the chapters and the contents list all of them.

const norm = (text: string) => text.replace(/\s+/g, ' ').trim();

function flowTexts(flow: readonly GuideFlowStep[] | undefined) {
  return (flow ?? []).flatMap((step) => [step.text, ...(step.link ? [step.link.label] : [])]);
}

function flowLinks(flow: readonly GuideFlowStep[] | undefined) {
  return (flow ?? []).flatMap((step) => (step.link ? [step.link.href] : []));
}

/** Every owner-authored text a slide shows, as the deck holds it. */
function expectedTexts(slide: GuideSlide): string[] {
  const flowCarriesLink = (slide.flow ?? []).some((step) => step.link);
  return [
    slide.eyebrow,
    slide.title,
    slide.summary,
    ...(slide.steps ?? []),
    ...flowTexts(slide.flow),
    ...(slide.points ?? []),
    ...(slide.indexCards ?? []).map((card) => card.label),
    slide.tip,
    slide.warning,
    // A flow that carries its link inline shows it there instead of a second button.
    ...(slide.link && !flowCarriesLink ? [slide.link.label] : []),
    ...(slide.branch?.paths ?? []).flatMap((path) => [path.label, ...(path.steps ?? []), ...flowTexts(path.flow)]),
    ...(slide.choice?.options ?? []).flatMap((option) => [option.label, option.meaning]),
  ].filter((text): text is string => typeof text === 'string' && text.length > 0);
}

function expectedLinks(slide: GuideSlide): string[] {
  const flowCarriesLink = (slide.flow ?? []).some((step) => step.link);
  return [
    ...(slide.link && !flowCarriesLink ? [slide.link.href] : []),
    ...flowLinks(slide.flow),
    ...(slide.branch?.paths ?? []).flatMap((path) => flowLinks(path.flow)),
  ];
}

const webpName = (src: string) => src.replace(/\.[^.]+$/, '.webp').split('/').pop() ?? '';

test('every published slide is on its own sheet, word for word, with its captures, marks and links', async ({ page }) => {
  await page.goto('./');
  const missing: string[] = [];

  for (const slide of PUBLISHED_GUIDE_SLIDES) {
    const sheet = page.locator(`article[data-slide-id="${slide.id}"]`);
    await expect(sheet, `${slide.id}: sheet missing`).toHaveCount(1);

    const found = await sheet.evaluate((element) => ({
      text: (element as HTMLElement).innerText,
      images: [...element.querySelectorAll('img')]
        .filter((image) => !image.closest('.gb-cover-logo'))
        .map((image) => ({ name: (image.getAttribute('src') ?? '').split('/').pop() ?? '', alt: image.getAttribute('alt') ?? '' })),
      marks: [...element.querySelectorAll('svg title')].map((title) => title.textContent ?? ''),
      ellipses: element.querySelectorAll('ellipse.guide-mark-draw').length,
      arrowHeads: element.querySelectorAll('polygon.guide-mark-head').length,
      links: [...element.querySelectorAll('a[href]')].map((anchor) => anchor.getAttribute('href') ?? ''),
    }));

    const text = norm(found.text);
    for (const expected of expectedTexts(slide)) {
      if (!text.includes(norm(expected))) missing.push(`${slide.id}: text „${expected.slice(0, 60)}”`);
    }

    // Every capture use, in order, with its caption as the image's text.
    const uses = collectSlideScreenshots(slide);
    const shown = found.images.map((image) => `${image.name}|${image.alt}`);
    const wanted = uses.map((use) => `${webpName(use.src)}|${use.caption}`);
    if (JSON.stringify(shown) !== JSON.stringify(wanted)) {
      missing.push(`${slide.id}: captures ${JSON.stringify(shown)} ≠ deck ${JSON.stringify(wanted)}`);
    }

    // Every red mark the deck requests — one circle and one arrow per mark.
    const marks = uses.flatMap((use) => getVisibleGuideHotspots(use.src, use.hotspotIds).map((hotspot) => hotspot.label));
    if (JSON.stringify(found.marks) !== JSON.stringify(marks)) {
      missing.push(`${slide.id}: marks ${JSON.stringify(found.marks)} ≠ deck ${JSON.stringify(marks)}`);
    }
    if (found.ellipses !== marks.length || found.arrowHeads !== marks.length * 2) {
      missing.push(`${slide.id}: ${found.ellipses} circles / ${found.arrowHeads} arrow heads for ${marks.length} marks`);
    }

    for (const href of expectedLinks(slide)) {
      if (!found.links.includes(href)) missing.push(`${slide.id}: link ${href}`);
    }
  }

  expect(missing, 'deck content missing from the booklet').toEqual([]);
});

test('the cover, the chapters and the special sheets keep their canonical content', async ({ page }) => {
  await page.goto('./');

  const cover = page.locator('article[data-cover="true"]');
  await expect(cover).toContainText(GUIDE_ATTRIBUTION.district);
  await expect(cover).toContainText(GUIDE_ATTRIBUTION.site);
  await expect(cover.getByRole('link', { name: GUIDE_ATTRIBUTION.follow.label })).toHaveAttribute(
    'href',
    GUIDE_ATTRIBUTION.follow.href
  );

  // Behind the cover's gate only the cover is on the page; a deep link opens the
  // guide at once, and from here every sheet is laid out.
  await page.goto('./?slide=edit-mode');

  // Each chapter opens with its own title, in the deck's order.
  const chapters = GUIDE_SECTIONS.filter((section) =>
    PUBLISHED_GUIDE_SLIDES.some((slide) => slide.section === section.id && !slide.cover)
  ).map((section) => section.title);
  await expect(page.locator('h2.gb-chapter-title')).toHaveText(chapters);

  // The edit-mode group lists every dependent operation as a real button.
  const group = page.locator('article[data-slide-id="edit-mode-dependent"]');
  for (const action of EDIT_MODE_DEPENDENT_ACTIONS) {
    await expect(group.getByRole('button', { name: action.label, exact: true })).toHaveCount(1);
  }

  // The teaching toggle starts with its owner-locked OFF caption.
  const toggleSheets = PUBLISHED_GUIDE_SLIDES.filter((slide) => slide.editModeTeachingToggle);
  expect(toggleSheets.length).toBeGreaterThan(0);
  for (const slide of toggleSheets) {
    await expect(page.locator(`article[data-slide-id="${slide.id}"]`).getByText(EDIT_MODE_TOGGLE_COPY.off, { exact: true })).toBeVisible();
  }
});

test('the table of contents lists every published slide under its chapter', async ({ page }) => {
  await page.goto('./?slide=open-space-start');
  await page.getByRole('button', { name: 'תוכן העניינים', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'תוכן העניינים' });
  await expect(dialog).toBeVisible();

  const listed: string[] = [];
  const chapterButtons = dialog.locator('.gb-toc-chapter-btn');
  const count = await chapterButtons.count();
  for (let index = 0; index < count; index += 1) {
    const button = chapterButtons.nth(index);
    if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    const chapter = dialog.locator('.gb-toc-chapter').nth(index);
    listed.push(...(await chapter.locator('.gb-toc-item .gb-toc-item-main > span:last-child').allTextContents()));
  }

  // The contents group each chapter's questions under its smaller headings, in
  // the headings' order; inside a heading the questions keep the deck's order.
  const contentSlides = PUBLISHED_GUIDE_SLIDES.filter((slide) => !slide.cover);
  const expected = GUIDE_SECTIONS.flatMap((section) =>
    GUIDE_TOPICS.filter((topic) => topic.section === section.id).flatMap((topic) =>
      contentSlides.filter((slide) => slide.section === section.id && slide.topic === topic.id).map((slide) => slide.title)
    )
  );
  expect(listed).toEqual(expected);
  // …and no published question is left out of the contents.
  expect([...listed].sort()).toEqual(contentSlides.map((slide) => slide.title).sort());
});

test('every capture in the booklet loads', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'Loading every capture once is enough.');
  test.setTimeout(120_000);

  await page.goto('./');
  const failed = await page.evaluate(async () => {
    const images = [...document.querySelectorAll<HTMLImageElement>('article img')];
    for (const image of images) image.loading = 'eager';
    await Promise.all(
      images.map((image) =>
        image.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              image.addEventListener('load', () => resolve(), { once: true });
              image.addEventListener('error', () => resolve(), { once: true });
            })
      )
    );
    return images.filter((image) => image.naturalWidth === 0).map((image) => image.getAttribute('src'));
  });

  expect(failed, 'captures that did not load').toEqual([]);
  await expect(page.getByText('הצילום לא נטען')).toHaveCount(0);
});

// REQ-SITES-005 (owner decision 08.12.2026): the tasks slide carries a
// prominent card to the booklet „מה צריך לעשות במודל?”, and the contents a
// button of the same name. Both open the booklet at its own permanent link in
// a new tab — a link only: no copy of the booklet and no frame of it.
test('the tasks slide and the contents open the booklet at its own link', async ({ page }) => {
  const bookletUrl = 'https://yaniv-raz-math-presentation.vercel.app/questions/';
  await page.goto('./?slide=send-task');
  const sheet = page.locator('article[data-slide-id="send-task"]');
  const card = sheet.getByRole('link', { name: 'מה צריך לעשות במודל?' });
  await card.scrollIntoViewIfNeeded();
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute('href', bookletUrl);
  await expect(card).toHaveAttribute('target', '_blank');
  await expect(card).toHaveAttribute('rel', /noopener/);
  const box = await card.boundingBox();
  expect(box?.height ?? 0, 'the card is a prominent card, not a small pill').toBeGreaterThanOrEqual(56);
  await expect(page.locator('iframe')).toHaveCount(0);

  await page.getByRole('button', { name: 'תוכן העניינים', exact: true }).click();
  const entry = page.getByRole('dialog').getByRole('link', { name: 'מה צריך לעשות במודל?' });
  await expect(entry).toBeVisible();
  await expect(entry).toHaveAttribute('href', bookletUrl);
  await expect(entry).toHaveAttribute('target', '_blank');
});
