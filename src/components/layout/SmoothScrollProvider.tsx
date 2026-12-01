"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import Lenis from "lenis";

export function SmoothScrollProvider() {
  const lenisRef = useRef<Lenis | null>(null);
  const pathname = usePathname();

  useEffect(() => {
    // Honor accessibility: skip smooth scrolling if user prefers reduced motion
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mediaQuery.matches) return;

    const lenis = new Lenis({
      autoRaf: true,
      autoToggle: true,
      duration: 1.15, // 1150ms settling time harmonized with Ribbon focus duration
      easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      anchors: true,
      stopInertiaOnNavigate: true,
      prevent: (node: HTMLElement) => {
        return (
          node.hasAttribute?.("data-lenis-prevent") ||
          Boolean(node.closest?.("[data-lenis-prevent]"))
        );
      },
    });

    lenisRef.current = lenis;

    const handleReducedMotionChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        lenis.destroy();
        lenisRef.current = null;
      }
    };

    mediaQuery.addEventListener("change", handleReducedMotionChange);

    return () => {
      mediaQuery.removeEventListener("change", handleReducedMotionChange);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, []);

  // Recalculate dimensions on route transition
  useEffect(() => {
    if (lenisRef.current) {
      lenisRef.current.resize();
    }
  }, [pathname]);

  return null;
}
