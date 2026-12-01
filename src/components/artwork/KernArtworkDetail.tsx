"use client";

import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
  useMemo,
} from "react";
import Link from "next/link";
import { getStoragePublicUrl } from "@/lib/storage/urls";
import { getArtworkResponsiveImageSources } from "@/lib/storage/artwork-image-variants";
import type { PublicArtwork } from "@/lib/data/artworks";
import { PublicNavigationMenu } from "@/components/layout/PublicNavigationMenu";
import { getArtworkWindow } from "@/lib/gallery/artwork-layout";

interface KernArtworkDetailProps {
  initialArtwork: PublicArtwork;
  allArtworks: PublicArtwork[];
}

const DETAIL_ARTWORK_IMAGE_SIZES = "(min-width: 1280px) min(560px, 38vw), (min-width: 1024px) min(480px, 34vw), (min-width: 640px) min(400px, 54vw), min(320px, 76vw)";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

// ─── ARTWORK STACK THEME & ABSTRACT PATTERNS ─────────────────────────────────
// Each artwork has its own unique 3-layer identity:
// - Rear layer: solid dominant palette color.
// - Middle layer: tilted abstract card with complementary colors, textures & patterns.
// - Front layer: the actual artwork image preserving native aspect ratio.
import {
  type StackTheme,
  CATALOG_THEMES,
  getHarmoniousThemeForArtwork,
} from "@/lib/color/artwork-themes";

// Helper to convert HSL to Hex
function hslToHex(h: number, s: number, l: number): string {
  l /= 100;
  const a = (s * Math.min(l, 1 - l)) / 100;
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

// ─── DYNAMIC CLIENT-SIDE PALETTE EXTRACTION ──────────────────────────────────
// Samples pixels from an image element in 1ms to extract true dominant colors
function extractPaletteFromImage(img: HTMLImageElement): StackTheme | null {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, 32, 32);
    const data = ctx.getImageData(0, 0, 32, 32).data;

    let totalOpaquePixels = 0;
    let achromaticPixelCount = 0;
    let chromaticPixelCount = 0;

    const hueBins: { count: number; rSum: number; gSum: number; bSum: number }[] = Array.from(
      { length: 12 },
      () => ({ count: 0, rSum: 0, gSum: 0, bSum: 0 })
    );

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
      if (a < 128) continue; // transparent pixel
      totalOpaquePixels++;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const diff = max - min;

      // Check if pixel is neutral/achromatic (grayscale, black, white, gray)
      // Channels differ by <= 14 units out of 255
      if (diff <= 14) {
        achromaticPixelCount++;
        continue;
      }

      const l = (max + min) / 510;
      if (l < 0.10 || l > 0.92) {
        achromaticPixelCount++;
        continue;
      }

      const d = max - min;
      const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)) / 255;
      if (s < 0.14) {
        achromaticPixelCount++;
        continue;
      }

      // Valid chromatic pixel
      chromaticPixelCount++;
      let h = 0;
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;

      const binIdx = Math.floor((h * 360) / 30) % 12;
      const bin = hueBins[binIdx];
      bin.count += 1 + s;
      bin.rSum += r;
      bin.gSum += g;
      bin.bSum += b;
    }

    if (totalOpaquePixels === 0) return null;

    // ── MONOCHROME / BLACK & WHITE / GRAYSCALE DETECTION ─────────────────────
    // If >= 80% of pixels are achromatic OR chromatic count is negligible:
    // Pure Architectural Graphite & Silver Mist palette (NO PURPLE, NO OLIVE GREEN!)
    const neutralRatio = achromaticPixelCount / totalOpaquePixels;
    if (neutralRatio >= 0.80 || chromaticPixelCount < totalOpaquePixels * 0.08) {
      return {
        dominantColor: "#2A3036", // Charcoal Slate
        abstractBg: "linear-gradient(135deg, #131618 0%, #1E2226 50%, #0E1012 100%)", // Obsidian Deep Gradient
        patternType: "minimal",
        accentColor: "#C2CCD6", // Pearl Silver
        subtleLineColor: "rgba(194, 204, 214, 0.22)",
        plateTag: "MONOCHROME ARCHIVE · GRAPHITE STUDY",
        temperature: "neutral",
      };
    }

    let bestBin = hueBins[0];
    for (const b of hueBins) {
      if (b.count > bestBin.count) bestBin = b;
    }

    let dominantHex = "#3A4A59";
    let domHue = 210;
    let domSat = 50;

    if (bestBin.count > 0) {
      const avgR = Math.round(bestBin.rSum / bestBin.count);
      const avgG = Math.round(bestBin.gSum / bestBin.count);
      const avgB = Math.round(bestBin.bSum / bestBin.count);

      const max = Math.max(avgR, avgG, avgB) / 255;
      const min = Math.min(avgR, avgG, avgB) / 255;
      const l = (max + min) / 2;
      const d = max - min;
      const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
      let h = 0;
      if (max === avgR / 255) h = ((avgG - avgB) / 255 / d + (avgG < avgB ? 6 : 0)) / 6;
      else if (max === avgG / 255) h = ((avgB - avgR) / 255 / d + 2) / 6;
      else h = ((avgR - avgG) / 255 / d + 4) / 6;

      domHue = Math.round(h * 360);
      domSat = Math.round(Math.min(Math.max(s * 100, 36), 68));
      const targetL = Math.round(Math.min(Math.max(l * 100, 26), 42));
      dominantHex = hslToHex(domHue, domSat, targetL);
    } else {
      // Pure fallback to monochrome if no chromatic bin has points
      return {
        dominantColor: "#2A3036",
        abstractBg: "linear-gradient(135deg, #131618 0%, #1E2226 50%, #0E1012 100%)",
        patternType: "minimal",
        accentColor: "#C2CCD6",
        subtleLineColor: "rgba(194, 204, 214, 0.22)",
        plateTag: "MONOCHROME ARCHIVE · GRAPHITE STUDY",
        temperature: "neutral",
      };
    }

    const compHue = (domHue + 175) % 360;
    const abstractBg = `linear-gradient(135deg, hsl(${compHue}, 32%, 16%) 0%, hsl(${compHue}, 36%, 23%) 50%, hsl(${compHue}, 28%, 12%) 100%)`;
    const accentColor = `hsl(${domHue}, 75%, 72%)`;
    const subtleLineColor = `hsla(${compHue}, 55%, 75%, 0.24)`;

    let patternType: StackTheme["patternType"] = "topographic";
    if (domHue >= 190 && domHue <= 260) patternType = "geometric";
    else if (domHue >= 80 && domHue < 190) patternType = "botanical";
    else if (domHue >= 260 && domHue <= 330) patternType = "astrolabe";
    else if (domHue > 330 || domHue < 40) patternType = "filigree";
    else patternType = "horizon";

    return {
      dominantColor: dominantHex,
      abstractBg,
      patternType,
      accentColor,
      subtleLineColor,
      plateTag: "DYNAMIC CHROMATIC ARCHIVE",
      temperature: domHue >= 45 && domHue <= 135 ? "warm" : "cool",
    };
  } catch {
    return null;
  }
}

// ─── ABSTRACT CARD VECTOR PATTERN COMPONENT ──────────────────────────────────
// Renders vector linework specific to the artwork's conceptual theme.
function AbstractPlatePattern({ theme, itemNumber }: { theme: StackTheme; itemNumber: string }) {
  return (
    <div className="absolute inset-0 w-full h-full pointer-events-none select-none overflow-hidden">
      {/* Background Complementary Gradient */}
      <div className="absolute inset-0" style={{ background: theme.abstractBg }} />

      {/* Vector Linework tailored to pattern type */}
      <svg
        className="absolute inset-0 w-full h-full opacity-70"
        viewBox="0 0 400 500"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <radialGradient id="cardGlow" cx="50%" cy="40%" r="60%">
            <stop offset="0%" stopColor={theme.accentColor} stopOpacity="0.16" />
            <stop offset="100%" stopColor={theme.accentColor} stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width="400" height="500" fill="url(#cardGlow)" />

        {theme.patternType === "topographic" && (
          <g stroke={theme.subtleLineColor} strokeWidth="1.2">
            <path d="M-50,80 Q100,140 200,90 T450,110" />
            <path d="M-50,140 Q120,200 240,150 T450,170" />
            <path d="M-50,200 Q140,260 260,210 T450,230" />
            <path d="M-50,260 Q160,320 280,270 T450,290" />
            <path d="M-50,320 Q180,380 300,330 T450,350" />
            <path d="M-50,380 Q200,440 320,390 T450,410" />
            <circle cx="200" cy="180" r="90" stroke={theme.accentColor} strokeWidth="0.8" strokeDasharray="3 4" opacity="0.6" />
            <circle cx="200" cy="180" r="50" stroke={theme.accentColor} strokeWidth="1" opacity="0.8" />
          </g>
        )}

        {theme.patternType === "geometric" && (
          <g stroke={theme.subtleLineColor} strokeWidth="1.2">
            <line x1="0" y1="0" x2="400" y2="500" />
            <line x1="400" y1="0" x2="0" y2="500" />
            <polygon points="200,60 340,250 200,440 60,250" stroke={theme.accentColor} strokeWidth="1" opacity="0.6" />
            <polygon points="200,120 300,250 200,380 100,250" stroke={theme.accentColor} strokeWidth="0.8" strokeDasharray="4 4" opacity="0.8" />
            <line x1="200" y1="0" x2="200" y2="500" strokeDasharray="2 3" opacity="0.4" />
            <line x1="0" y1="250" x2="400" y2="250" strokeDasharray="2 3" opacity="0.4" />
          </g>
        )}

        {theme.patternType === "botanical" && (
          <g stroke={theme.subtleLineColor} strokeWidth="1.2">
            <path d="M200,480 C200,340 120,260 80,180 C50,120 70,60 120,40 C170,20 200,80 200,160 C200,80 230,20 280,40 C330,60 350,120 320,180 C280,260 200,340 200,480 Z" stroke={theme.accentColor} strokeWidth="1" opacity="0.75" />
            <path d="M200,450 C200,300 280,200 340,150" />
            <path d="M200,380 C200,250 120,160 60,120" />
            <path d="M200,300 C200,200 270,130 320,90" />
            <circle cx="200" cy="180" r="120" strokeDasharray="2 4" opacity="0.35" />
          </g>
        )}

        {theme.patternType === "astrolabe" && (
          <g stroke={theme.subtleLineColor} strokeWidth="1.2">
            <circle cx="200" cy="220" r="140" stroke={theme.accentColor} strokeWidth="1" opacity="0.6" />
            <circle cx="200" cy="220" r="100" strokeDasharray="3 4" opacity="0.5" />
            <circle cx="200" cy="220" r="60" stroke={theme.accentColor} strokeWidth="1.2" opacity="0.8" />
            <line x1="200" y1="40" x2="200" y2="400" opacity="0.5" />
            <line x1="20" y1="220" x2="380" y2="220" opacity="0.5" />
            <line x1="60" y1="80" x2="340" y2="360" strokeDasharray="2 4" opacity="0.35" />
            <line x1="60" y1="360" x2="340" y2="80" strokeDasharray="2 4" opacity="0.35" />
          </g>
        )}

        {theme.patternType === "filigree" && (
          <g stroke={theme.subtleLineColor} strokeWidth="1.2">
            <rect x="50" y="60" width="300" height="380" rx="150" stroke={theme.accentColor} strokeWidth="1" opacity="0.6" />
            <rect x="75" y="85" width="250" height="330" rx="125" strokeDasharray="4 4" opacity="0.4" />
            <circle cx="200" cy="250" r="70" stroke={theme.accentColor} strokeWidth="1" opacity="0.75" />
            <line x1="50" y1="250" x2="350" y2="250" strokeDasharray="2 3" opacity="0.4" />
          </g>
        )}

        {theme.patternType === "horizon" && (
          <g stroke={theme.subtleLineColor} strokeWidth="1.2">
            <line x1="0" y1="250" x2="400" y2="250" stroke={theme.accentColor} strokeWidth="1.5" opacity="0.8" />
            <path d="M0,210 Q200,160 400,210" opacity="0.6" />
            <path d="M0,170 Q200,100 400,170" opacity="0.4" />
            <path d="M0,290 Q200,340 400,290" opacity="0.6" />
            <path d="M0,330 Q200,400 400,330" opacity="0.4" />
            <circle cx="200" cy="210" r="45" stroke={theme.accentColor} strokeWidth="1" opacity="0.7" />
          </g>
        )}

        {theme.patternType === "minimal" && (
          <g stroke={theme.subtleLineColor} strokeWidth="1">
            <line x1="60" y1="0" x2="60" y2="500" strokeDasharray="3 4" opacity="0.4" />
            <line x1="340" y1="0" x2="340" y2="500" strokeDasharray="3 4" opacity="0.4" />
            <line x1="0" y1="120" x2="400" y2="120" strokeDasharray="3 4" opacity="0.4" />
            <line x1="0" y1="380" x2="400" y2="380" strokeDasharray="3 4" opacity="0.4" />
            <rect x="100" y="160" width="200" height="180" stroke={theme.accentColor} strokeWidth="1" opacity="0.7" />
            <circle cx="200" cy="250" r="50" strokeDasharray="2 3" opacity="0.5" />
          </g>
        )}
      </svg>

      {/* Archival Museum Monograph Framing */}
      <div className="absolute inset-[10px] border border-white/10 rounded-2xs pointer-events-none flex flex-col justify-between p-3.5">
        <div className="flex items-center justify-between text-[9px] font-mono tracking-[0.2em] uppercase text-white/50">
          <span>PLATE № {itemNumber}</span>
          <span>SERIES MONOGRAPH</span>
        </div>
        <div className="flex items-center justify-between text-[8px] font-mono tracking-[0.18em] uppercase text-white/40">
          <span>{theme.plateTag}</span>
          <span className="w-1.5 h-1.5 rounded-full bg-white/40" />
        </div>
      </div>
    </div>
  );
}

// ─── DOCK PAINTERLY BRUSHLINE SILHOUETTES ────────────────────────────────────
function hashArtworkSeed(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

const BRUSH_STROKE_SHAPES: readonly {
  stroke: string;
  flecks: string;
  accentStreak: string;
}[] = [
  {
    // 0: Broad diagonal flat-bristle impasto swipe (ragged bristle ends + dry-brush slits)
    stroke:
      "M14,34 L6,38 L15,39 L4,45 L18,43 L11,49 L25,45 L33,47 L78,31 L91,27 L80,25 L95,19 L82,19 L90,13 L74,16 L82,9 L68,13 L20,25 L8,29 L17,31 Z M32,27 C46,23 60,19 72,17 C60,21 46,24 32,27 Z M26,38 C40,34 55,30 68,27 C55,31 41,35 26,38 Z",
    flecks:
      "M3,32 L7,31 L6,33 Z M92,11 L96,10 L94,13 Z M84,32 L89,30 L87,33 Z M16,49 L21,48 L19,50 Z",
    accentStreak:
      "M24,31 C40,26 57,21 73,19 C58,23 41,28 24,31 Z",
  },
  {
    // 1: Horizontal dry-brush bar with serrated bristle teeth
    stroke:
      "M12,17 L3,19 L13,22 L5,25 L15,27 L4,31 L14,33 L7,37 L19,38 L81,38 L94,35 L83,32 L96,29 L85,26 L93,22 L82,20 L90,16 L77,16 L18,16 Z M24,22 C44,21 63,21 78,22 C63,23 44,23 24,22 Z M28,33 C47,32 64,32 76,33 C64,34 47,34 28,33 Z",
    flecks:
      "M2,28 L6,27 L5,29 Z M94,25 L98,24 L97,26 Z M86,14 L91,13 L89,15 Z M10,41 L15,40 L13,42 Z",
    accentStreak:
      "M22,27 C42,26 62,26 78,27 C61,28 42,28 22,27 Z",
  },
  {
    // 2: Sweeping calligraphic arch brushline with split bristle tail
    stroke:
      "M8,39 L2,43 L14,42 L7,47 L22,43 C37,31 55,25 75,27 L89,29 L78,24 L94,23 L81,19 L91,14 L75,16 L81,10 L65,14 C44,14 27,22 14,34 L4,37 Z M26,33 C41,23 57,19 72,20 C57,21 41,25 26,33 Z",
    flecks:
      "M93,18 L97,17 L95,20 Z M18,46 L23,44 L21,47 Z M12,27 L17,24 L15,28 Z",
    accentStreak:
      "M22,36 C38,24 56,19 73,21 C57,22 39,27 22,36 Z",
  },
  {
    // 3: Heavy grungy splash brush stroke (wide angled bristle block)
    stroke:
      "M19,38 L10,43 L22,43 L15,49 L29,46 L25,51 L41,45 L75,34 L88,31 L77,28 L93,23 L81,21 L90,15 L76,16 L83,9 L67,13 L71,6 L56,12 L25,21 L12,24 L21,28 L9,32 Z M34,26 C49,21 63,18 74,16 C63,20 49,23 34,26 Z M30,39 C46,35 61,30 74,26 C61,32 46,36 30,39 Z",
    flecks:
      "M6,37 L11,36 L9,39 Z M89,11 L94,9 L92,13 Z M84,35 L89,33 L87,36 Z M20,16 L26,14 L24,18 Z",
    accentStreak:
      "M26,32 C44,27 61,22 76,19 C62,24 44,29 26,32 Z",
  },
  {
    // 4: Sharp stiff-bristle horizontal smear with long dry tails
    stroke:
      "M16,22 L4,24 L14,27 L2,30 L17,31 L8,35 L23,35 L77,35 L92,33 L80,30 L96,27 L82,25 L90,21 L74,21 L22,20 Z M28,25 C46,24 62,24 75,25 C62,26 46,26 28,25 Z",
    flecks:
      "M95,22 L99,22 L97,24 Z M1,27 L5,26 L4,28 Z M83,38 L89,37 L87,39 Z M12,18 L18,17 L16,19 Z",
    accentStreak:
      "M23,29 C42,28 60,28 77,29 C60,30 42,30 23,29 Z",
  },
  {
    // 5: Double-stroke cross brushline with feathery fringes
    stroke:
      "M14,22 L5,21 L14,26 L4,29 L17,31 L9,36 L25,35 L39,40 L76,37 L90,38 L80,33 L94,31 L82,27 L91,22 L76,22 L83,16 L66,18 L28,17 L11,15 L18,19 Z M30,24 C47,23 62,23 75,25 C62,25 47,25 30,24 Z M28,33 C45,33 61,32 74,31 C61,34 45,34 28,33 Z",
    flecks:
      "M88,15 L93,14 L91,17 Z M7,39 L12,38 L10,41 Z M93,27 L97,27 L95,29 Z",
    accentStreak:
      "M25,28 C43,27 60,27 76,28 C60,29 43,29 25,28 Z",
  },
  {
    // 6: Tapered dry-brush whip stroke
    stroke:
      "M10,33 L3,36 L14,37 L7,41 L22,39 C40,35 58,31 76,29 L93,28 L81,25 L96,21 L81,20 L89,15 L71,18 C52,20 34,24 18,28 L6,30 Z M26,33 C44,29 61,26 75,24 C61,27 44,31 26,33 Z",
    flecks:
      "M91,12 L96,11 L94,14 Z M2,40 L6,39 L5,41 Z M78,33 L84,32 L82,34 Z",
    accentStreak:
      "M22,31 C41,26 60,23 77,22 C60,25 41,28 22,31 Z",
  },
  {
    // 7: Short thick painterly bristle block (chisel brush)
    stroke:
      "M20,16 L10,18 L19,21 L8,25 L19,28 L10,33 L21,35 L15,40 L29,39 L72,39 L84,37 L75,33 L88,29 L76,26 L86,21 L74,19 L82,14 L67,15 L25,15 Z M31,22 C46,21 60,21 71,22 C60,23 46,23 31,22 Z M29,33 C45,32 59,32 70,33 C59,34 45,34 29,33 Z",
    flecks:
      "M14,13 L19,12 L17,15 Z M86,34 L91,33 L89,36 Z M7,29 L11,28 L10,30 Z M86,16 L90,15 L89,18 Z",
    accentStreak:
      "M27,27 C43,26 59,26 72,27 C59,28 43,28 27,27 Z",
  },
];

function BrushlineMark({
  artworkKey,
  dominantColor,
  accentColor,
  isSelected,
}: {
  artworkKey: string;
  dominantColor: string;
  accentColor: string;
  isSelected: boolean;
}) {
  const hash = hashArtworkSeed(artworkKey);
  const shape = BRUSH_STROKE_SHAPES[hash % BRUSH_STROKE_SHAPES.length];
  const tiltDeg = ((hash >> 4) % 13) - 6; // -6deg .. +6deg painterly angle

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 56"
      className="w-full h-full pointer-events-none overflow-visible"
      style={{
        transform: `rotate(${tiltDeg}deg)`,
        filter: isSelected
          ? "drop-shadow(0 5px 10px rgba(28, 25, 23, 0.22))"
          : "drop-shadow(0 2px 3px rgba(28, 25, 23, 0.12))",
      }}
    >
      <path d={shape.stroke} fill={dominantColor} fillRule="evenodd" />
      <path d={shape.flecks} fill={dominantColor} opacity={0.85} />
      <path
        d={shape.accentStreak}
        fill={accentColor}
        opacity={isSelected ? 0.34 : 0.18}
      />
    </svg>
  );
}

// ─── CARD THROW ANIMATION STATE MACHINE ──────────────────────────────────────
// "idle"         → cards resting at nominal angles: Rear (+6°), Mid (-10°), Front (0°)
// "throwing-out" → all 3 cards fly offscreen in staggered trajectory (Layer 3 finishes last)
// "throwing-in"  → new cards fly in from opposite side with spring overshoot settling into place
type AnimPhase = "idle" | "throwing-out" | "throwing-in";

export function KernArtworkDetail({
  initialArtwork,
  allArtworks,
}: KernArtworkDetailProps) {
  const [currentArtwork, setCurrentArtwork] = useState<PublicArtwork>(initialArtwork);
  const [dockTargetId, setDockTargetId] = useState<string | null>(null);
  const [hoveredDockItem, setHoveredDockItem] = useState<{
    id: string;
    num: string;
    title: string;
  } | null>(null);
  const [animPhase, setAnimPhase] = useState<AnimPhase>("idle");
  const [direction, setDirection] = useState<"forward" | "backward">("forward");
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [dynamicThemes, setDynamicThemes] = useState<Record<string, StackTheme>>({});

  // Detect prefers-reduced-motion safely without triggering cascading render lint rules
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  const pendingArtworkRef = useRef<PublicArtwork | null>(null);
  const frontCardRef = useRef<HTMLDivElement>(null);
  const dockItemsRef = useRef(new Map<string, HTMLButtonElement>());
  const previousDockRectsRef = useRef<Map<string, { left: number; offset: number }> | null>(null);
  const wheelCooldownRef = useRef(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  const currentIndex = allArtworks.findIndex((a) => a.id === currentArtwork.id);
  const activeIndex = currentIndex >= 0 ? currentIndex : 0;
  const dockActiveId = dockTargetId ?? currentArtwork.id;
  const dockActiveIndex = Math.max(0, allArtworks.findIndex((a) => a.id === dockActiveId));
  const totalCount = allArtworks.length;
  const itemNumber = String(activeIndex + 1).padStart(2, "0");
  const totalFormatted = String(totalCount).padStart(2, "0");
  const dockWindow = useMemo(
    () => getArtworkWindow(totalCount, dockActiveIndex, 15),
    [totalCount, dockActiveIndex]
  );

  const imageUrl = getStoragePublicUrl(currentArtwork.public_image_path);
  const isImageFailed = failedImages[currentArtwork.id];
  const currentResponsiveSources = getArtworkResponsiveImageSources(
    currentArtwork.public_image_path,
    currentArtwork.image_width ?? 1600,
    currentArtwork.image_height ?? 1200,
  );

  // Artwork-specific stack theme for the currently active artwork
  const currentTheme = useMemo(
    () => getHarmoniousThemeForArtwork(currentArtwork, dynamicThemes),
    [currentArtwork, dynamicThemes]
  );

  const handleImageError = (id: string) => {
    setFailedImages((prev) => ({ ...prev, [id]: true }));
  };

  // Preload only the browser-selected responsive variant for adjacent artworks.
  // This preserves card-throw continuity without forcing full-resolution files on small screens.
  useEffect(() => {
    if (totalCount <= 1) return;
    const adjacent = [
      allArtworks[(activeIndex + 1) % totalCount],
      allArtworks[(activeIndex - 1 + totalCount) % totalCount],
    ];

    adjacent.forEach((artwork) => {
      if (!artwork?.public_image_path) return;
      const sources = getArtworkResponsiveImageSources(
        artwork.public_image_path,
        artwork.image_width ?? 1600,
        artwork.image_height ?? 1200,
      );
      if (!sources.src) return;

      const image = new window.Image();
      if (sources.srcSet) image.srcset = sources.srcSet;
      image.sizes = DETAIL_ARTWORK_IMAGE_SIZES;
      image.fetchPriority = "low";
      image.decoding = "async";
      image.src = sources.src;
    });
  }, [activeIndex, allArtworks, totalCount]);

  // ─── CARD THROW NAVIGATION CONTROLLER ──────────────────────────────────────
  // Navigation is disabled during active transitions to prevent inconsistent artwork states.
  const isNavDisabled = animPhase !== "idle";

  const triggerCardThrow = useCallback(
    (targetArtwork: PublicArtwork, dir: "forward" | "backward") => {
      if (isNavDisabled || targetArtwork.id === currentArtwork.id) return;

      if (!reducedMotion) {
        const previousRects = new Map<string, { left: number; offset: number }>();
        dockItemsRef.current.forEach((element, id) => {
          element.getAnimations().forEach((anim) => anim.cancel());
          const rect = element.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            previousRects.set(id, {
              left: rect.left,
              offset: Number(element.dataset.dockOffset ?? "0"),
            });
          }
        });
        previousDockRectsRef.current = previousRects;
      } else {
        previousDockRectsRef.current = null;
      }

      pendingArtworkRef.current = targetArtwork;
      setDockTargetId(targetArtwork.id);
      setHoveredDockItem(null);
      setDirection(dir);
      setAnimPhase("throwing-out");
    },
    [isNavDisabled, currentArtwork.id, reducedMotion]
  );

  useIsomorphicLayoutEffect(() => {
    const previousRects = previousDockRectsRef.current;
    if (!previousRects) return;
    previousDockRectsRef.current = null;

    if (reducedMotion) return;

    const easing = "cubic-bezier(0.4, 0, 0.2, 1)";
    const duration = 580;

    dockItemsRef.current.forEach((element, id) => {
      const last = element.getBoundingClientRect();
      if (last.width <= 0 || last.height <= 0) return;

      const first = previousRects.get(id);
      const currentOffset = Number(element.dataset.dockOffset ?? "0");
      const crossedLoopSeam = first
        ? direction === "forward"
          ? currentOffset > first.offset
          : currentOffset < first.offset
        : true;

      if (first && !crossedLoopSeam) {
        const dx = first.left - last.left;
        if (Math.abs(dx) < 0.5) return;

        const anim = element.animate(
          [
            { transform: `translate3d(${dx}px, 0, 0)` },
            { transform: "translate3d(0, 0, 0)" },
          ],
          { duration, easing, fill: "both" }
        );
        anim.onfinish = () => anim.cancel();
      } else {
        const slotStep = last.width || 96;
        const entryX = direction === "forward" ? slotStep : -slotStep;
        const targetOpacity = Number(window.getComputedStyle(element).opacity) || 1;
        const anim = element.animate(
          [
            { transform: `translate3d(${entryX}px, 0, 0)`, opacity: 0 },
            { transform: "translate3d(0, 0, 0)", opacity: targetOpacity },
          ],
          { duration, easing, fill: "both" }
        );
        anim.onfinish = () => anim.cancel();
      }
    });
  }, [dockActiveIndex, direction, reducedMotion]);

  const handleNext = useCallback(() => {
    if (totalCount <= 1 || isNavDisabled) return;
    const nextIdx = (activeIndex + 1) % totalCount;
    triggerCardThrow(allArtworks[nextIdx], "forward");
  }, [activeIndex, allArtworks, totalCount, isNavDisabled, triggerCardThrow]);

  const handlePrev = useCallback(() => {
    if (totalCount <= 1 || isNavDisabled) return;
    const prevIdx = (activeIndex - 1 + totalCount) % totalCount;
    triggerCardThrow(allArtworks[prevIdx], "backward");
  }, [activeIndex, allArtworks, totalCount, isNavDisabled, triggerCardThrow]);

  // ─── ANIMATION SYNCHRONIZATION WITH onAnimationEnd ─────────────────────────
  // Front card (Layer 3) finishes last in both exit and enter phases.
  // Transitions are strictly triggered upon animation completion, NOT hardcoded timeouts.
  const handleFrontCardAnimationEnd = useCallback(
    (e: React.AnimationEvent) => {
      // Ensure the event originated on the front card itself
      if (e.target !== frontCardRef.current) return;

      if (animPhase === "throwing-out") {
        // Outgoing phase complete: swap data and immediately start throwing-in
        if (pendingArtworkRef.current) {
          setCurrentArtwork(pendingArtworkRef.current);
          window.history.pushState(null, "", `/artworks/${pendingArtworkRef.current.slug}`);
          pendingArtworkRef.current = null;
        }
        setDockTargetId(null);
        setAnimPhase("throwing-in");
      } else if (animPhase === "throwing-in") {
        // Incoming phase complete: cards have settled into resting formation
        setAnimPhase("idle");
      }
    },
    [animPhase]
  );

  // Safety fallback in case browser tab is backgrounded and animation events are throttled
  useEffect(() => {
    if (animPhase === "idle") return;
    const maxSafetyDuration = reducedMotion ? 350 : 1250;
    const timer = setTimeout(() => {
      if (animPhase === "throwing-out") {
        if (pendingArtworkRef.current) {
          setCurrentArtwork(pendingArtworkRef.current);
          window.history.pushState(null, "", `/artworks/${pendingArtworkRef.current.slug}`);
          pendingArtworkRef.current = null;
        }
        setDockTargetId(null);
        setAnimPhase("throwing-in");
      } else if (animPhase === "throwing-in") {
        setAnimPhase("idle");
      }
    }, maxSafetyDuration);

    return () => clearTimeout(timer);
  }, [animPhase, reducedMotion]);

  // Wheel → next/prev (locked during transition)
  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      if (isLightboxOpen || isNavDisabled || wheelCooldownRef.current) return;
      if (Math.abs(e.deltaY) > 25 || Math.abs(e.deltaX) > 25) {
        if (e.deltaY > 0 || e.deltaX > 0) handleNext();
        else handlePrev();
        wheelCooldownRef.current = true;
        setTimeout(() => { wheelCooldownRef.current = false; }, 850);
      }
    },
    [handleNext, handlePrev, isLightboxOpen, isNavDisabled]
  );

  // Keyboard navigation (Arrow keys locked during transition)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || isNavDisabled) return;
      const tag = document.activeElement?.tagName.toLowerCase();
      if (tag === "input" || tag === "textarea") return;
      if (e.key === "Escape" && isLightboxOpen) setIsLightboxOpen(false);
      else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        handleNext();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        handlePrev();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleNext, handlePrev, isLightboxOpen, isNavDisabled]);

  // Lock body scroll when lightbox is open
  useEffect(() => {
    document.body.style.overflow = isLightboxOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [isLightboxOpen]);

  const publishedYear = currentArtwork.published_at
    ? new Date(currentArtwork.published_at).getFullYear()
    : "2026";

  // ─── DYNAMIC ANIMATION CLASSNAMES & STYLES PER LAYER ──────────────────────
  // Forward: Throws left, enters from right.
  // Backward: Throws right, enters from left.
  const isFwd = direction === "forward";

  const getLayer1Animation = () => {
    if (reducedMotion) {
      if (animPhase === "throwing-out") return "throw-fade-out 220ms ease both";
      if (animPhase === "throwing-in") return "throw-fade-in 260ms ease both";
      return "none";
    }
    if (animPhase === "throwing-out") {
      return isFwd
        ? "throw-out-rear-fwd 480ms cubic-bezier(0.4, 0, 0.2, 1) 0ms both"
        : "throw-out-rear-bwd 480ms cubic-bezier(0.4, 0, 0.2, 1) 0ms both";
    }
    if (animPhase === "throwing-in") {
      return isFwd
        ? "throw-in-rear-fwd 680ms cubic-bezier(0.22, 1, 0.36, 1) 0ms both"
        : "throw-in-rear-bwd 680ms cubic-bezier(0.22, 1, 0.36, 1) 0ms both";
    }
    return "none";
  };

  const getLayer2Animation = () => {
    if (reducedMotion) {
      if (animPhase === "throwing-out") return "throw-fade-out 220ms ease both";
      if (animPhase === "throwing-in") return "throw-fade-in 260ms ease both";
      return "none";
    }
    if (animPhase === "throwing-out") {
      return isFwd
        ? "throw-out-mid-fwd 520ms cubic-bezier(0.4, 0, 0.2, 1) 40ms both"
        : "throw-out-mid-bwd 520ms cubic-bezier(0.4, 0, 0.2, 1) 40ms both";
    }
    if (animPhase === "throwing-in") {
      return isFwd
        ? "throw-in-mid-fwd 740ms cubic-bezier(0.22, 1, 0.36, 1) 50ms both"
        : "throw-in-mid-bwd 740ms cubic-bezier(0.22, 1, 0.36, 1) 50ms both";
    }
    return "none";
  };

  const getLayer3Animation = () => {
    if (reducedMotion) {
      if (animPhase === "throwing-out") return "throw-fade-out 240ms ease both";
      if (animPhase === "throwing-in") return "throw-fade-in 280ms ease both";
      return "none";
    }
    if (animPhase === "throwing-out") {
      return isFwd
        ? "throw-out-front-fwd 560ms cubic-bezier(0.4, 0, 0.2, 1) 80ms both"
        : "throw-out-front-bwd 560ms cubic-bezier(0.4, 0, 0.2, 1) 80ms both";
    }
    if (animPhase === "throwing-in") {
      return isFwd
        ? "throw-in-front-fwd 820ms cubic-bezier(0.22, 1, 0.36, 1) 90ms both"
        : "throw-in-front-bwd 820ms cubic-bezier(0.22, 1, 0.36, 1) 90ms both";
    }
    return "none";
  };

  // Synchronized metadata reveal style
  const metaStyle: React.CSSProperties = (() => {
    if (reducedMotion) {
      return {
        opacity: animPhase === "throwing-out" ? 0 : 1,
        transition: "opacity 200ms ease",
      };
    }
    if (animPhase === "throwing-out") {
      return {
        opacity: 0,
        transform: "translateY(6px)",
        transition: "opacity 240ms cubic-bezier(0.4, 0, 0.2, 1), transform 240ms cubic-bezier(0.4, 0, 0.2, 1)",
      };
    }
    if (animPhase === "throwing-in") {
      return {
        animation: "kern-meta-reveal 440ms cubic-bezier(0.22, 1, 0.36, 1) 120ms both",
      };
    }
    return {
      opacity: 1,
      transform: "translateY(0)",
    };
  })();

  return (
    <>
      {/* ── CARD THROW KEYFRAMES INLINE DECLARATIONS ── */}
      <style>{`
        /* Reduced Motion Fallback */
        @keyframes throw-fade-out {
          0%   { opacity: 1; }
          100% { opacity: 0; }
        }
        @keyframes throw-fade-in {
          0%   { opacity: 0; }
          100% { opacity: 1; }
        }

        /* ── FORWARD: Outgoing cards glided LEFT ── */
        @keyframes throw-out-rear-fwd {
          0%   { transform: rotate(6deg) scale(1.01); opacity: 1; }
          100% { transform: translate3d(-70vw, -8px, 0) rotate(-12deg) scale(0.95); opacity: 0; }
        }
        @keyframes throw-out-mid-fwd {
          0%   { transform: rotate(-10deg) scale(1.02); opacity: 1; }
          100% { transform: translate3d(-74vw, 12px, 0) rotate(-16deg) scale(0.95); opacity: 0; }
        }
        @keyframes throw-out-front-fwd {
          0%   { transform: rotate(0deg) scale(1); opacity: 1; }
          100% { transform: translate3d(-78vw, 6px, 0) rotate(-8deg) scale(0.96); opacity: 0; }
        }

        /* ── FORWARD: Incoming cards entered from RIGHT with graceful deceleration ── */
        @keyframes throw-in-rear-fwd {
          0%   { transform: translate3d(70vw, 12px, 0) rotate(14deg) scale(0.95); opacity: 0; }
          100% { transform: rotate(6deg) scale(1.01); opacity: 1; }
        }
        @keyframes throw-in-mid-fwd {
          0%   { transform: translate3d(74vw, -10px, 0) rotate(10deg) scale(0.95); opacity: 0; }
          100% { transform: rotate(-10deg) scale(1.02); opacity: 1; }
        }
        @keyframes throw-in-front-fwd {
          0%   { transform: translate3d(78vw, -6px, 0) rotate(6deg) scale(0.96); opacity: 0; }
          100% { transform: rotate(0deg) scale(1); opacity: 1; }
        }

        /* ── BACKWARD: Outgoing cards glided RIGHT ── */
        @keyframes throw-out-rear-bwd {
          0%   { transform: rotate(6deg) scale(1.01); opacity: 1; }
          100% { transform: translate3d(70vw, -8px, 0) rotate(14deg) scale(0.95); opacity: 0; }
        }
        @keyframes throw-out-mid-bwd {
          0%   { transform: rotate(-10deg) scale(1.02); opacity: 1; }
          100% { transform: translate3d(74vw, 12px, 0) rotate(12deg) scale(0.95); opacity: 0; }
        }
        @keyframes throw-out-front-bwd {
          0%   { transform: rotate(0deg) scale(1); opacity: 1; }
          100% { transform: translate3d(78vw, 6px, 0) rotate(8deg) scale(0.96); opacity: 0; }
        }

        /* ── BACKWARD: Incoming cards entered from LEFT with graceful deceleration ── */
        @keyframes throw-in-rear-bwd {
          0%   { transform: translate3d(-70vw, 12px, 0) rotate(-12deg) scale(0.95); opacity: 0; }
          100% { transform: rotate(6deg) scale(1.01); opacity: 1; }
        }
        @keyframes throw-in-mid-bwd {
          0%   { transform: translate3d(-74vw, -10px, 0) rotate(-16deg) scale(0.95); opacity: 0; }
          100% { transform: rotate(-10deg) scale(1.02); opacity: 1; }
        }
        @keyframes throw-in-front-bwd {
          0%   { transform: translate3d(-78vw, -6px, 0) rotate(-6deg) scale(0.96); opacity: 0; }
          100% { transform: rotate(0deg) scale(1); opacity: 1; }
        }

        /* ── Metadata reveal ── */
        @keyframes kern-meta-reveal {
          0%   { opacity: 0; transform: translateY(8px); }
          100% { opacity: 1; transform: translateY(0); }
        }
      `}</style>

      {/* Main Exhibition Shell with horizontal overflow clipped to protect mobile/desktop */}
      <div
        data-lenis-prevent
        onWheel={handleWheel}
        className="relative w-full min-h-screen lg:h-screen lg:max-h-screen flex flex-col bg-paper text-ink select-none overflow-x-hidden overflow-y-auto lg:overflow-hidden"
      >
        {/* ─── 1. Shared hamburger navigation ─── */}
        <header className="relative z-[101] w-full shrink-0 px-6 sm:px-10 lg:px-14 pt-5 sm:pt-7 pb-2 flex items-center justify-end">
          <PublicNavigationMenu
            commissionHref={"/commission?ref=" + encodeURIComponent(currentArtwork.slug)}
            buttonClassName="text-ink hover:text-accent"
          />
        </header>

        {/* ─── 2. Main Three-Column Exhibition Stage ─── */}
        <main className="flex-1 min-h-0 w-full flex flex-col justify-center lg:grid lg:grid-cols-[1fr_auto_1fr] px-6 sm:px-10 lg:px-14 py-6 lg:py-0 gap-5 lg:gap-8 xl:gap-12 items-center lg:items-stretch overflow-x-clip">

          {/* ── MOBILE: Title shown at top ── */}
          <div className="lg:hidden w-full text-center">
            <h1
              className="font-artwork-title text-2xl sm:text-4xl text-ink font-normal tracking-tight leading-tight"
              style={metaStyle}
            >
              {currentArtwork.title}
            </h1>
          </div>

          {/* ══ LEFT COLUMN: Karyora Editorial Wordmark ══ */}
          <div className="hidden lg:flex flex-col items-start justify-center pl-0">
            <span
              className="font-brand text-5xl xl:text-7xl text-ink font-normal tracking-tight leading-none select-none pointer-events-none"
              aria-hidden="true"
            >
              Karyora
            </span>
          </div>

          {/* ══ CENTER COLUMN: Triple-Card Stack with Physical Throw Motion ══ */}
          <div className="flex items-center justify-center lg:py-6 relative z-10 overflow-visible">
            <div className="relative group inline-flex items-center justify-center">

              {/* ── LAYER 1 (Rear): Solid dominant palette card ── */}
              <div
                aria-hidden="true"
                className="absolute pointer-events-none select-none rounded-xs will-change-transform"
                style={{
                  top: "6px",
                  bottom: "-24px",
                  left: "-22px",
                  right: "-10px",
                  zIndex: 0,
                  transform: "rotate(6deg) scale(1.01)",
                  backgroundColor: currentTheme.dominantColor,
                  border: "1px solid rgba(0,0,0,0.08)",
                  boxShadow: "0 4px 16px rgba(0,0,0,0.10)",
                  animation: getLayer1Animation(),
                  transition: animPhase === "idle" ? "background-color 340ms cubic-bezier(0.4, 0, 0.2, 1)" : "none",
                }}
              />

              {/* ── LAYER 2 (Middle): Tilted abstract card with complementary graphics ── */}
              <div
                aria-hidden="true"
                className="absolute pointer-events-none select-none rounded-xs overflow-hidden will-change-transform"
                style={{
                  top: "0px",
                  bottom: "-16px",
                  left: "-12px",
                  right: "-12px",
                  zIndex: 1,
                  transform: "rotate(-10deg) scale(1.02)",
                  boxShadow: "0 6px 24px rgba(0,0,0,0.12)",
                  border: "1px solid rgba(0,0,0,0.10)",
                  animation: getLayer2Animation(),
                }}
              >
                <AbstractPlatePattern theme={currentTheme} itemNumber={itemNumber} />
              </div>

              {/* ── LAYER 3 (Front): Hero artwork card ── */}
              <div
                ref={frontCardRef}
                onAnimationEnd={handleFrontCardAnimationEnd}
                onClick={() => {
                  if (!isNavDisabled) setIsLightboxOpen(true);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (isNavDisabled) return;
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setIsLightboxOpen(true);
                  }
                }}
                aria-label={`View full resolution: ${currentArtwork.title}`}
                className={`
                  relative bg-white border border-[#E0D9D0] rounded-xs
                  p-3 sm:p-4 cursor-zoom-in will-change-transform
                  shadow-[0_24px_50px_rgba(0,0,0,0.18),0_8px_20px_rgba(0,0,0,0.09)]
                  group-hover:shadow-[0_32px_60px_rgba(0,0,0,0.24),0_10px_24px_rgba(0,0,0,0.11)]
                  group-hover:scale-[1.012]
                  transition-[box-shadow,transform] duration-300 ease-[cubic-bezier(0.2,0.78,0.22,1)]
                `}
                style={{
                  zIndex: 2,
                  animation: getLayer3Animation(),
                }}
              >
                <div className="relative flex items-center justify-center">
                  {imageUrl && !isImageFailed ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={currentArtwork.id}
                      src={currentResponsiveSources.src ?? imageUrl}
                      srcSet={currentResponsiveSources.srcSet}
                      sizes={DETAIL_ARTWORK_IMAGE_SIZES}
                      width={currentArtwork.image_width ?? 1600}
                      height={currentArtwork.image_height ?? 1200}
                      loading="eager"
                      fetchPriority="high"
                      decoding="async"
                      alt={currentArtwork.alt_text || currentArtwork.title}
                      crossOrigin="anonymous"
                      onLoad={(e) => {
                        const slugKey = currentArtwork.slug?.toLowerCase().trim();
                        const hasPersistedOrCurated = currentArtwork.palette_metadata || (slugKey && CATALOG_THEMES[slugKey]);
                        if (!hasPersistedOrCurated && !dynamicThemes[currentArtwork.id]) {
                          const extracted = extractPaletteFromImage(e.currentTarget);
                          if (extracted) {
                            setDynamicThemes((prev) => ({ ...prev, [currentArtwork.id]: extracted }));
                          }
                        }
                      }}
                      onError={() => handleImageError(currentArtwork.id)}
                      className="block max-h-[42vh] sm:max-h-[46vh] lg:max-h-[48vh] xl:max-h-[52vh] max-w-[min(320px,76vw)] sm:max-w-[min(400px,54vw)] lg:max-w-[min(480px,34vw)] xl:max-w-[min(560px,38vw)] w-auto h-auto object-contain select-none"
                    />
                  ) : (
                    <div className="w-[260px] h-[360px] bg-gradient-to-b from-surface-muted via-paper to-sand/30 flex flex-col items-center justify-center p-6 text-center select-none">
                      <div className="w-12 h-12 rounded-full border border-accent/40 bg-accent-soft/30 flex items-center justify-center mb-3 text-accent font-sans text-lg font-semibold">
                        {itemNumber}
                      </div>
                      <span className="font-artwork-title text-lg text-ink font-normal max-w-[200px]">
                        {currentArtwork.title}
                      </span>
                    </div>
                  )}

                  {/* Index badge */}
                  <div className="absolute top-2 left-2 px-2 py-0.5 bg-paper/95 backdrop-blur-xs text-[10px] font-mono text-ink tracking-wider border border-border/80 rounded-2xs font-semibold shadow-2xs pointer-events-none">
                    № {itemNumber}
                  </div>

                  {/* Zoom hint (hover only) */}
                  <div className="absolute bottom-2 right-2 px-2.5 py-1 bg-ink/80 text-white backdrop-blur-xs text-[10px] font-mono tracking-wider rounded-2xs opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none flex items-center gap-1.5 shadow-sm">
                    <span>Zoom</span>
                    <span aria-hidden="true">⤢</span>
                  </div>
                </div>
              </div>

            </div>
          </div>

          {/* ══ RIGHT COLUMN: Artwork Metadata & Actions ══ */}
          <div className="hidden lg:flex flex-col items-end justify-center pr-0 gap-4">
            <div
              className="flex flex-col items-end gap-3 text-right"
              style={metaStyle}
            >
              {/* Artwork title */}
              <h1 className="font-artwork-title text-3xl xl:text-4xl text-ink font-normal leading-tight tracking-tight">
                {currentArtwork.title}
              </h1>

              {/* Index counter */}
              <p className="text-[11px] font-mono text-text-muted tracking-[0.18em] uppercase">
                <span className="text-accent font-semibold">No. {itemNumber}</span>
                <span className="text-border-strong mx-1.5">·</span>
                <span>{totalFormatted}</span>
              </p>

              {/* Year · Category · Medium */}
              <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-text-muted leading-relaxed">
                {publishedYear}
                {" · "}
                <span className="text-ink-soft">
                  {currentArtwork.category.replace(/-/g, " ")}
                </span>
                {" · "}
                {currentArtwork.medium.replace(/-/g, " ")}
              </p>

              {/* Description */}
              {currentArtwork.description ? (
                <p className="font-handwritten text-lg xl:text-xl font-medium text-ink-soft leading-snug line-clamp-4 max-w-[260px] xl:max-w-[300px]">
                  {currentArtwork.description}
                </p>
              ) : null}

              {/* Commission CTA */}
              <Link
                href={`/commission?ref=${encodeURIComponent(currentArtwork.slug)}`}
                className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.2em] font-semibold text-accent hover:text-accent-hover transition-colors group/link"
              >
                <span>Commission Similar</span>
                <span aria-hidden="true" className="transition-transform group-hover/link:translate-x-1">→</span>
              </Link>
            </div>
          </div>

          {/* ── MOBILE: Metadata shown below the card ── */}
          <div className="lg:hidden w-full text-center relative z-10">
            <div
              className="flex flex-col items-center gap-2.5"
              style={metaStyle}
            >
              <p className="text-[10px] font-mono uppercase tracking-wider text-text-muted">
                <span className="text-accent font-semibold">No. {itemNumber} of {totalFormatted}</span>
                {" · "}
                <span>{currentArtwork.category.replace(/-/g, " ")}</span>
              </p>
              {currentArtwork.description && (
                <p className="font-handwritten text-base sm:text-lg font-medium text-ink-soft leading-snug line-clamp-2 max-w-xs px-2">
                  {currentArtwork.description}
                </p>
              )}
              <div className="flex items-center gap-5 pt-1">
                <Link
                  href={`/commission?ref=${encodeURIComponent(currentArtwork.slug)}`}
                  className="text-xs uppercase tracking-wider font-semibold text-accent border-b border-accent/40 pb-0.5"
                >
                  Inquire →
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    if (!isNavDisabled) setIsLightboxOpen(true);
                  }}
                  className="text-xs font-mono uppercase text-text-muted"
                >
                  Zoom ⤢
                </button>
              </div>
            </div>
          </div>

        </main>

        {/* ─── 3. Bottom Organic Pigment & Atelier Scale Dock ─── */}
        <footer
          className="relative w-full shrink-0 sticky bottom-0 z-30 border-t border-border/80 bg-paper/95 backdrop-blur-sm select-none overflow-hidden"
          style={{
            backgroundImage:
              "radial-gradient(rgba(28, 25, 23, 0.14) 0.75px, transparent 0.75px)",
            backgroundSize: "8px 8px",
          }}
        >
          {/* Centered preview caption & vertical needle locked to exact 50% horizontal center */}
          <div className="pointer-events-none relative flex flex-col items-center justify-center pt-2.5 pb-1">
            <span
              aria-live="polite"
              className={`max-w-[70vw] truncate font-mono text-[10px] sm:text-[11px] tabular-nums leading-none transition-colors duration-[260ms] ease-[cubic-bezier(0.4,0,0.2,1)] ${
                hoveredDockItem ? "text-ink" : "text-text-muted"
              }`}
            >
              {hoveredDockItem
                ? `№ ${hoveredDockItem.num} — ${hoveredDockItem.title}`
                : `№ ${String(dockActiveIndex + 1).padStart(2, "0")} / ${totalFormatted}`}
            </span>
            <span aria-hidden="true" className="mt-1.5 w-px h-3 bg-accent" />
          </div>

          <nav
            role="tablist"
            aria-label="Exhibition artwork pigment index"
            onMouseLeave={() => setHoveredDockItem(null)}
            className="[--dock-slot:72px] sm:[--dock-slot:88px] lg:[--dock-slot:102px] xl:[--dock-slot:112px] relative w-full h-[74px] sm:h-[82px] overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_36px,black_calc(100%-36px),transparent)]"
          >
            {/* Subtle atelier ruler baseline & minor graduation ticks */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-2.5 border-b border-ink/15"
            >
              <div
                className="w-full h-1.5 mt-1"
                style={{
                  backgroundImage:
                    "repeating-linear-gradient(to right, rgba(28, 25, 23, 0.15) 0 1px, transparent 1px 12px)",
                }}
              />
            </div>

            {dockWindow.map(({ index, offset }) => {
              const artwork = allArtworks[index];
              if (!artwork) return null;

              const isSelected = offset === 0;
              const num = String(index + 1).padStart(2, "0");
              const distance = Math.abs(offset);
              const visibilityClass =
                distance <= 2
                  ? "flex"
                  : distance === 3
                  ? "hidden sm:flex"
                  : distance === 4
                  ? "hidden lg:flex"
                  : "hidden xl:flex";
              const distanceOpacityClass = isSelected
                ? "opacity-100"
                : distance === 1
                ? "opacity-85 hover:opacity-100"
                : distance === 2
                ? "opacity-70 hover:opacity-100"
                : distance <= 4
                ? "opacity-55 hover:opacity-100"
                : "opacity-40 hover:opacity-100";

              const itemTheme = getHarmoniousThemeForArtwork(artwork, dynamicThemes);

              return (
                <button
                  key={artwork.id}
                  ref={(node) => {
                    if (node) dockItemsRef.current.set(artwork.id, node);
                    else dockItemsRef.current.delete(artwork.id);
                  }}
                  data-dock-offset={offset}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  disabled={isNavDisabled}
                  title={`№ ${num} — ${artwork.title}`}
                  onMouseEnter={() => {
                    if (!isSelected) {
                      setHoveredDockItem({ id: artwork.id, num, title: artwork.title });
                    }
                  }}
                  onFocus={() => {
                    if (!isSelected) {
                      setHoveredDockItem({ id: artwork.id, num, title: artwork.title });
                    }
                  }}
                  onBlur={() => setHoveredDockItem(null)}
                  onClick={() => {
                    if (isNavDisabled || isSelected) return;
                    triggerCardThrow(artwork, offset < 0 ? "backward" : "forward");
                  }}
                  aria-label={
                    isSelected
                      ? `Current artwork № ${num} of ${totalFormatted}: ${artwork.title}`
                      : `Select № ${num}: ${artwork.title}`
                  }
                  style={{
                    left: `calc(50% + ${offset - 0.5} * var(--dock-slot))`,
                    width: "var(--dock-slot)",
                  }}
                  className={`group absolute top-0 bottom-0 flex-col items-center justify-end pb-0 transition-[opacity] duration-[260ms] ease-[cubic-bezier(0.4,0,0.2,1)] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset rounded-2xs ${visibilityClass} ${distanceOpacityClass} ${
                    isNavDisabled ? "cursor-not-allowed" : isSelected ? "cursor-default" : "cursor-pointer"
                  }`}
                >
                  {/* Unboxed painterly brushline mark */}
                  <span
                    className={`relative block transition-[transform] duration-[260ms] ease-[cubic-bezier(0.4,0,0.2,1)] ${
                      isSelected
                        ? "w-16 h-10 sm:w-20 sm:h-11 scale-105"
                        : "w-12 h-8 sm:w-14 sm:h-9 group-hover:scale-[1.24]"
                    }`}
                  >
                    <BrushlineMark
                      artworkKey={artwork.slug || artwork.id}
                      dominantColor={itemTheme.dominantColor}
                      accentColor={itemTheme.accentColor}
                      isSelected={isSelected}
                    />
                  </span>

                  {/* Index numeral aligned directly over its ruler tick */}
                  <span
                    className={`mt-1 mb-1.5 font-mono text-[10px] sm:text-[11px] tabular-nums leading-none transition-colors duration-[260ms] ease-[cubic-bezier(0.4,0,0.2,1)] ${
                      isSelected
                        ? "text-ink font-semibold"
                        : "text-text-muted group-hover:text-ink"
                    }`}
                  >
                    {num}
                  </span>

                  {/* Major graduation tick anchored to the ruler baseline */}
                  <span
                    aria-hidden="true"
                    className={`w-px shrink-0 transition-[height,background-color] duration-[260ms] ease-[cubic-bezier(0.4,0,0.2,1)] ${
                      isSelected
                        ? "h-3 bg-accent"
                        : "h-1.5 bg-ink/35 group-hover:h-2.5 group-hover:bg-ink"
                    }`}
                  />
                </button>
              );
            })}
          </nav>
        </footer>

        {/* ─── 4. Fullscreen Lightbox ─── */}
        {isLightboxOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Full resolution view: ${currentArtwork.title}`}
            className="fixed inset-0 z-50 bg-ink/95 backdrop-blur-md flex flex-col justify-between p-4 sm:p-8 animate-in fade-in duration-200"
          >
            <div className="flex items-center justify-between text-white/80">
              <div className="flex items-center gap-3">
                <span className="font-mono text-xs uppercase tracking-widest text-accent font-semibold">
                  № {itemNumber} of {totalFormatted}
                </span>
                <span className="text-white/40">/</span>
                <span className="font-artwork-title text-xl text-white">{currentArtwork.title}</span>
              </div>
              <button
                type="button"
                onClick={() => setIsLightboxOpen(false)}
                aria-label="Close fullscreen view"
                className="p-2 text-white/70 hover:text-white transition-colors cursor-pointer text-sm font-mono uppercase tracking-wider flex items-center gap-1.5"
              >
                <span>Close</span>
                <span aria-hidden="true">✕</span>
              </button>
            </div>

            <div className="flex-1 flex items-center justify-center overflow-hidden my-4">
              {imageUrl && !isImageFailed ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={currentResponsiveSources.src ?? imageUrl}
                  srcSet={currentResponsiveSources.srcSet}
                  sizes="100vw"
                  width={currentArtwork.image_width ?? 1600}
                  height={currentArtwork.image_height ?? 1200}
                  loading="eager"
                  fetchPriority="high"
                  decoding="async"
                  alt={currentArtwork.alt_text || currentArtwork.title}
                  className="max-w-full max-h-[82vh] object-contain rounded-xs shadow-2xl select-none"
                />
              ) : null}
            </div>

            <div className="flex items-center justify-between text-xs font-mono text-white/70">
              <button
                type="button"
                onClick={handlePrev}
                disabled={totalCount <= 1}
                className="hover:text-white transition-colors flex items-center gap-2 cursor-pointer py-1 px-3 border border-white/20 rounded-xs disabled:opacity-40"
              >
                <span>← Previous</span>
              </button>
              <span className="text-[11px] text-white/50 tracking-wider">
                Press [ESC] to exit · [← / →] to navigate
              </span>
              <button
                type="button"
                onClick={handleNext}
                disabled={totalCount <= 1}
                className="hover:text-white transition-colors flex items-center gap-2 cursor-pointer py-1 px-3 border border-white/20 rounded-xs disabled:opacity-40"
              >
                <span>Next →</span>
              </button>
            </div>
          </div>
        )}

      </div>
    </>
  );
}
