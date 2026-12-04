import { useEffect, RefObject } from 'react';

/**
 * Lightweight, zero-scroll-listener reveal animation using native IntersectionObserver.
 * Adds `.is-revealed` to `.reveal-up` descendants once they enter the viewport.
 * Respects `prefers-reduced-motion: reduce` and unobserves elements after reveal.
 */
export function useRevealOnScroll(
  containerRef: RefObject<HTMLElement | null>,
  depKey?: string,
) {
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return undefined;

    const elements = Array.from(root.querySelectorAll<HTMLElement>('.reveal-up'));
    if (elements.length === 0) return undefined;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion || typeof IntersectionObserver === 'undefined') {
      elements.forEach((el) => el.classList.add('is-revealed'));
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-revealed');
            observer.unobserve(entry.target);
          }
        }
      },
      {
        rootMargin: '0px 0px -8% 0px',
        threshold: 0.05,
      },
    );

    elements.forEach((el) => observer.observe(el));

    return () => {
      observer.disconnect();
    };
  }, [containerRef, depKey]);
}
