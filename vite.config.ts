/// <reference types="vitest/config" />
import { closeSync, openSync, readdirSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// GitHub Pages serves the presentation from a repository subpath, while local
// previews and external builders (including AI Studio) serve it from their own
// root. Keep Pages stable without baking its subpath into portable builds.
const base = process.env.GITHUB_ACTIONS === 'true'
  ? '/moodle-guide-presentation/'
  : '/';

const SCREENSHOT_SIZES_ID = 'virtual:guide-screenshot-sizes';
const SCREENSHOT_DIR = fileURLToPath(new URL('./public/guide/screenshots', import.meta.url));

/** Width and height of a WebP file, read from its RIFF header (lossy, lossless and extended). */
function readWebpSize(file: string): [number, number] | null {
  const header = Buffer.alloc(30);
  const fd = openSync(file, 'r');
  try {
    readSync(fd, header, 0, header.length, 0);
  } finally {
    closeSync(fd);
  }
  if (header.toString('ascii', 0, 4) !== 'RIFF' || header.toString('ascii', 8, 12) !== 'WEBP') return null;
  const chunk = header.toString('ascii', 12, 16);
  if (chunk === 'VP8 ') return [header.readUInt16LE(26) & 0x3fff, header.readUInt16LE(28) & 0x3fff];
  if (chunk === 'VP8L') {
    const bits = header.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  if (chunk === 'VP8X') return [header.readUIntLE(24, 3) + 1, header.readUIntLE(27, 3) + 1];
  return null;
}

/**
 * The guide is one long document of sheets, and its captures load lazily as the
 * reader scrolls. An <img> without its real size takes no height until it
 * arrives, so every capture loading ABOVE the reader would push the page down —
 * a deep link would land and then drift. This build-time module hands every
 * screenshot its true pixel size (read from the file itself, never typed by
 * hand), so the browser reserves the exact space before a byte arrives.
 */
function guideScreenshotSizes(): Plugin {
  const resolvedId = `\0${SCREENSHOT_SIZES_ID}`;
  return {
    name: 'guide-screenshot-sizes',
    resolveId(source) {
      return source === SCREENSHOT_SIZES_ID ? resolvedId : undefined;
    },
    load(id) {
      if (id !== resolvedId) return undefined;
      const sizes: Record<string, [number, number]> = {};
      for (const name of readdirSync(SCREENSHOT_DIR).sort()) {
        if (!name.endsWith('.webp')) continue;
        const file = join(SCREENSHOT_DIR, name);
        this.addWatchFile(file);
        const size = readWebpSize(file);
        if (!size) this.error(`Unreadable WebP header: public/guide/screenshots/${name}`);
        sizes[name] = size;
      }
      return `export default ${JSON.stringify(sizes)};`;
    },
  };
}

export default defineConfig({
  base,
  plugins: [react(), guideScreenshotSizes()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
