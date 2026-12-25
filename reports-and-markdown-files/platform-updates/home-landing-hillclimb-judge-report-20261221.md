# FAYQ Home Landing Hillclimb Judge Report — 2026-12-21

Judge: independent Design-Hillclimb Council (read-only). Base `107e60f` on `main`, working tree scoped files: `HomePage.tsx`, `HeroCodeField.tsx` (+test), `HomeCourseCarousel.tsx`, `faqData.ts`, `homeLanding.css`.

## 1. Executive Verdict & Score Table

**APPROVED** — every criterion ≥ 9, zero high-severity findings. Four low-severity polish items for Antigravity (none blocks release).

| Criterion | Score |
|---|---|
| visual_hierarchy | 9 |
| layout_responsive | 9 |
| depth_motion | 9 |
| theme_contrast | 9 |
| ux_a11y_trust | 9 |
| **Overall** | **9** |

## 2. Build, Test, Guardrail & Geometry Reproduction Summary

### Build / test (exact)
- `npm --prefix client run typecheck` — **PASS** (exit 0, `tsc -b` clean).
- `npm --prefix client test` — **PASS**: 63 test files, **503/503 tests** (incl. new `HeroCodeField.test.ts` 3/3).
- `npm --prefix client run build:cloudflare` — **PASS** (exit 0): SPA `client/dist/index.html` (2,673 B) **and** Edge SSR `client/dist-ssr/entry-server.mjs` (2,434,792 B) both built. Only pre-existing chunk-size warning.

### Guardrails
- `Header.tsx`, `Wordmark.tsx`, `server/`, `wrangler.toml` — **0 diffs** (clean).
- `education-drm-service/` — gitlink pointer differs from HEAD (`53de347` → `c38c3b4`, inner tree clean, no `.gitmodules` mapping). Pre-existing pointer drift unrelated to the home diff scope (not a redesign edit); owner housekeeping recommended, not scored against design criteria. `.impeccable/config.json` also sits untracked (tooling, unrelated).
- Google Fonts: **0 matches** for `fonts.googleapis|fonts.gstatic` in `client/` (self-hosted + system mono only).
- Forbidden payment strings in `client/src/features/home/`: **only hit is the test's own regex definition** (`HeroCodeField.test.ts:56`); zero in product copy. Payment-agnostic copy confirmed (FAQ Q3, steps, transparency bar).
- `HeroCodeField.tsx` SSR-safe: all `window`/`document` access is inside `useEffect` (guarded `typeof window === 'undefined'`); render components touch neither. SSR bundle builds.
- `data-testid="brand-slogan"` present (`HomePage.tsx:430`); `getHomeFaqs(lang)` → `metadata.ts` JSON-LD `FAQPage` intact (`metadata.ts:166-167`, file untouched).
- Founders order: Ali & Taha first — confirmed in DOM order and visually (RTL right / LTR left) at every viewport.

### Visual / geometry matrix (14 combos, `%TEMP%\opencode-hillclimb-home\manifest.json`)
Viewports captured with headless Chrome against `vite preview :4173`: 1440×900 (AR/EN × dark/light), 1280×720 (AR ×2), 1024×768 (AR ×2), 768×1024 (AR ×2 + EN dark), 390×844 (AR ×2 + EN dark). Full-page captures on 1440 (×4), 768 (×2), 390 (×3). Every screenshot visually inspected.

- Horizontal overflow: **0/14** (`scrollWidth ≤ clientWidth` everywhere).
- Viewport-edge clipping (P1/P3): **0/14**.
- P3 vs preview/kit badges overlaps: **0/14**.
- Node vs protected hero elements: **0 in 12/14**; EN 1440 (dark + light) shows 3 bounding-box grazes — `p2-return-true`×h1 4×31px, `p3-metric`×lead 11×11px, `p3-metric`×actions 68×3px (empty block areas; no glyphs covered in screenshots).
- All 4 planes rendered at every viewport (visible node counts P0/P1/P2/P3: 1440 7/7/2/3 · 1280 6/7/2/3 · 1024 4/7/2/3 · 768 4/5/2/3 · 390 3/4/2/2).
- JS errors: **zero pageerrors/console errors** in 14/14, ignoring the expected standalone-preview `/api/*` 500s (vite preview has no API; the red toast in screenshots is that env artifact — production API smoke checks are green per `docs/status/STATUS.md` — excluded from scoring).

### Interactive & accessibility (measured)
- Desktop mouse (1440, AR dark, cursor 18px from `p1-conds`): conds bob deflected **33.3px** with scale lift 1.000→**1.029**; far chip `p1-ai` drift only **1.6px** (unaffected); `.hc-plane-p1` wrapper transform = identity tx (no rigid plane shift). **PASS**.
- Mobile touch (390, AR dark, touchStart 14px from `p1-conds`): deflection **22.3px** + scale lift; after touchEnd +1.8s residual **6.0px** (inside idle-drift range — spring decayed). **PASS**.
- Terminal: completes to full `python lesson_01.py` + `hc-visible` outcome, cursor fades. (Viewport screenshots caught mid-typing because the scroll-through used for lazy-load pauses the hero via IntersectionObserver — verified separately at rest.)
- Student/Parent tabs: click swaps panel + `aria-selected`/roving tabindex; ArrowLeft/ArrowRight move selection **and** focus both ways. Grade cards: `aria-pressed` toggles correctly. FAQ `<details>`: item 2 opens on click; chevron flips. Global `:focus-visible` present (shared `styles.css`, untouched).
- `prefers-reduced-motion: reduce`: nodes opacity 1, P2 static `scale(0.94)`, P3 `scale(1.04)`, terminal shows final state with **no cursor**, zero animation. **PASS**.
- Contrast (computed): hero lead 11.54:1 dark / 8.39:1 light; hero CTA 12.78 / 6.21; audience body 10.89; steps body 8.36 — all ≥ 4.5:1. Syntax tokens ≥ 5.0:1 except P1 chip topic labels (`--syn-comment`: 3.86:1 dark, 3.20:1 light).

## 3. Prioritized Focus Plan for Antigravity

### High (Fix Now)
- None.

### Medium (High-Value Polish)
- None blocking. The EN-1440 graze below is low severity (no glyphs covered) but is the one measurable layout nit — fix alongside the lows if touching the CSS anyway.

### Low (Optional)
1. **EN 1440 chip graze** (`layout_responsive`) — `client/src/features/home/styles/homeLanding.css`, desktop coordinates `.hc-p2-2 { left: -52px }` and `.hc-p3-2 { left: -116px }` extend toward the text column in LTR (stage sits right). Add a `[dir='ltr']` desktop override pulling them in (e.g. `.hc-p2-2` → `left:-36px`, `.hc-p3-2` → `left:-88px` above 1280px) and re-verify zero bbox overlaps at 1440 EN dark/light.
2. **P1 chip label contrast** (`theme_contrast`) — `--syn-comment` in `homeLanding.css` (dark `#5e7385` = 3.86:1, light `#7c93a3` = 3.20:1 on chip at 10px/9px). Raise to ≈ `#71899c` (dark) / `#5f7686` (light), verify ≥ 4.5:1 against effective chip backgrounds.
3. **P0 far-plane legibility** (`depth_motion`) — `--hc-p0-opacity` 0.10 dark / 0.12 light + blur/mask makes P0 glyphs nearly invisible in captures. Optional: bump to ~0.14/0.16. Acceptable as-is if the owner wants maximal subtlety; likewise `.hc-p2-1` (`import ai`) is almost fully tucked at desktop — fine by design.
4. **Floating metric ambiguity** (`ux_a11y_trust`) — the P3 `accuracy: 0.97` glass chip can be misread by parents as a product outcome stat (no such claim exists on the platform). Optional: reword to an unmistakably code-sample string (e.g. `score = model.score(X, y)`) so it never reads as marketing math.

## 4. Cleanup Verification
- `vite preview` (port 4173) terminated; no headless Chrome processes remain.
- `%TEMP%\opencode-hillclimb-home\` (screenshots, manifest, driver scripts) deleted after judging.
- `git status` after cleanup matches the pre-audit working tree exactly (4 modified home files + DRM gitlink + untracked `HeroCodeField.tsx/.test.ts` + `.impeccable/config.json`), plus this report under `reports-and-markdown-files/platform-updates/`. Transparency note: the temp-driver `npm init` briefly scaffolded the root `package.json`; it was immediately restored via `git checkout -- package.json` and verified byte-clean. No other file was touched. Build outputs `client/dist*` are gitignored.
