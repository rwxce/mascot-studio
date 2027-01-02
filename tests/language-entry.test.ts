import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"
import { describe, expect, it } from "vitest"

const source = readFileSync("site/language-entry.js", "utf8")
const ROOT = "https://example.org/site/"

// Runs the real file against a small fake page: where it was sent (null = stays), what it saved, and the switcher.
function visit(path: string, { languages = ["en"], store = new Map<string, string>(), page = "en" }: { languages?: string[]; store?: Map<string, string>; page?: string } = {}) {
  let sentTo: string | null = null
  const listeners: Record<string, (event: object) => void> = {}
  runInNewContext(source, {
    URL,
    URLSearchParams,
    navigator: { languages },
    performance: { getEntriesByType: () => [{ type: "navigate" }] },
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
    location: Object.assign(new URL(path, ROOT), { replace: (to: string) => { sentTo = to.replace(ROOT, "/") } }),
    document: {
      referrer: "",
      currentScript: { src: `${ROOT}language-entry.js` },
      documentElement: { lang: page, style: {} },
      querySelectorAll: () => ["en", "ca", "es", "x-default"].map((hreflang) => ({ hreflang })),
      addEventListener: (type: string, fn: (event: object) => void) => { listeners[type] = fn },
    },
  })
  const press = (code: string, type: string, button: number) => listeners[type]?.({ type, button, target: { closest: () => ({ dataset: { lang: code } }) } })
  return { sentTo, press }
}

describe("language of the visitor", () => {
  it("?lang=en keeps the English page, whatever the browser says and what was saved", () => {
    const store = new Map([["lang:/site/", "es"]])
    expect(visit("?lang=en", { languages: ["ca"], store }).sentTo).toBe(null);
    expect(store.get("lang:/site/")).toBe("es");
  })

  it("?lang= takes the other two too, and a link does not count as a choice", () => {
    const store = new Map()
    expect(visit("?lang=es#top", { languages: ["ca"], store }).sentTo).toBe("/es/?lang=es#top");
    expect(visit("?lang=ca", { languages: ["en"], store }).sentTo).toBe("/ca/?lang=ca");
    expect(store.size).toBe(0);
  })

  it("any other value of ?lang= is ignored", () => {
    for (const value of ["fr", "EN", "en-GB", "x-default", ""]) {
      expect(visit(`?lang=${value}`, { languages: ["ca"] }).sentTo).toBe(`/ca/?lang=${value}`);
    }
  })

  it("only a real choice is remembered: click, keyboard and new tab, not the right button", () => {
    for (const [type, button, saved] of [["click", 0, "es"], ["auxclick", 1, "es"], ["auxclick", 2, undefined]] as const) {
      const store = new Map()
      visit("", { store }).press("es", type, button)
      expect(store.get("lang:/site/")).toBe(saved);
    }
  })
})
