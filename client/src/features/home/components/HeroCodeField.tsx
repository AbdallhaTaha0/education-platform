import { useEffect, type RefObject } from 'react';
import type { Lang } from '../../../i18n';

export type PlaneKey = 'P0' | 'P1' | 'P2' | 'P3';

export interface PlaneConfig {
  readonly baseScale: number;
  readonly idleX: number;
  readonly idleY: number;
  readonly idleRot: number;
  readonly strength: number;
}

export const PLANE_CFG: Record<PlaneKey, PlaneConfig> = {
  P0: { baseScale: 1, idleX: 7, idleY: 6, idleRot: 3.0, strength: 20 },
  P1: { baseScale: 1, idleX: 8, idleY: 8, idleRot: 0.0, strength: 36 },
  P2: { baseScale: 0.94, idleX: 4, idleY: 4, idleRot: 1.5, strength: 18 },
  P3: { baseScale: 1.04, idleX: 4, idleY: 5, idleRot: 1.2, strength: 24 },
};

const SCROLL_MULT: Record<PlaneKey, number> = {
  P0: 0.15,
  P1: 0.35,
  P2: 0,
  P3: 0,
};

const CMD_TEXT = 'python lesson_01.py';

/** Deterministic FNV-1a hash normalized to [0, 1). */
export function hashUnit(seedStr: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h >>> 0) / 4294967296;
}

export function seededRange(id: string, salt: string, min: number, max: number): number {
  return min + hashUnit(`${id}:${salt}`) * (max - min);
}

export interface ProximityChip {
  cx: number;
  cy: number;
  px: number;
  radius: number;
  swirlAngle: number;
  strength: number;
  rotReact: number;
}

export interface ProximityOffset {
  dx: number;
  dy: number;
  rot: number;
  scaleLift: number;
}

/** Pure cursor/touch proximity deflection for a single chip. */
export function computeProximityOffset(
  chip: ProximityChip,
  cursor: { x: number; y: number } | null,
  isMobile: boolean,
): ProximityOffset {
  if (!cursor) return { dx: 0, dy: 0, rot: 0, scaleLift: 0 };
  const dxRaw = chip.cx - cursor.x;
  const dyRaw = chip.cy - cursor.y;
  const dist = Math.hypot(dxRaw, dyRaw);
  const radScale = isMobile ? 0.82 : 1;
  const strScale = isMobile ? 0.68 : 1;
  const effRadius = chip.radius * radScale;
  if (dist >= effRadius) return { dx: 0, dy: 0, rot: 0, scaleLift: 0 };

  const t = 1 - dist / effRadius;
  const falloff = t * t * (3 - 2 * t);
  const nx = dist > 0.001 ? dxRaw / dist : Math.cos(chip.px);
  const ny = dist > 0.001 ? dyRaw / dist : Math.sin(chip.px);
  const ca = Math.cos(chip.swirlAngle);
  const sa = Math.sin(chip.swirlAngle);
  const dirX = nx * ca - ny * sa;
  const dirY = nx * sa + ny * ca;
  const mag = chip.strength * strScale * falloff;

  return {
    dx: dirX * mag,
    dy: dirY * mag,
    rot: chip.rotReact * falloff,
    scaleLift: 0.03 * falloff,
  };
}

interface ChipNodeState extends ProximityChip {
  el: HTMLElement;
  bob: HTMLElement | null;
  baseScale: number;
  fx: number;
  fy: number;
  fr: number;
  py: number;
  pr: number;
  idleX: number;
  idleY: number;
  idleRot: number;
  stiffness: number;
  damping: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  sc: number;
  vsc: number;
}

/** Per-chip independent drift + damped spring-physics cursor/touch engine (SSR-safe). */
export function useHeroCodeMotion(heroRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const hero = heroRef.current;
    if (!hero || typeof window === 'undefined') return;

    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const planes: Record<PlaneKey, HTMLElement | null> = {
      P0: hero.querySelector('.hc-plane-p0'),
      P1: hero.querySelector('.hc-plane-p1'),
      P2: hero.querySelector('.hc-plane-p2'),
      P3: hero.querySelector('.hc-plane-p3'),
    };
    const termCmd = hero.querySelector<HTMLElement>('#hcTermCmd');
    const termOut = hero.querySelector<HTMLElement>('#hcTermOut');
    const termCursor = hero.querySelector<HTMLElement>('#hcTermCursor');

    let heroInView = true;
    let tabVisible = !document.hidden;
    let rafId = 0;
    let lastTs = 0;
    let simTime = 0;
    let cursor: { x: number; y: number } | null = null;
    let touchDecayTimer: number | undefined;
    let typingTimer: number | undefined;
    let remeasureTimer: number | undefined;
    let scrollY = window.scrollY || 0;
    let disposed = false;

    const isActive = (): boolean => !disposed && heroInView && tabVisible;

    const clearTyping = (): void => {
      if (typingTimer !== undefined) {
        window.clearTimeout(typingTimer);
        typingTimer = undefined;
      }
    };

    const clearTouchDecay = (): void => {
      if (touchDecayTimer !== undefined) {
        window.clearTimeout(touchDecayTimer);
        touchDecayTimer = undefined;
      }
    };

    const startTerminalCycle = (): void => {
      if (!termCmd || !termOut || !termCursor) return;
      clearTyping();
      if (prefersReduced) {
        termCmd.textContent = CMD_TEXT;
        termOut.classList.add('hc-visible');
        termCursor.classList.add('hc-hidden');
        return;
      }
      if (!isActive()) return;

      let idx = 0;
      termCmd.textContent = '';
      termOut.classList.remove('hc-visible');
      termCursor.classList.remove('hc-hidden');

      const typeNext = (): void => {
        if (!isActive()) return;
        if (idx <= CMD_TEXT.length) {
          termCmd.textContent = CMD_TEXT.slice(0, idx);
          idx++;
          typingTimer = window.setTimeout(typeNext, 48);
        } else {
          typingTimer = window.setTimeout(() => {
            if (!isActive()) return;
            termOut.classList.add('hc-visible');
            termCursor.classList.add('hc-hidden');
            typingTimer = window.setTimeout(startTerminalCycle, 8000);
          }, 220);
        }
      };
      typeNext();
    };

    if (prefersReduced) {
      startTerminalCycle();
      return () => {
        disposed = true;
        clearTyping();
      };
    }

    const nodes: ChipNodeState[] = Array.from(hero.querySelectorAll<HTMLElement>('[data-hc-node]')).map(
      (el, idx) => {
        const rawPlane = el.dataset['hcPlane'];
        const plane: PlaneKey =
          rawPlane === 'P0' || rawPlane === 'P1' || rawPlane === 'P2' || rawPlane === 'P3'
            ? rawPlane
            : 'P1';
        const id = el.dataset['hcId'] || `chip-${idx}`;
        const bob = el.querySelector<HTMLElement>('.hc-bob');
        const cfg = PLANE_CFG[plane];
        const tightBottom = id === 'p1-data' || id === 'p1-ai';
        return {
          el,
          bob,
          baseScale: cfg.baseScale,
          fx: seededRange(id, 'fx', 0.22, 0.56),
          fy: seededRange(id, 'fy', 0.29, 0.68),
          fr: seededRange(id, 'fr', 0.18, 0.44),
          px: seededRange(id, 'px', 0, Math.PI * 2),
          py: seededRange(id, 'py', 0, Math.PI * 2),
          pr: seededRange(id, 'pr', 0, Math.PI * 2),
          idleX: cfg.idleX * seededRange(id, 'ix', 0.68, 1.0),
          idleY: (tightBottom ? cfg.idleY * 0.6 : cfg.idleY) * seededRange(id, 'iy', 0.68, 1.0),
          idleRot: cfg.idleRot * (hashUnit(`${id}:rd`) > 0.5 ? 1 : -1),
          radius: seededRange(id, 'rad', 170, 235),
          swirlAngle: seededRange(id, 'sw', -0.95, 0.95),
          strength: cfg.strength * seededRange(id, 'st', 0.78, 1.12),
          rotReact: seededRange(id, 'rr', -9, 9),
          stiffness: seededRange(id, 'k', 0.06, 0.11),
          damping: seededRange(id, 'd', 0.78, 0.85),
          cx: 0,
          cy: 0,
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          rot: 0,
          vrot: 0,
          sc: cfg.baseScale,
          vsc: 0,
        };
      },
    );

    const applyScrollParallax = (): void => {
      const heroH = hero.offsetHeight || 1;
      const clampedScroll = Math.max(0, Math.min(scrollY, heroH));
      const scrollShift = (clampedScroll / heroH) * 28;
      (Object.keys(planes) as PlaneKey[]).forEach((key) => {
        const el = planes[key];
        if (!el) return;
        const sy = -scrollShift * SCROLL_MULT[key];
        el.style.transform = `translate3d(0, ${sy.toFixed(2)}px, 0)`;
      });
    };

    const measureCenters = (): void => {
      if (disposed) return;
      const heroRect = hero.getBoundingClientRect();
      const saved = nodes.map((n) => (n.bob ? n.bob.style.transform : ''));
      for (const n of nodes) {
        if (n.bob) n.bob.style.transform = `scale(${n.baseScale})`;
      }
      for (const n of nodes) {
        const r = n.el.getBoundingClientRect();
        n.cx = r.left - heroRect.left + r.width * 0.5;
        n.cy = r.top - heroRect.top + r.height * 0.5;
      }
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i]!;
        if (node.bob) node.bob.style.transform = saved[i] ?? '';
      }
    };

    const tick = (ts: number): void => {
      rafId = 0;
      if (!isActive()) return;

      if (!lastTs) lastTs = ts;
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;
      simTime += dt;

      const isMobile = window.innerWidth <= 480;
      const idleScale = isMobile ? 0.65 : 1;
      const step = dt * 60;

      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i]!;
        if (!n.bob) continue;

        const prox = computeProximityOffset(n, cursor, isMobile);
        const tx = Math.sin(simTime * n.fx + n.px) * n.idleX * idleScale + prox.dx;
        const ty = Math.cos(simTime * n.fy + n.py) * n.idleY * idleScale + prox.dy;
        const trot = Math.sin(simTime * n.fr + n.pr) * n.idleRot * idleScale + prox.rot;
        const tsc = n.baseScale + prox.scaleLift;

        const damp = Math.pow(n.damping, step);
        n.vx = (n.vx + (tx - n.x) * n.stiffness * step) * damp;
        n.vy = (n.vy + (ty - n.y) * n.stiffness * step) * damp;
        n.vrot = (n.vrot + (trot - n.rot) * n.stiffness * step) * damp;
        n.vsc = (n.vsc + (tsc - n.sc) * n.stiffness * step) * damp;

        n.x += n.vx * step;
        n.y += n.vy * step;
        n.rot += n.vrot * step;
        n.sc += n.vsc * step;

        n.bob.style.transform = `translate3d(${n.x.toFixed(2)}px, ${n.y.toFixed(2)}px, 0) rotate(${n.rot.toFixed(2)}deg) scale(${n.sc.toFixed(3)})`;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const scheduleFrame = (): void => {
      if (!rafId && isActive()) {
        lastTs = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const syncPlayState = (): void => {
      const active = isActive();
      hero.classList.toggle('hc-paused', !active);
      if (!active) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        clearTyping();
      } else {
        scheduleFrame();
        if (typingTimer === undefined) startTerminalCycle();
      }
    };

    const setCursorFromEvent = (e: PointerEvent): void => {
      const r = hero.getBoundingClientRect();
      cursor = { x: e.clientX - r.left, y: e.clientY - r.top };
      clearTouchDecay();
    };

    const onPointerDown = (e: PointerEvent): void => {
      setCursorFromEvent(e);
    };

    const onPointerMove = (e: PointerEvent): void => {
      if (e.pointerType === 'mouse' || e.buttons > 0) {
        setCursorFromEvent(e);
      }
    };

    const releaseTouch = (e: PointerEvent): void => {
      if (e.pointerType !== 'mouse') {
        clearTouchDecay();
        touchDecayTimer = window.setTimeout(() => {
          cursor = null;
          touchDecayTimer = undefined;
        }, 650);
      }
    };

    const onPointerLeave = (): void => {
      clearTouchDecay();
      cursor = null;
    };

    const onScroll = (): void => {
      scrollY = window.scrollY || 0;
      if (isActive()) applyScrollParallax();
    };

    const onResize = (): void => {
      applyScrollParallax();
      measureCenters();
    };

    const onVisibility = (): void => {
      tabVisible = !document.hidden;
      syncPlayState();
    };

    hero.classList.add('hc-js-motion');
    applyScrollParallax();
    measureCenters();
    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(measureCenters);
    }
    remeasureTimer = window.setTimeout(measureCenters, 1750);

    hero.addEventListener('pointerdown', onPointerDown, { passive: true });
    hero.addEventListener('pointermove', onPointerMove, { passive: true });
    hero.addEventListener('pointerup', releaseTouch, { passive: true });
    hero.addEventListener('pointercancel', releaseTouch, { passive: true });
    hero.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    let io: IntersectionObserver | undefined;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(
        (entries) => {
          heroInView = entries[0]?.isIntersecting ?? true;
          syncPlayState();
        },
        { threshold: 0.01 },
      );
      io.observe(hero);
    }

    scheduleFrame();
    startTerminalCycle();

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      clearTyping();
      clearTouchDecay();
      if (remeasureTimer !== undefined) window.clearTimeout(remeasureTimer);
      hero.removeEventListener('pointerdown', onPointerDown);
      hero.removeEventListener('pointermove', onPointerMove);
      hero.removeEventListener('pointerup', releaseTouch);
      hero.removeEventListener('pointercancel', releaseTouch);
      hero.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      io?.disconnect();
      hero.classList.remove('hc-js-motion', 'hc-paused');
    };
  }, [heroRef]);
}

/** P0 (Far) + P1 (Mid) decorative backdrop inside the hero section (14 nodes + 2 planes). */
export function HeroCodeBackdrop({ lang }: { lang: Lang }): JSX.Element {
  const ar = lang === 'ar';
  const lbl = (arText: string, enText: string): string => (ar ? arText : enText);

  return (
    <div className="hero-code-field" aria-hidden="true">
      <div className="hc-plane hc-plane-p0" data-hc-plane="P0">
        <span className="hc-node hc-p0-1" data-hc-node="" data-hc-plane="P0" data-hc-id="p0-tags">
          <span className="hc-bob hc-sym">&lt;/&gt;</span>
        </span>
        <span className="hc-node hc-p0-2" data-hc-node="" data-hc-plane="P0" data-hc-id="p0-braces">
          <span className="hc-bob hc-sym">{'{ }'}</span>
        </span>
        <span className="hc-node hc-p0-3" data-hc-node="" data-hc-plane="P0" data-hc-id="p0-arrow">
          <span className="hc-bob hc-sym">=&gt;</span>
        </span>
        <span className="hc-node hc-p0-4" data-hc-node="" data-hc-plane="P0" data-hc-id="p0-binary">
          <span className="hc-bob hc-sym">01101</span>
        </span>
        <span className="hc-node hc-p0-5" data-hc-node="" data-hc-plane="P0" data-hc-id="p0-brackets">
          <span className="hc-bob hc-sym">[ ]</span>
        </span>
        <span className="hc-node hc-p0-6" data-hc-node="" data-hc-plane="P0" data-hc-id="p0-parens">
          <span className="hc-bob hc-sym">( )</span>
        </span>
        <span className="hc-node hc-p0-7" data-hc-node="" data-hc-plane="P0" data-hc-id="p0-lambda">
          <span className="hc-bob hc-sym">&lambda;</span>
        </span>
      </div>

      <div className="hc-plane hc-plane-p1" data-hc-plane="P1">
        <span className="hc-node hc-p1-1" data-hc-node="" data-hc-plane="P1" data-hc-id="p1-vars">
          <span className="hc-bob hc-editor-chip">
            <span className="hc-chip-label">{lbl('متغيرات', 'Variables')}</span>
            <span className="hc-chip-code">
              <span className="syn-plain">name</span> = <span className="syn-str">&quot;FAYQ&quot;</span>
            </span>
          </span>
        </span>
        <span className="hc-node hc-p1-2" data-hc-node="" data-hc-plane="P1" data-hc-id="p1-loops">
          <span className="hc-bob hc-editor-chip">
            <span className="hc-chip-label">{lbl('حلقات', 'Loops')}</span>
            <span className="hc-chip-code">
              <span className="syn-kw">for</span> lesson <span className="syn-kw">in</span> course:
            </span>
          </span>
        </span>
        <span className="hc-node hc-p1-3" data-hc-node="" data-hc-plane="P1" data-hc-id="p1-conds">
          <span className="hc-bob hc-editor-chip">
            <span className="hc-chip-label">{lbl('شروط', 'Conditions')}</span>
            <span className="hc-chip-code">
              <span className="syn-kw">if</span> quiz.score == <span className="syn-str">10</span>:
            </span>
          </span>
        </span>
        <span className="hc-node hc-p1-4" data-hc-node="" data-hc-plane="P1" data-hc-id="p1-funcs">
          <span className="hc-bob hc-editor-chip">
            <span className="hc-chip-label">{lbl('دوال', 'Functions')}</span>
            <span className="hc-chip-code">
              <span className="syn-kw">def</span> <span className="syn-fn">solve</span>(problem):
            </span>
          </span>
        </span>
        <span className="hc-node hc-p1-5" data-hc-node="" data-hc-plane="P1" data-hc-id="p1-lists">
          <span className="hc-bob hc-editor-chip">
            <span className="hc-chip-label">{lbl('قوائم', 'Lists')}</span>
            <span className="hc-chip-code">
              topics = [<span className="syn-str">&quot;Python&quot;</span>, <span className="syn-str">&quot;AI&quot;</span>]
            </span>
          </span>
        </span>
        <span className="hc-node hc-p1-6" data-hc-node="" data-hc-plane="P1" data-hc-id="p1-data">
          <span className="hc-bob hc-editor-chip">
            <span className="hc-chip-label">{lbl('بيانات', 'Data')}</span>
            <span className="hc-chip-code">
              df = <span className="syn-fn">clean_data</span>(rows)
            </span>
          </span>
        </span>
        <span className="hc-node hc-p1-7" data-hc-node="" data-hc-plane="P1" data-hc-id="p1-ai">
          <span className="hc-bob hc-editor-chip">
            <span className="hc-chip-label">{lbl('ذكاء اصطناعي', 'AI')}</span>
            <span className="hc-chip-code">
              model.<span className="syn-fn">fit</span>(X_train, y_train)
            </span>
          </span>
        </span>
      </div>
    </div>
  );
}

/** P2 Under-card chips tucked behind .hl-showcase-card (2 nodes + 1 plane). */
export function HeroStageUnderlay(): JSX.Element {
  return (
    <div className="hc-plane hc-plane-p2" data-hc-plane="P2" aria-hidden="true">
      <span className="hc-node hc-p2-1" data-hc-node="" data-hc-plane="P2" data-hc-id="p2-import-ai">
        <span className="hc-bob hc-under-chip">
          <span className="syn-kw">import</span>&nbsp;ai
        </span>
      </span>
      <span className="hc-node hc-p2-2" data-hc-node="" data-hc-plane="P2" data-hc-id="p2-return-true">
        <span className="hc-bob hc-under-chip">
          <span className="syn-kw">return</span>&nbsp;<span className="syn-fn">True</span>
        </span>
      </span>
    </div>
  );
}

/** P3 Over-card outcome chips floating above .hl-showcase-card (3 nodes + 1 plane). */
export function HeroStageOverlay(): JSX.Element {
  return (
    <div className="hc-plane hc-plane-p3" data-hc-plane="P3" aria-hidden="true">
      <span className="hc-node hc-p3-1" data-hc-node="" data-hc-plane="P3" data-hc-id="p3-terminal">
        <span className="hc-bob hc-over-chip">
          <span className="hc-term-cmd">
            <span className="hc-term-prompt">$</span>
            <span id="hcTermCmd">{CMD_TEXT}</span>
            <span className="hc-term-cursor" id="hcTermCursor" />
          </span>
          <span className="hc-term-out hc-visible" id="hcTermOut">
            &#10003; Quiz passed &middot; 10/10
          </span>
        </span>
      </span>
      <span className="hc-node hc-p3-2" data-hc-node="" data-hc-plane="P3" data-hc-id="p3-metric">
        <span className="hc-bob hc-over-chip">
          <span className="hc-metric-row">
            <span className="syn-plain">
              model.<span className="syn-fn">score</span>(X, y)
            </span>
          </span>
          <span className="hc-progress">
            <span />
          </span>
        </span>
      </span>
      <span className="hc-node hc-p3-3" data-hc-node="" data-hc-plane="P3" data-hc-id="p3-brand">
        <span className="hc-bob hc-over-chip">
          <span>
            <span className="syn-fn">print</span>(<span className="syn-str">&quot;FAYQ&quot;</span>)
          </span>
        </span>
      </span>
    </div>
  );
}
