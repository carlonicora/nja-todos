import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

afterEach(cleanup);

// Mock next/navigation
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
  redirect: vi.fn(),
  notFound: vi.fn(),
}));

// Mock next-intl
vi.mock("next-intl", () => {
  const makeT = () => {
    const t = (key: string) => key;
    (t as any).has = () => true;
    (t as any).rich = (key: string) => key;
    return t;
  };
  return {
    useTranslations: () => makeT(),
    useLocale: () => "en",
    useNow: () => new Date(),
    useTimeZone: () => "UTC",
    useFormatter: () => ({ dateTime: vi.fn(), number: vi.fn(), relativeTime: vi.fn() }),
  };
});

// Mock next/headers
vi.mock("next/headers", () => ({
  cookies: () => ({
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
    has: vi.fn(),
    getAll: vi.fn(() => []),
  }),
  headers: () => new Headers(),
}));

// Browser globals jsdom lacks, set with vi.stubGlobal so they never leak past a file.
// `unstubGlobals: true` undoes every stub before EACH test, so the stubs are applied once here (for code
// that runs while a spec file is imported) and again in a beforeEach (for every test). A spec that calls
// vi.unstubAllGlobals() itself loses them only until its next test starts.
// Browser mocks only: a spec that opts into `@vitest-environment node` (the BlockNote server render) has
// no window, document or Element.
function stubBrowserGlobals() {
  if (typeof window === "undefined") return;

  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );

  class ResizeObserverMock {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
  vi.stubGlobal("ResizeObserver", ResizeObserverMock);

  class IntersectionObserverMock {
    root = null;
    rootMargin = "";
    thresholds = [];
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
    takeRecords = vi.fn(() => []);
  }
  vi.stubGlobal("IntersectionObserver", IntersectionObserverMock);

  vi.stubGlobal("scrollTo", vi.fn());

  // crypto.randomUUID exists on every supported Node; the stub only covers a runtime without it.
  if (!globalThis.crypto?.randomUUID) {
    vi.stubGlobal("crypto", {
      randomUUID: () =>
        "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
          const r = (Math.random() * 16) | 0;
          const v = c === "x" ? r : (r & 0x3) | 0x8;
          return v.toString(16);
        }),
    });
  }
}

stubBrowserGlobals();
beforeEach(stubBrowserGlobals);

// Element prototype methods jsdom does not implement. They are not globals (vi.stubGlobal only replaces
// properties of globalThis) and jsdom has no original to spy on, so they are defined once per file: a
// no-op definition, re-applied identically by every file that shares a worker.
if (typeof window !== "undefined") {
  // Pointer capture methods for Base UI.
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
}
