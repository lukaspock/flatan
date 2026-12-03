import { describe, expect, it } from 'vitest';
import {
  MAX_ZOOM,
  circleIntersectsRect,
  clampCamera,
  fitRect,
  miniToWorld,
  miniTransform,
  minZoomFor,
  panBy,
  screenToWorld,
  visibleWorldRect,
  worldToMini,
  worldToScreen,
  zoomAt,
} from './camera';

const vp = { width: 800, height: 600 };

describe('camera maths', () => {
  it('screen <-> world round trips', () => {
    const cam = { x: 120, y: -40, zoom: 1.7 };
    const w = screenToWorld(cam, vp, 250, 480);
    const s = worldToScreen(cam, vp, w.x, w.y);
    expect(s.x).toBeCloseTo(250);
    expect(s.y).toBeCloseTo(480);
    expect(screenToWorld(cam, vp, 400, 300)).toEqual({ x: 120, y: -40 });
  });

  it('zoomAt keeps the point under the cursor fixed and respects limits', () => {
    const cam = { x: 0, y: 0, zoom: 1 };
    const before = screenToWorld(cam, vp, 600, 100);
    const next = zoomAt(cam, vp, 600, 100, 2);
    const after = screenToWorld(next, vp, 600, 100);
    expect(next.zoom).toBe(2);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
    expect(zoomAt(cam, vp, 0, 0, 1000).zoom).toBe(MAX_ZOOM);
    expect(zoomAt(cam, vp, 0, 0, 0.0001, 0.2).zoom).toBe(0.2);
  });

  it('panBy moves the camera opposite to the drag, scaled by zoom', () => {
    expect(panBy({ x: 0, y: 0, zoom: 2 }, 100, -40)).toEqual({ x: -50, y: 20, zoom: 2 });
  });

  it('clampCamera keeps the centre inside the bounds', () => {
    const b = { x0: -100, y0: -50, x1: 100, y1: 50 };
    expect(clampCamera({ x: 500, y: -500, zoom: 1 }, b)).toEqual({ x: 100, y: -50, zoom: 1 });
  });

  it('visible rect and culling', () => {
    const rect = visibleWorldRect({ x: 0, y: 0, zoom: 2 }, vp, 10);
    expect(rect).toEqual({ x0: -210, y0: -160, x1: 210, y1: 160 });
    expect(circleIntersectsRect(0, 0, 5, rect)).toBe(true);
    expect(circleIntersectsRect(230, 0, 5, rect)).toBe(false);
    expect(circleIntersectsRect(214, 0, 5, rect)).toBe(true); // edge overlap counts
  });

  it('fitRect zooms to fit and centres', () => {
    const cam = fitRect({ x0: 0, y0: 0, x1: 1600, y1: 600 }, vp, 0);
    expect(cam.zoom).toBeCloseTo(0.5);
    expect(cam.x).toBe(800);
    expect(cam.y).toBe(300);
  });

  it('minZoomFor lets the whole world fit', () => {
    const z = minZoomFor({ x0: -1000, y0: -1000, x1: 1000, y1: 1000 }, vp);
    expect(z).toBeLessThanOrEqual(0.12);
    expect(z).toBeGreaterThan(0);
  });

  it('minimap transform round trips and letterboxes', () => {
    const b = { x0: -200, y0: -100, x1: 200, y1: 100 };
    const t = miniTransform(b, 100, 100);
    expect(t.scale).toBeCloseTo(0.25);
    const m = worldToMini(t, 0, 0);
    expect(m).toEqual({ x: 50, y: 50 });
    const w = miniToWorld(t, 75, 25);
    expect(worldToMini(t, w.x, w.y).x).toBeCloseTo(75);
  });
});
