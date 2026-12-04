// Minimap: 2D canvas showing the explored map with fog. Click or drag to jump the camera.
import { useCallback, useEffect, useRef } from 'react';
import type { PlayerView } from '@catan/shared';
import type { BoardRenderer } from './BoardRenderer';
import { miniToWorld, miniTransform, worldToMini, visibleWorldRect } from './camera';
import { HEX_SIZE, hexPos, vertexPos } from './geometry';
import { t } from '../i18n';
import { TERRAIN_STYLE } from './palette';

const SIZE = 168;

function css(n: number): string {
  return `#${n.toString(16).padStart(6, '0')}`;
}

export function Minimap({ view, renderer }: { view: PlayerView; renderer: BoardRenderer }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);

  /** Rebuild the static layer (terrain, fog, pieces). Only runs when the view changes. */
  const drawBase = useCallback(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const base = baseRef.current ?? (baseRef.current = document.createElement('canvas'));
    base.width = SIZE * dpr;
    base.height = SIZE * dpr;
    const ctx = base.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#1d1710';
    ctx.fillRect(0, 0, SIZE, SIZE);
    const t = miniTransform(renderer.getBounds(), SIZE, SIZE);
    const r = HEX_SIZE * t.scale;
    for (const [id, hex] of Object.entries(view.explored)) {
      const p = worldToMini(t, hexPos(id).x, hexPos(id).y);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = ((60 * k - 30) * Math.PI) / 180;
        const x = p.x + Math.cos(a) * r * 1.02;
        const y = p.y + Math.sin(a) * r * 1.02;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = css(TERRAIN_STYLE[hex.terrain].bottom);
      ctx.fill();
      if (!hex.visible) {
        ctx.fillStyle = 'rgba(18,26,46,0.55)';
        ctx.fill();
      }
    }
    const colours = new Map(view.players.map((p) => [p.id, p.colour]));
    const dot = (vertex: string, owner: string, size: number) => {
      const v = vertexPos(vertex);
      const p = worldToMini(t, v.x, v.y);
      ctx.fillStyle = colours.get(owner) ?? '#888';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(p.x, p.y, size, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    };
    for (const [v, s] of Object.entries(view.structures))
      dot(v, s.owner, s.kind === 'capital' ? 3.8 : s.kind === 'city' ? 3 : 2.2);
    for (const s of Object.values(view.stacks)) dot(s.vertex, s.owner, 1.6);
  }, [renderer, view]);

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const base = baseRef.current;
    if (!canvas || !base) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== SIZE * dpr) {
      canvas.width = SIZE * dpr;
      canvas.height = SIZE * dpr;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(base, 0, 0);
    ctx.scale(dpr, dpr);
    const t = miniTransform(renderer.getBounds(), SIZE, SIZE);
    const rect = visibleWorldRect(renderer.getCamera(), renderer.getViewport());
    const a = worldToMini(t, rect.x0, rect.y0);
    const b = worldToMini(t, rect.x1, rect.y1);
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  }, [renderer]);

  useEffect(() => {
    drawBase();
    paint();
  }, [drawBase, paint]);

  useEffect(() => {
    let raf = 0;
    const unsub = renderer.onCamera(() => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        paint();
      });
    });
    return () => {
      unsub();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [renderer, paint]);

  const jump = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const t = miniTransform(renderer.getBounds(), SIZE, SIZE);
    const w = miniToWorld(
      t,
      ((e.clientX - box.left) / box.width) * SIZE,
      ((e.clientY - box.top) / box.height) * SIZE,
    );
    renderer.setCamera({ ...renderer.getCamera(), x: w.x, y: w.y }, false);
  };

  return (
    <canvas
      ref={canvasRef}
      className="board-minimap"
      style={{ width: SIZE, height: SIZE }}
      aria-label={t('minimap.label')}
      onPointerDown={(e) => {
        draggingRef.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        jump(e);
      }}
      onPointerMove={(e) => {
        if (draggingRef.current) jump(e);
      }}
      onPointerUp={() => {
        draggingRef.current = false;
      }}
      onPointerCancel={() => {
        draggingRef.current = false;
      }}
    />
  );
}
