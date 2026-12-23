/**
 * The few moving parts the pages share. Whatever CSS can tie to the scroll position lives in index.css. This file holds
 * what needs a number: scrubbing a scene, rolling digits, and turning a sealed value into its plain one.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';

export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** True once the element has been on screen. */
export function useSeen(ref: RefObject<Element | null>, margin = '0px 0px -18% 0px') {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (seen || !ref.current) return;
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && setSeen(true), { rootMargin: margin });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [ref, seen, margin]);
  return seen;
}

/**
 * Calls `draw` with how far a tall section has been scrolled through, 0 to 1. It follows the page with a little weight
 * and stops the moment it has caught up, so a page at rest costs nothing.
 */
export function useScrub(ref: RefObject<HTMLElement | null>, draw: (part: number) => void) {
  const fn = useRef(draw);
  fn.current = draw;
  useEffect(() => {
    const box = ref.current!;
    if (still()) {
      const once = () => fn.current(1);
      once();
      const ro = new ResizeObserver(once);
      ro.observe(box);
      return () => ro.disconnect();
    }
    let raf = 0;
    let at = -1;
    let prev = 0;
    let near = false;
    const goal = () => {
      const r = box.getBoundingClientRect();
      return Math.min(Math.max(-r.top / Math.max(r.height - innerHeight, 1), 0), 1);
    };
    const tick = (now: number) => {
      raf = 0;
      const g = goal();
      const dt = Math.min(now - prev, 50);
      prev = now;
      at = at < 0 ? g : at + (g - at) * (1 - Math.exp(-dt / 70));
      if (Math.abs(g - at) < 0.0004) at = g;
      fn.current(at);
      if (at !== g) raf = requestAnimationFrame(tick);
    };
    const ask = () => {
      if (!raf && near && box.isConnected) {
        prev = performance.now();
        raf = requestAnimationFrame(tick);
      }
    };
    const io = new IntersectionObserver(
      ([e]) => {
        near = !!e?.isIntersecting;
        ask();
      },
      { rootMargin: '25% 0px' },
    );
    io.observe(box);
    const again = () => {
      at = -1;
      ask();
    };
    addEventListener('scroll', ask, { passive: true });
    addEventListener('resize', again);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      removeEventListener('scroll', ask);
      removeEventListener('resize', again);
    };
  }, [ref]);
}

/** Digits on wheels. Screen readers get the plain number. */
export function Roll({ text, on = true }: { text: string; on?: boolean }) {
  return (
    <span className="roll">
      <span className="sr-only">{text}</span>
      <span aria-hidden className="inline-flex">
        {[...text].map((c, i) =>
          /\d/.test(c) ? (
            <span key={text.length - i} className="roll-slot">
              <span
                className="roll-wheel"
                style={{ transform: `translateY(${on ? -Number(c) * 10 : 0}%)`, transitionDelay: `${i * 45}ms` }}
              >
                {'0123456789'.split('').map((d) => (
                  <span key={d}>{d}</span>
                ))}
              </span>
            </span>
          ) : (
            <span key={text.length - i}>{c}</span>
          ),
        )}
      </span>
    </span>
  );
}

const HEX = '0123456789abcdef';
/** Shows `text`. When it changes, the characters settle from left to right, the way a sealed value opens or closes. */
export function Settle({ text, ms = 520 }: { text: string; ms?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const was = useRef(text);
  useEffect(() => {
    const from = was.current;
    was.current = text;
    if (from === text || still()) return;
    const el = ref.current!;
    const t0 = performance.now();
    let raf = requestAnimationFrame(function step(now) {
      const k = Math.min((now - t0) / ms, 1);
      const len = Math.round(from.length + (text.length - from.length) * k);
      const done = Math.floor(text.length * k);
      let s = text.slice(0, done);
      for (let i = done; i < len; i++) s += /[\s,.]/.test(text[i] ?? '') ? text[i] : HEX[(Math.random() * 16) | 0];
      el.textContent = k < 1 ? s : text;
      if (k < 1) raf = requestAnimationFrame(step);
    });
    return () => {
      cancelAnimationFrame(raf);
      el.textContent = text;
    };
  }, [text, ms]);
  return <span ref={ref}>{text}</span>;
}
