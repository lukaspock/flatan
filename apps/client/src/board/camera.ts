// Pure camera maths. The camera stores the WORLD point at the screen centre plus a zoom factor.
import type { Point } from '@catan/shared';
import type { Rect } from './geometry';

export interface Camera {
  /** World x/y shown at the centre of the screen. */
  x: number;
  y: number;
  zoom: number;
}

export interface Viewport {
  width: number;
  height: number;
}

export const MIN_ZOOM = 0.12;
export const MAX_ZOOM = 2.8;

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function screenToWorld(cam: Camera, vp: Viewport, sx: number, sy: number): Point {
  return {
    x: (sx - vp.width / 2) / cam.zoom + cam.x,
    y: (sy - vp.height / 2) / cam.zoom + cam.y,
  };
}

export function worldToScreen(cam: Camera, vp: Viewport, wx: number, wy: number): Point {
  return {
    x: (wx - cam.x) * cam.zoom + vp.width / 2,
    y: (wy - cam.y) * cam.zoom + vp.height / 2,
  };
}

/** World rectangle currently visible, grown by `margin` world units on every side (for culling). */
export function visibleWorldRect(cam: Camera, vp: Viewport, margin = 0): Rect {
  const hw = vp.width / 2 / cam.zoom + margin;
  const hh = vp.height / 2 / cam.zoom + margin;
  return { x0: cam.x - hw, y0: cam.y - hh, x1: cam.x + hw, y1: cam.y + hh };
}

/** True when a circle (centre cx,cy, radius r) touches the rectangle. */
export function circleIntersectsRect(cx: number, cy: number, r: number, rect: Rect): boolean {
  return cx + r >= rect.x0 && cx - r <= rect.x1 && cy + r >= rect.y0 && cy - r <= rect.y1;
}

/** Zoom by `factor` keeping the world point under the screen position (sx, sy) fixed. */
export function zoomAt(
  cam: Camera,
  vp: Viewport,
  sx: number,
  sy: number,
  factor: number,
  minZoom = MIN_ZOOM,
  maxZoom = MAX_ZOOM,
): Camera {
  const zoom = clamp(cam.zoom * factor, minZoom, maxZoom);
  const before = screenToWorld(cam, vp, sx, sy);
  return {
    zoom,
    x: before.x - (sx - vp.width / 2) / zoom,
    y: before.y - (sy - vp.height / 2) / zoom,
  };
}

/** Pan by a screen-space delta (dragging the map right moves the camera left). */
export function panBy(cam: Camera, dxScreen: number, dyScreen: number): Camera {
  return { ...cam, x: cam.x - dxScreen / cam.zoom, y: cam.y - dyScreen / cam.zoom };
}

/** Keep the camera centre inside the world bounds. */
export function clampCamera(cam: Camera, bounds: Rect): Camera {
  return {
    zoom: cam.zoom,
    x: clamp(cam.x, bounds.x0, bounds.x1),
    y: clamp(cam.y, bounds.y0, bounds.y1),
  };
}

/** Smallest allowed zoom: never zoom out further than needed to see the whole map (with slack). */
export function minZoomFor(bounds: Rect, vp: Viewport): number {
  const fit = Math.min(vp.width / (bounds.x1 - bounds.x0), vp.height / (bounds.y1 - bounds.y0));
  return clamp(fit * 0.8, 0.05, MIN_ZOOM);
}

/** Camera that fits a rectangle into the viewport. */
export function fitRect(rect: Rect, vp: Viewport, padding = 40): Camera {
  const w = Math.max(1, rect.x1 - rect.x0);
  const h = Math.max(1, rect.y1 - rect.y0);
  const zoom = clamp(
    Math.min((vp.width - padding * 2) / w, (vp.height - padding * 2) / h),
    MIN_ZOOM,
    MAX_ZOOM,
  );
  return { zoom, x: (rect.x0 + rect.x1) / 2, y: (rect.y0 + rect.y1) / 2 };
}

export function easeOutCubic(t: number): number {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

export function lerpCamera(a: Camera, b: Camera, t: number): Camera {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    zoom: a.zoom + (b.zoom - a.zoom) * t,
  };
}

// ---------- minimap transform ----------

export interface MiniTransform {
  scale: number;
  ox: number;
  oy: number;
}

/** Fit the world rectangle into a minimap of w x h pixels (letterboxed, centred). */
export function miniTransform(bounds: Rect, w: number, h: number): MiniTransform {
  const bw = bounds.x1 - bounds.x0;
  const bh = bounds.y1 - bounds.y0;
  const scale = Math.min(w / bw, h / bh);
  return {
    scale,
    ox: (w - bw * scale) / 2 - bounds.x0 * scale,
    oy: (h - bh * scale) / 2 - bounds.y0 * scale,
  };
}

export function worldToMini(t: MiniTransform, wx: number, wy: number): Point {
  return { x: wx * t.scale + t.ox, y: wy * t.scale + t.oy };
}

export function miniToWorld(t: MiniTransform, mx: number, my: number): Point {
  return { x: (mx - t.ox) / t.scale, y: (my - t.oy) / t.scale };
}
