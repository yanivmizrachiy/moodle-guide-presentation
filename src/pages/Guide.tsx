import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LazyMotion, domAnimation, m, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronsDown,
  Facebook,
  Home,
  List,
  Maximize2,
  Minimize2,
  Search,
  X,
} from 'lucide-react';
import { LightboxImage, type LightboxState } from '@/components/guide/screenshots';
import { ChapterBand, CoverSheet, SheetHead, SlideBody, type ChapterStart } from '@/components/guide/SlideSheet';
import {
  exitFullscreenNow,
  fullscreenElement,
  FULLSCREEN_CHANGE_EVENTS,
  isFullscreenSupported,
  requestFullscreenNow,
} from '@/lib/fullscreen';
import { isDistrictEmbedMode, notifyDistrictParentOfGuideLocation } from '@/lib/embed';
import {
  BOOKLET_LINK,
  FIRST_GUIDE_SLIDE_ID,
  GUIDE_ATTRIBUTION,
  GUIDE_SECTIONS,
  GUIDE_TOPICS,
  PUBLISHED_GUIDE_SLIDES,
  slideSearchText,
} from '@/data/guideDeck';

type Panel = 'menu' | 'search' | null;
type MoveKind = 'jump' | 'restore' | 'initial';

/*
 * The guide is one continuous booklet: every published slide is a sheet in a
 * single document that the reader scrolls (owner decision, 02.12.2026). The sheet
 * nearest the reading line is "current" — it drives the address (?slide=), the
 * chapter indicator, the side rail and the counter — so a link copied at any
 * moment opens exactly where the reader is, and every link sent before the
 * change still lands on its slide.
 */
const SLIDES = PUBLISHED_GUIDE_SLIDES;
const SEQUENCE = SLIDES.map((slide) => slide.id);
const SLIDE_NUMBER = new Map(SEQUENCE.map((id, index) => [id, index + 1]));

/** Chapters in deck order, each with its slides and its first slide. */
const CHAPTERS = GUIDE_SECTIONS.map((section) => ({
  section,
  // The cover is the guide's home page, not a chapter entry (REQ-CONTENT-012).
  slides: SLIDES.filter((slide) => slide.section === section.id && !slide.cover),
})).filter((chapter) => chapter.slides.length > 0);

/** The opening band each chapter's first sheet carries: number, title, smaller headings. */
const CHAPTER_STARTS = new Map<string, ChapterStart>(
  CHAPTERS.map((chapter, index) => [
    chapter.slides[0].id,
    {
      number: index + 1,
      title: chapter.section.title,
      topics: GUIDE_TOPICS.filter((topic) => topic.section === chapter.section.id).flatMap((topic) => {
        const first = chapter.slides.find((slide) => slide.topic === topic.id);
        return first ? [{ id: topic.id, title: topic.title, firstSlideId: first.id }] : [];
      }),
    },
  ])
);

/** Where the reader counts as "on" a sheet: the sheet crossing 35% of the screen height. */
const READING_LINE = 0.35;

/**
 * How long a jump keeps the page fading out before it moves: the fade-out of
 * `.gb-doc[data-jumping]` in guide-booklet.css (0.22 s) plus a frame.
 */
const JUMP_FADE_OUT_MS = 240;

function slideParam(): string | null {
  return new URLSearchParams(window.location.search).get('slide');
}

function indexFromUrl(): number {
  if (typeof window === 'undefined') return 0;
  const index = SEQUENCE.indexOf(slideParam() ?? '');
  return index >= 0 ? index : 0;
}

/** Puts ?slide= in the address. A jump adds a history entry; reading along only rewrites it. */
function writeUrl(slideId: string, mode: 'push' | 'replace') {
  const url = new URL(window.location.href);
  url.searchParams.set('slide', slideId);
  if (url.href === window.location.href) return;
  if (mode === 'push') window.history.pushState({}, '', url);
  else window.history.replaceState(window.history.state, '', url);
  notifyDistrictParentOfGuideLocation();
}

/** A short excerpt around the first match, so a result shows WHY it matched. */
function matchSnippet(text: string, query: string): { before: string; match: string; after: string } | null {
  const index = text.toLocaleLowerCase('he').indexOf(query);
  if (index < 0) return null;
  const start = Math.max(0, index - 42);
  const end = Math.min(text.length, index + query.length + 58);
  return {
    before: `${start > 0 ? '…' : ''}${text.slice(start, index)}`,
    match: text.slice(index, index + query.length),
    after: `${text.slice(index + query.length, end)}${end < text.length ? '…' : ''}`,
  };
}

export default function Guide() {
  const reducedMotion = Boolean(useReducedMotion());
  const embeddedMode = isDistrictEmbedMode();
  const [currentIndex, setCurrentIndex] = useState(indexFromUrl);
  const [panel, setPanel] = useState<Panel>(null);
  const [query, setQuery] = useState('');
  const [lightbox, setLightbox] = useState<LightboxState>(null);
  const [announcement, setAnnouncement] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  // Read once on mount: it never changes for a given browser, and reading it
  // during render would read the DOM from inside a render pass.
  const [fullscreenSupported, setFullscreenSupported] = useState(false);
  useEffect(() => setFullscreenSupported(!embeddedMode && isFullscreenSupported()), [embeddedMode]);
  // Which chapter is expanded in the table of contents. The menu lists only the
  // chapter headings; a chapter reveals its topics and questions when opened.
  const [openSection, setOpenSection] = useState<string | null>(null);

  const docRef = useRef<HTMLElement | null>(null);
  const backgroundRef = useRef<HTMLDivElement | null>(null);
  const topbarRef = useRef<HTMLElement | null>(null);
  const railRef = useRef<HTMLElement | null>(null);
  const tocBodyRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const sheetsRef = useRef<HTMLElement[]>([]);
  const currentRef = useRef(currentIndex);
  // The guide opens at its cover alone (REQ-PRESENTATION-001): until the reader
  // moves into the guide — a slide chosen from the contents or from search, a key,
  // a swipe — the document is the cover and nothing else: it cannot scroll and no
  // part of the next sheet is on the screen. A deep link opens the guide at once.
  const [gated, setGated] = useState(() => indexFromUrl() === 0);
  const gatedRef = useRef(gated);
  const openGate = useCallback((index: number) => {
    // Going to the cover itself leaves the gate as it is.
    if (index === 0 || !gatedRef.current) return;
    gatedRef.current = false;
    // On the element, now: the jump that follows measures the sheets in the same breath.
    docRef.current?.removeAttribute('data-gate');
    setGated(false);
  }, []);
  // While a jump is moving the page, reading-along must not rewrite the address.
  const movingRef = useRef(false);
  // After a jump the sheet jumped to stays current until the reader moves the page
  // (near the end of the guide a sheet cannot scroll all the way to the top).
  const heldRef = useRef<{ index: number; scrollY: number } | null>(null);
  // Every move supersedes one still under way. Its pending fade and focus
  // check this count first, so an abandoned jump can never land after a newer
  // move (browser Back, or a key pressed while a jump fades).
  const moveSeqRef = useRef(0);
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  // Where focus returns when a dialog closes without moving the reader elsewhere.
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const dialogOpenRef = useRef(false);

  const slide = SLIDES[currentIndex] ?? SLIDES[0];
  // The cover is an entry gate: its single CTA opens the table of contents, so the
  // navigation chrome (pager, home, contents, back) stays hidden while it is the
  // page being read (REQ-PRESENTATION-005).
  const isCover = Boolean(slide.cover);
  const canGoPrevious = currentIndex > 0;
  const canGoNext = currentIndex < SEQUENCE.length - 1;
  const currentSection = GUIDE_SECTIONS.find((section) => section.id === slide.section);
  const dialogOpen = panel !== null || lightbox !== null;
  dialogOpenRef.current = dialogOpen;

  const normalizedQuery = query.trim().toLocaleLowerCase('he');
  const searchResults = useMemo(() => {
    if (!normalizedQuery) return SLIDES.slice(0, 18).map((item) => ({ item, snippet: null }));
    return SLIDES.flatMap((item) => {
      const text = slideSearchText(item);
      if (!text.toLocaleLowerCase('he').includes(normalizedQuery)) return [];
      // The haystack opens with the title, which the result already shows; the
      // excerpt comes from the rest, so it adds where else the words appear.
      const rest = text.startsWith(item.title) ? text.slice(item.title.length).trim() : text;
      return [{ item, snippet: matchSnippet(rest, normalizedQuery) }];
    });
  }, [normalizedQuery]);

  const topOffset = useCallback(() => (topbarRef.current?.offsetHeight ?? 56) + 12, []);

  const targetScrollTop = useCallback(
    (index: number) => {
      const sheet = sheetsRef.current[index];
      if (!sheet || index === 0) return 0;
      return Math.max(0, sheet.getBoundingClientRect().top + window.scrollY - topOffset());
    },
    [topOffset]
  );

  /** Brings sheet `index` to the top of the page and makes it current. */
  const moveTo = useCallback(
    (index: number, kind: MoveKind) => {
      const sheet = sheetsRef.current[index];
      if (!sheet) return;
      const move = ++moveSeqRef.current;
      const isLatest = () => move === moveSeqRef.current;
      const doc = docRef.current;
      if (doc) delete doc.dataset.jumping;
      currentRef.current = index;
      setCurrentIndex(index);
      movingRef.current = true;

      const settle = () => {
        if (!isLatest()) return;
        movingRef.current = false;
        heldRef.current = { index, scrollY: window.scrollY };
        // Next frame: a jump made from inside a dialog lands while the page is
        // still inert, and an inert sheet cannot take focus.
        if (kind !== 'initial') {
          requestAnimationFrame(() => {
            if (isLatest()) sheet.focus({ preventScroll: true });
          });
        }
      };

      if (kind !== 'jump' || reducedMotionRef.current) {
        openGate(index);
        window.scrollTo({ top: targetScrollTop(index), behavior: 'instant' });
        settle();
        return;
      }

      // Every move the reader asks for, to the next sheet or a far one, is a
      // calm fade as in the booklet: the page fades out, moves while unseen and
      // opens again softly. It never scrolls through the sheets on the way
      // (owner decision, 08.12.2026; SSOT REQ-PRESENTATION-008 (ה)).
      if (doc) doc.dataset.jumping = 'true';
      window.setTimeout(() => {
        if (!isLatest()) return;
        // Opened while the page is faded out, so the sheets never flash in below the cover.
        openGate(index);
        window.scrollTo({ top: targetScrollTop(index), behavior: 'instant' });
        if (doc) delete doc.dataset.jumping;
        settle();
      }, JUMP_FADE_OUT_MS);
    },
    [openGate, targetScrollTop]
  );

  const announce = useCallback((index: number) => {
    const target = SLIDES[index];
    if (target) setAnnouncement(`${target.title} — שקף ${index + 1} מתוך ${SEQUENCE.length}`);
  }, []);

  const jumpToSlide = useCallback(
    (slideId: string) => {
      const index = SEQUENCE.indexOf(slideId);
      if (index < 0) return;
      setPanel(null);
      setLightbox(null);
      setQuery('');
      returnFocusRef.current = null;
      writeUrl(slideId, 'push');
      moveTo(index, 'jump');
      announce(index);
    },
    [announce, moveTo]
  );

  const goBy = useCallback(
    (delta: number) => {
      const nextId = SEQUENCE[currentRef.current + delta];
      if (nextId) jumpToSlide(nextId);
    },
    [jumpToSlide]
  );

  async function toggleFullscreen() {
    if (!isFullscreenSupported()) return;
    if (fullscreenElement()) await exitFullscreenNow();
    else await requestFullscreenNow();
  }

  const rememberFocus = useCallback(() => {
    if (!dialogOpenRef.current && document.activeElement instanceof HTMLElement) {
      returnFocusRef.current = document.activeElement;
    }
  }, []);

  const openPanel = useCallback(
    (next: Exclude<Panel, null>) => {
      rememberFocus();
      setPanel(next);
    },
    [rememberFocus]
  );

  const openMenu = useCallback(() => openPanel('menu'), [openPanel]);

  const openLightbox = useCallback(
    (state: LightboxState) => {
      rememberFocus();
      setLightbox(state);
    },
    [rememberFocus]
  );

  // Mount: collect the sheets, honour a deep link, and keep the reader's place
  // once the web fonts arrive (a late font can re-wrap lines above the target).
  useLayoutEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
    sheetsRef.current = Array.from(docRef.current?.querySelectorAll<HTMLElement>('[data-slide-id]') ?? []);
    const index = currentRef.current;
    if (index > 0) moveTo(index, 'initial');
    notifyDistrictParentOfGuideLocation();

    let readerMoved = false;
    const markMoved = () => {
      readerMoved = true;
    };
    const movers = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
    for (const type of movers) window.addEventListener(type, markMoved, { passive: true, once: true });
    void document.fonts?.ready.then(() => {
      if (readerMoved || index === 0 || currentRef.current !== index) return;
      window.scrollTo({ top: targetScrollTop(index), behavior: 'instant' });
      heldRef.current = { index, scrollY: window.scrollY };
    });
    return () => {
      for (const type of movers) window.removeEventListener(type, markMoved);
    };
    // Mount-only by design: later moves go through jumpToSlide / popstate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reading along: the sheet under the reading line becomes current.
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      // Behind the gate there is only the cover: the sheets are not laid out.
      if (movingRef.current || gatedRef.current) return;
      const held = heldRef.current;
      if (held && Math.abs(window.scrollY - held.scrollY) < 2) return;
      heldRef.current = null;
      const sheets = sheetsRef.current;
      if (sheets.length === 0) return;
      let index = 0;
      const atBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2 && window.scrollY > 0;
      if (atBottom) {
        index = sheets.length - 1;
      } else {
        const line = window.innerHeight * READING_LINE;
        let low = 0;
        let high = sheets.length - 1;
        while (low <= high) {
          const middle = (low + high) >> 1;
          if (sheets[middle].getBoundingClientRect().top <= line) {
            index = middle;
            low = middle + 1;
          } else {
            high = middle - 1;
          }
        }
      }
      if (index !== currentRef.current) {
        currentRef.current = index;
        setCurrentIndex(index);
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  // The address and the tab title follow the reader. Reading along rewrites the
  // entry after a short pause, so a fast scroll past a sheet is not a visit.
  useEffect(() => {
    const current = SLIDES[currentIndex];
    document.title = `${current.title} | מדריך Moodle למורים`;
    if (movingRef.current) return;
    const timer = window.setTimeout(() => {
      if (movingRef.current) return;
      const inUrl = slideParam();
      if (inUrl === current.id) return;
      // The bare guide address already means the cover.
      if (inUrl === null && current.id === FIRST_GUIDE_SLIDE_ID) return;
      writeUrl(current.id, 'replace');
    }, 600);
    return () => window.clearTimeout(timer);
  }, [currentIndex]);

  // Back/forward: return to the sheet the address names.
  useEffect(() => {
    const onPopState = () => {
      setPanel(null);
      setLightbox(null);
      const index = indexFromUrl();
      moveTo(index, 'restore');
      notifyDistrictParentOfGuideLocation();
      announce(index);
    };
    const onFullscreenChange = () => setIsFullscreen(Boolean(fullscreenElement()));
    window.addEventListener('popstate', onPopState);
    for (const type of FULLSCREEN_CHANGE_EVENTS) document.addEventListener(type, onFullscreenChange);
    return () => {
      window.removeEventListener('popstate', onPopState);
      for (const type of FULLSCREEN_CHANGE_EVENTS) document.removeEventListener(type, onFullscreenChange);
    };
  }, [announce, moveTo]);

  // Sheets after the first screen fade in as they arrive, and a red mark draws
  // itself when its capture comes into view — not all at once, off-screen, at
  // load. Without IntersectionObserver (or with reduced motion) everything is
  // simply shown, fully drawn.
  useEffect(() => {
    const doc = docRef.current;
    if (!doc || reducedMotion || typeof IntersectionObserver === 'undefined') return;
    const veilObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.remove('gb-veil');
          veilObserver.unobserve(entry.target);
        }
      },
      { rootMargin: '0px 0px -8% 0px' }
    );
    for (const sheet of sheetsRef.current) {
      if (sheet.getBoundingClientRect().top > window.innerHeight) {
        sheet.classList.add('gb-veil');
        veilObserver.observe(sheet);
      }
    }

    const markObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          (entry.target as HTMLElement).dataset.seen = 'true';
          markObserver.unobserve(entry.target);
        }
      },
      { threshold: 0.35 }
    );
    for (const frame of doc.querySelectorAll<HTMLElement>('.gb-shot-frame, .gb-shot-zoom-frame')) {
      markObserver.observe(frame);
    }
    doc.dataset.markReveal = 'on';

    return () => {
      veilObserver.disconnect();
      markObserver.disconnect();
      delete doc.dataset.markReveal;
      for (const sheet of sheetsRef.current) sheet.classList.remove('gb-veil');
    };
  }, [reducedMotion]);

  // The side rail keeps the current question in its own view (never the page's).
  useEffect(() => {
    const rail = railRef.current;
    const item = rail?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!rail || !item || rail.offsetParent === null) return;
    const top = item.offsetTop;
    if (top < rail.scrollTop + 40 || top > rail.scrollTop + rail.clientHeight - 80) {
      rail.scrollTop = Math.max(0, top - rail.clientHeight / 3);
    }
  }, [currentIndex]);

  // A dialog is modal: the page behind it leaves the tab order and the
  // accessibility tree, and stops scrolling under the reader's finger. Applied
  // during commit, so a sheet focused in the next frame is no longer inert.
  useLayoutEffect(() => {
    const background = backgroundRef.current;
    if (!background) return;
    background.toggleAttribute('inert', dialogOpen);
    if (dialogOpen) background.setAttribute('aria-hidden', 'true');
    else background.removeAttribute('aria-hidden');
    document.documentElement.classList.toggle('gb-locked', dialogOpen);
    if (!dialogOpen && returnFocusRef.current?.isConnected) {
      returnFocusRef.current.focus({ preventScroll: true });
      returnFocusRef.current = null;
    }
  }, [dialogOpen]);

  useEffect(() => {
    if (panel === 'search') window.setTimeout(() => searchInputRef.current?.focus(), 30);
  }, [panel]);

  // The TOC lists only the chapter headings; a chapter opens its topics and
  // questions when clicked. Opening the menu starts every chapter collapsed and
  // just brings the reader's current chapter into the list's own view.
  useEffect(() => {
    if (panel !== 'menu') return;
    setOpenSection(null);
    const frame = requestAnimationFrame(() => {
      const body = tocBodyRef.current;
      const row = body?.querySelector<HTMLElement>('[data-toc-current-section="true"]');
      if (body && row) body.scrollTop = Math.max(0, row.offsetTop - body.clientHeight / 2);
    });
    return () => cancelAnimationFrame(frame);
  }, [panel]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const isTyping = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (event.key === 'Escape') {
        if (lightbox) setLightbox(null);
        else if (panel) setPanel(null);
        else if (fullscreenElement()) void exitFullscreenNow();
        return;
      }
      if (isTyping || panel || lightbox) return;
      // Let the browser keep its own modified shortcuts — Ctrl/Cmd+F find-in-page,
      // Cmd+M, and the rest. The guide's quick keys (arrows, f, m) are bare presses
      // only, so a modifier means the keystroke is not ours to swallow. Page Up/Down,
      // Home/End and Space stay the browser's: in one long document they scroll it.
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goBy(1);
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        goBy(-1);
      }
      // event.code keeps the shortcuts on the same physical keys under a Hebrew layout,
      // where event.key reports the Hebrew character instead of f/m.
      if (event.key.toLocaleLowerCase() === 'f' || event.code === 'KeyF') {
        event.preventDefault();
        openPanel('search');
      }
      if (event.key.toLocaleLowerCase() === 'm' || event.code === 'KeyM') {
        event.preventDefault();
        openPanel('menu');
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Every sheet of the guide, rendered once: reading along changes which sheet is
  // current, and that must not re-render sixty-odd sheets of content each time.
  const sheets = useMemo(
    () =>
      SLIDES.map((item, index) => {
        const chapter = CHAPTER_STARTS.get(item.id);
        return (
          <article
            key={item.id}
            data-slide-id={item.id}
            data-cover={item.cover ? 'true' : undefined}
            data-chapter={item.section}
            tabIndex={-1}
            aria-label={item.title}
            className={item.cover ? 'gb-sheet gb-cover' : 'gb-sheet'}
          >
            {item.cover ? (
              <CoverSheet slide={item} logoBase={import.meta.env.BASE_URL} onStart={openMenu} />
            ) : (
              <>
                {chapter && <ChapterBand chapter={chapter} onJumpToSlide={jumpToSlide} />}
                <SheetHead slide={item} number={index + 1} />
                <SlideBody slide={item} onOpenScreenshot={openLightbox} onJumpToSlide={jumpToSlide} />
              </>
            )}
          </article>
        );
      }),
    [jumpToSlide, openLightbox, openMenu]
  );

  const progress = ((currentIndex + 1) / SEQUENCE.length) * 100;
  const transition = reducedMotion
    ? { duration: 0.01 }
    : { type: 'spring' as const, stiffness: 260, damping: 30, mass: 0.7 };

  return (
    <LazyMotion features={domAnimation} strict>
      <div dir="rtl" data-guide-shell="premium-presentation" className="gb-app" data-district-embed={embeddedMode ? 'true' : undefined}>
        <div ref={backgroundRef} className="gb-background">
          <header
            ref={topbarRef}
            className="gb-topbar"
            data-chapter={slide.section}
            data-embedded-cover={embeddedMode && isCover ? 'true' : undefined}
          >
            <div className="gb-topbar-group">
              {/* The cover IS the guide's home page (REQ-CONTENT-012), so while it
                  is the page being read it carries no navigation: a house pointing
                  at the page you are on, a „back" with nothing behind it and a
                  contents button beside „התחל" are noise on the one screen that
                  should read as a cover (REQ-PRESENTATION-005). Search and the
                  fullscreen control stay everywhere. */}
              {!isCover && (
                <>
                  <button
                    type="button"
                    aria-label="עמוד הבית"
                    onClick={() => jumpToSlide(FIRST_GUIDE_SLIDE_ID)}
                    className="gb-icon-btn gb-icon-btn--home"
                  >
                    <Home aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="תוכן העניינים"
                    onClick={() => openPanel('menu')}
                    className="gb-icon-btn"
                  >
                    <List aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="חזרה שלב אחד אחורה"
                    onClick={() => goBy(-1)}
                    disabled={!canGoPrevious}
                    className="gb-icon-btn"
                  >
                    <ArrowRight aria-hidden="true" />
                  </button>
                </>
              )}
              <button
                type="button"
                aria-label="חיפוש במצגת"
                onClick={() => openPanel('search')}
                className="gb-text-btn"
              >
                <Search aria-hidden="true" />
                <span className="gb-text-btn-label">חיפוש</span>
              </button>
            </div>

            <div className="gb-where">
              {!isCover && currentSection && (
                <>
                  <p className="gb-where-chapter">
                    <span className="gb-where-dot" aria-hidden="true" />
                    <span className="gb-where-text">{currentSection.title}</span>
                  </p>
                  <p className="gb-where-title">{slide.title}</p>
                </>
              )}
            </div>

            <div className="gb-topbar-group">
              {/* The way out of fullscreen is always on screen while fullscreen is
                  possible at all. Where the browser grants it to no element —
                  iOS Safari on iPhone — a permanently dead button would be worse
                  than none, and the page already fills the screen. */}
              {fullscreenSupported && (
                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  aria-label={isFullscreen ? 'יציאה ממסך מלא' : 'מעבר למסך מלא'}
                  className="gb-icon-btn"
                >
                  {isFullscreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
                </button>
              )}
            </div>
            <span className="gb-topbar-progress" aria-hidden="true" style={{ width: `${progress}%` }} />
          </header>

          {/* Colored chapter rail on wide screens: the current chapter and question
              are highlighted, and the rail sits beside the sheets, never over them. */}
          {/* On the cover the rail keeps its place but shows nothing: the cover
              carries no navigation besides „התחל” (REQ-PRESENTATION-005), and the
              sheets must not shift sideways when the reader moves past it. */}
          <nav
            ref={railRef}
            className="gb-rail"
            aria-label="פרקי המדריך"
            data-idle={isCover ? 'true' : undefined}
            aria-hidden={isCover ? true : undefined}
          >
            <ol className="gb-rail-list">
              {CHAPTERS.map((chapter, chapterIndex) => {
                const isCurrentChapter = !isCover && chapter.section.id === slide.section;
                return (
                  <li key={chapter.section.id} data-chapter={chapter.section.id}>
                    <button
                      type="button"
                      onClick={() => jumpToSlide(chapter.slides[0].id)}
                      aria-current={isCurrentChapter ? 'true' : undefined}
                      className="gb-rail-chapter"
                    >
                      <span className="gb-rail-number" aria-hidden="true">
                        {chapterIndex + 1}
                      </span>
                      <span>{chapter.section.title}</span>
                    </button>
                    {isCurrentChapter && (
                      <ol className="gb-rail-slides">
                        {chapter.slides.map((item) => (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => jumpToSlide(item.id)}
                              aria-current={item.id === slide.id ? 'location' : undefined}
                              className="gb-rail-slide"
                            >
                              {item.title}
                            </button>
                          </li>
                        ))}
                      </ol>
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>

          <main
            ref={docRef}
            className="gb-doc"
            data-gate={gated ? 'closed' : undefined}
            onTouchStart={(event) => {
              const touch = event.touches[0];
              touchStart.current = event.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY } : null;
            }}
            onTouchEnd={(event) => {
              // A deliberate sideways swipe turns the page; a vertical drag, a pinch
              // or a swipe on a zoomed-in page stays the browser's.
              const start = touchStart.current;
              touchStart.current = null;
              const end = event.changedTouches[0];
              if (!start || !end || (window.visualViewport?.scale ?? 1) > 1.01) return;
              const dx = end.clientX - start.x;
              const dy = end.clientY - start.y;
              if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2) return;
              goBy(dx < 0 ? 1 : -1);
            }}
          >
            {sheets}
          </main>

          {/* Wide screens: the page's actions stand beside the A4 page, opposite
              the chapter rail — the booklet's sheet with its controls at the
              sides (owner decision 08.12.2026). The top bar's buttons and the
              bottom pager step aside there. On the cover only search and the
              fullscreen control stay (REQ-PRESENTATION-005). */}
          <nav className="gb-dock" aria-label="פעולות" data-chapter={slide.section}>
            <div className="gb-dock-inner">
              {!isCover && (
                <>
                  <button type="button" onClick={() => jumpToSlide(FIRST_GUIDE_SLIDE_ID)} className="gb-dock-btn">
                    <Home aria-hidden="true" />
                    עמוד הבית
                  </button>
                  <button type="button" onClick={() => openPanel('menu')} className="gb-dock-btn">
                    <List aria-hidden="true" />
                    תוכן העניינים
                  </button>
                </>
              )}
              <button
                type="button"
                aria-label="חיפוש במצגת"
                onClick={() => openPanel('search')}
                className="gb-dock-btn"
              >
                <Search aria-hidden="true" />
                חיפוש
              </button>
              {!isCover && (
                <div className="gb-dock-pager">
                  <button
                    type="button"
                    onClick={() => goBy(-1)}
                    aria-label="לשקף הקודם"
                    disabled={!canGoPrevious}
                    className="gb-dock-step gb-dock-prev"
                  >
                    <ArrowRight aria-hidden="true" />
                  </button>
                  <span className="gb-dock-count">
                    {currentIndex + 1} מתוך {SEQUENCE.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => goBy(1)}
                    aria-label="לשקף הבא"
                    disabled={!canGoNext}
                    className="gb-dock-step gb-dock-next"
                  >
                    <ArrowLeft aria-hidden="true" />
                  </button>
                </div>
              )}
              {fullscreenSupported && (
                <button type="button" onClick={() => void toggleFullscreen()} className="gb-dock-btn">
                  {isFullscreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
                  {isFullscreen ? 'יציאה ממסך מלא' : 'מעבר למסך מלא'}
                </button>
              )}
              {!isCover && (
                <a href={BOOKLET_LINK.href} target="_blank" rel="noopener noreferrer" className="gb-dock-booklet">
                  <BookOpen aria-hidden="true" />
                  {BOOKLET_LINK.label}
                </a>
              )}
            </div>
          </nav>

          {!isCover && (
            <nav className="gb-pager" aria-label="מעבר בין שקפים">
              <div className="gb-pager-inner">
                <button
                  type="button"
                  onClick={() => goBy(-1)}
                  aria-label="לשקף הקודם"
                  disabled={!canGoPrevious}
                  className="gb-pager-step gb-pager-prev"
                >
                  <ArrowRight aria-hidden="true" />
                  <span className="gb-pager-word">הקודם</span>
                </button>
                <button type="button" onClick={() => openPanel('menu')} className="gb-pager-meter">
                  <span className="gb-pager-count">
                    {currentIndex + 1} מתוך {SEQUENCE.length}
                  </span>
                  <span className="gb-pager-bar" aria-hidden="true">
                    <i style={{ width: `${progress}%` }} />
                  </span>
                  <span className="gb-pager-hint">
                    <List aria-hidden="true" />
                    תוכן
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => goBy(1)}
                  aria-label="לשקף הבא"
                  disabled={!canGoNext}
                  className="gb-pager-step gb-pager-next"
                >
                  <span className="gb-pager-word">הבא</span>
                  <ArrowLeft aria-hidden="true" />
                </button>
              </div>
            </nav>
          )}
        </div>

        {/* A live region only announces when it stays mounted and its text changes. */}
        <p aria-live="polite" aria-atomic="true" className="sr-only">
          {announcement}
        </p>

        <AnimatePresence>
          {panel && (
            <m.div
              key="panel"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reducedMotion ? 0.01 : 0.2 }}
              className="gb-overlay"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) setPanel(null);
              }}
            >
              <m.section
                role="dialog"
                aria-modal="true"
                aria-label={panel === 'search' ? 'חיפוש במצגת' : 'תוכן העניינים'}
                initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
                transition={transition}
                className="gb-dialog"
              >
                <header className="gb-dialog-head">
                  <h2>{panel === 'menu' ? 'תוכן העניינים' : 'חיפוש'}</h2>
                  <button type="button" onClick={() => setPanel(null)} aria-label="סגירה" className="gb-close">
                    <X aria-hidden="true" />
                  </button>
                </header>

                {panel === 'menu' ? (
                  <>
                    <div ref={tocBodyRef} className="gb-dialog-body">
                      <div className="gb-toc">
                        {CHAPTERS.map((chapter, chapterIndex) => {
                          const sectionTopics = GUIDE_TOPICS.filter((topic) => topic.section === chapter.section.id);
                          const isOpen = openSection === chapter.section.id;
                          const isCurrentSection = !isCover && chapter.section.id === slide.section;
                          return (
                            <div
                              key={chapter.section.id}
                              data-chapter={chapter.section.id}
                              data-toc-current-section={isCurrentSection ? 'true' : undefined}
                              className="gb-toc-chapter"
                            >
                              <h3>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenSection((current) =>
                                      current === chapter.section.id ? null : chapter.section.id
                                    )
                                  }
                                  aria-expanded={isOpen}
                                  className="gb-toc-chapter-btn"
                                >
                                  <span className="gb-rail-number" aria-hidden="true">
                                    {chapterIndex + 1}
                                  </span>
                                  <span className="gb-toc-chapter-title">{chapter.section.title}</span>
                                  <ChevronsDown aria-hidden="true" className="gb-toc-chevron" />
                                </button>
                              </h3>
                              {isOpen && (
                                <div className="gb-toc-topics">
                                  {sectionTopics.map((topic) => {
                                    const topicSlides = chapter.slides.filter((item) => item.topic === topic.id);
                                    if (topicSlides.length === 0) return null;
                                    return (
                                      <div key={topic.id} className="gb-toc-topic">
                                        <h4>{topic.title}</h4>
                                        <div className="gb-toc-items">
                                          {topicSlides.map((item) => (
                                            <button
                                              type="button"
                                              key={item.id}
                                              onClick={() => jumpToSlide(item.id)}
                                              aria-current={item.id === slide.id ? 'page' : undefined}
                                              className="gb-toc-item"
                                            >
                                              <span className="gb-toc-item-main">
                                                <span className="gb-chip">{SLIDE_NUMBER.get(item.id)}</span>
                                                <span>{item.title}</span>
                                              </span>
                                              <ArrowLeft aria-hidden="true" />
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    {/* Way back to the cover, the booklet at its own link
                        (REQ-SITES-005), and the owner's page — one source for
                        the follow link (REQ-CONTENT-010). */}
                    <footer className="gb-dialog-foot">
                      <button type="button" onClick={() => jumpToSlide(FIRST_GUIDE_SLIDE_ID)} className="gb-pill">
                        <Home aria-hidden="true" />
                        חזרה לעמוד השער
                      </button>
                      <a
                        href={BOOKLET_LINK.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="gb-pill gb-pill--booklet"
                      >
                        <BookOpen aria-hidden="true" />
                        {BOOKLET_LINK.label}
                      </a>
                      <a
                        href={GUIDE_ATTRIBUTION.follow.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="gb-follow"
                      >
                        <Facebook aria-hidden="true" />
                        {GUIDE_ATTRIBUTION.follow.label}
                      </a>
                    </footer>
                  </>
                ) : (
                  <div className="gb-search">
                    <div className="gb-search-field">
                      <Search aria-hidden="true" />
                      <input
                        ref={searchInputRef}
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' && normalizedQuery && searchResults[0]) {
                            event.preventDefault();
                            jumpToSlide(searchResults[0].item.id);
                          }
                        }}
                        placeholder="חיפוש שאלה, פעולה או כפתור"
                        aria-label="חיפוש שאלה, פעולה או כפתור"
                        className="gb-search-input"
                      />
                    </div>
                    <div className="gb-dialog-body">
                      <div className="gb-results">
                        {searchResults.map(({ item, snippet }) => (
                          <button
                            type="button"
                            key={item.id}
                            onClick={() => jumpToSlide(item.id)}
                            data-chapter={item.section}
                            className="gb-result"
                          >
                            <span className="gb-result-main">
                              {item.eyebrow && <span className="gb-result-eyebrow">{item.eyebrow}</span>}
                              <span className="gb-result-title">{item.title}</span>
                              {snippet && (
                                <span className="gb-result-snippet">
                                  {snippet.before}
                                  <mark>{snippet.match}</mark>
                                  {snippet.after}
                                </span>
                              )}
                            </span>
                            <span className="gb-result-side">
                              <span className="gb-chip">{SLIDE_NUMBER.get(item.id)}</span>
                              <ArrowLeft aria-hidden="true" />
                            </span>
                          </button>
                        ))}
                        {searchResults.length === 0 && <p className="gb-empty">לא נמצאה שאלה מתאימה.</p>}
                      </div>
                    </div>
                  </div>
                )}
              </m.section>
            </m.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {lightbox && (
            <m.div
              key="lightbox"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reducedMotion ? 0.01 : 0.2 }}
              className="gb-lightbox-overlay"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) setLightbox(null);
              }}
            >
              <m.figure
                role="dialog"
                aria-modal="true"
                aria-label={`צילום בגודל מלא: ${lightbox.screenshot.caption}`}
                initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 16 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 10 }}
                transition={transition}
                className="gb-lightbox"
              >
                <div className="gb-lightbox-head">
                  <div className="gb-lightbox-titles">
                    <p className="gb-lightbox-slide">{lightbox.slideTitle}</p>
                    <figcaption className="gb-lightbox-caption">{lightbox.screenshot.caption}</figcaption>
                  </div>
                  <button type="button" onClick={() => setLightbox(null)} aria-label="סגירת הצילום" className="gb-close">
                    <X aria-hidden="true" />
                  </button>
                </div>
                <div className="gb-lightbox-stage">
                  <div className="gb-lightbox-picture">
                    <LightboxImage
                      key={lightbox.screenshot.src}
                      src={lightbox.screenshot.src}
                      caption={lightbox.screenshot.caption}
                      hotspotIds={lightbox.screenshot.hotspotIds}
                    />
                  </div>
                </div>
              </m.figure>
            </m.div>
          )}
        </AnimatePresence>
      </div>
    </LazyMotion>
  );
}
