// Imperative PixiJS renderer for the board. React only creates / destroys it and forwards props.
// Layers (bottom to top): parchment, terrain, fog, roads, ghosts, structures, robber, stacks,
// labels, overlay (hints, hover, selection).
import { Application, Container, Graphics, Sprite, Text, TilingSprite } from 'pixi.js';
import { balance, structureLevel, edgesOfHex, hexesOfEdge, parseHexId } from '@catan/shared';
import type { EdgeId, PlayerView, StructureKind, UnitType } from '@catan/shared';
import { buildTextures, destroyTextures, foamContext, landMask, SEA_VARIANTS } from './art';
import type { BoardTextures } from './art';
import {
  MAX_ZOOM,
  circleIntersectsRect,
  clamp,
  clampCamera,
  easeOutCubic,
  fitRect,
  lerpCamera,
  minZoomFor,
  panBy,
  screenToWorld,
  visibleWorldRect,
  zoomAt,
} from './camera';
import type { Camera, Viewport } from './camera';
import {
  HEX_SIZE,
  anyPos,
  edgeSegment,
  hexDistanceFromOrigin,
  hexPos,
  mapBounds,
  vertexPos,
} from './geometry';
import type { Rect } from './geometry';
import { hitTest } from './hit';
import type { HitContext, StackPoint } from './hit';
import {
  COLOURS,
  TEXT_FONT,
  hashString,
  parseColour,
  prefersReducedMotion,
  shapeIndex,
} from './palette';
import {
  buildStackArt,
  drawEdgeHint,
  drawPillageHint,
  drawGhostRing,
  drawOwnerBadge,
  drawRobber,
  drawRoad,
  drawStructure,
  stackTotal,
  stackTypes,
} from './pieces';
import { stackAnchors } from './stackLayout';
import type { BoardHints, BoardSelection } from './types';
import { hexPoints } from './art';

export interface RendererCallbacks {
  onSelect(sel: BoardSelection | null): void;
  onHover(sel: BoardSelection | null): void;
}

interface Entry {
  obj: Container;
  sig: string;
  x: number;
  y: number;
  r: number;
}
type Registry = Map<string, Entry>;

interface PlayerInfo {
  colour: number;
  shape: number;
  name: string;
}

const GREY_PLAYER: PlayerInfo = { colour: 0x8a8f98, shape: 7, name: '?' };
const DRAG_THRESHOLD = 5;
const LABEL_MIN_ZOOM = 0.65;

export interface BenchmarkResult {
  frames: number;
  /** Average CPU milliseconds spent updating + rendering one frame. */
  cpuAvgMs: number;
  cpuMaxMs: number;
  /** Sprites / containers that were visible (not culled) in the last frame. */
  visibleObjects: number;
  totalObjects: number;
}

export class BoardRenderer {
  private app = new Application();
  private ready = false;
  private destroyed = false;
  private textures?: BoardTextures;
  private resizeObserver?: ResizeObserver;

  // layers
  private world = new Container();
  private parchment?: TilingSprite;
  private terrainLayer = new Container();
  private fogLayer = new Container();
  private roadOutlineLayer = new Container();
  /** Coloured coastline around every player's home island (so fog never hides who owns what). */
  private islandLayer = new Graphics();
  private roadLayer = new Container();
  private ghostLayer = new Container();
  private structureLayer = new Container();
  private robberLayer = new Container();
  private stackLayer = new Container();
  private labelLayer = new Container();
  private overlayLayer = new Container();
  private hintG = new Graphics();
  private hoverG = new Graphics();
  private selectG = new Graphics();
  private pathTag = new Container();

  // registries (key -> display object); each also feeds the cull list
  private tiles: Registry = new Map();
  private fogTiles: Registry = new Map();
  private roads: Registry = new Map();
  private roadOutlines: Registry = new Map();
  private ghosts: Registry = new Map();
  private structures: Registry = new Map();
  private stacks: Registry = new Map();
  private labels: Registry = new Map();
  private robberEntry?: Entry;
  private cullList: Entry[] = [];

  // state
  private view?: PlayerView;
  private players = new Map<string, PlayerInfo>();
  private selection: BoardSelection | null = null;
  private hover: BoardSelection | null = null;
  private hints: BoardHints = {};
  private stackPos = new Map<string, { x: number; y: number }>();
  private hit: HitContext = {
    zoom: 1,
    explored: {},
    stacks: [],
    structureVertices: new Set(),
    roadEdges: new Set(),
    hintVertices: new Set(),
    hintEdges: new Set(),
    hintHexes: new Set(),
    hintStacks: new Set(),
  };
  private bounds: Rect = mapBounds(8);
  private camera: Camera = { x: 0, y: 0, zoom: 0.8 };
  private viewport: Viewport = { width: 800, height: 600 };
  private minZoom = 0.12;
  private hasInitialCamera = false;
  private tween?: { from: Camera; to: Camera; start: number; duration: number };
  private cameraListeners = new Set<() => void>();
  private raf = 0;
  private visibleObjects = 0;

  // pointer state
  private pointers = new Map<number, { x: number; y: number }>();
  private downAt?: { x: number; y: number };
  private dragging = false;
  private pinchDist = 0;
  private cleanups: Array<() => void> = [];

  constructor(
    private host: HTMLElement,
    private callbacks: RendererCallbacks,
  ) {}

  // ---------- lifecycle ----------

  async init(): Promise<void> {
    const rect = this.host.getBoundingClientRect();
    this.viewport = { width: Math.max(1, rect.width), height: Math.max(1, rect.height) };
    await this.app.init({
      width: this.viewport.width,
      height: this.viewport.height,
      background: 0x2b231a,
      antialias: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      autoStart: false,
      sharedTicker: false,
      preference: 'webgl',
    });
    if (this.destroyed) {
      this.app.destroy(true, { children: true, texture: true });
      return;
    }
    const canvas = this.app.canvas;
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    this.host.appendChild(canvas);

    this.textures = buildTextures(this.app.renderer);
    this.buildScene(this.textures);
    this.attachInput(canvas);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.host);
    this.ready = true;
    if (this.view) this.setView(this.view);
    this.applyCamera();
  }

  destroy(): void {
    this.destroyed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.resizeObserver?.disconnect();
    for (const c of this.cleanups) c();
    this.cleanups = [];
    if (this.ready) {
      this.app.destroy(true, { children: true, texture: false });
      if (this.textures) destroyTextures(this.textures);
      this.ready = false;
    }
  }

  private buildScene(tex: BoardTextures): void {
    this.parchment = new TilingSprite({ texture: tex.parchment, width: 10, height: 10 });
    this.world.addChild(
      this.parchment,
      this.terrainLayer,
      this.fogLayer,
      this.islandLayer,
      this.roadOutlineLayer,
      this.roadLayer,
      this.ghostLayer,
      this.structureLayer,
      this.robberLayer,
      this.stackLayer,
      this.labelLayer,
      this.overlayLayer,
    );
    this.pathTag.visible = false;
    this.overlayLayer.addChild(this.hintG, this.hoverG, this.selectG, this.pathTag);
    this.app.stage.addChild(this.world);
    this.updateBounds();
  }

  private resize(): void {
    if (!this.ready) return;
    const rect = this.host.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    if (w === this.viewport.width && h === this.viewport.height) return;
    this.viewport = { width: w, height: h };
    this.app.renderer.resize(w, h);
    this.updateBounds();
    this.applyCamera();
  }

  // ---------- public API ----------

  getCamera(): Camera {
    return this.camera;
  }
  getViewport(): Viewport {
    return this.viewport;
  }
  getBounds(): Rect {
    return this.bounds;
  }
  onCamera(fn: () => void): () => void {
    this.cameraListeners.add(fn);
    return () => this.cameraListeners.delete(fn);
  }

  setCamera(cam: Camera, animate = false): void {
    const target = clampCamera(
      { ...cam, zoom: clamp(cam.zoom, this.minZoom, MAX_ZOOM) },
      this.bounds,
    );
    if (!animate || !this.ready || prefersReducedMotion()) {
      this.tween = undefined;
      this.camera = target;
      this.applyCamera();
    } else {
      this.tween = { from: this.camera, to: target, start: performance.now(), duration: 450 };
      this.requestRender();
    }
  }

  focusOn(id: string, options: { zoom?: number; animate?: boolean; offsetY?: number } = {}): void {
    const p = anyPos(id);
    const zoom = options.zoom ?? Math.max(this.camera.zoom, 0.9);
    // offsetY: screen pixels to show the target above the centre (room for a card below it)
    this.setCamera(
      { x: p.x, y: p.y + (options.offsetY ?? 0) / zoom, zoom },
      options.animate ?? true,
    );
  }

  focusCapital(options: { animate?: boolean } = {}): void {
    const id = this.capitalId();
    if (id) this.focusOn(id, { animate: options.animate, zoom: Math.max(this.camera.zoom, 1) });
    else this.fitExplored();
  }

  /** Outline each player's home island in their colour, along the coast of what is explored. */
  private drawHomeIslands(view: PlayerView): void {
    const g = this.islandLayer;
    g.clear();
    for (const p of view.players) {
      if (p.homeIsland === undefined) continue;
      const colour = parseColour(p.colour);
      const edges: EdgeId[] = [];
      for (const [id, hex] of Object.entries(view.explored)) {
        if (hex.island !== p.homeIsland || hex.terrain === 'sea') continue;
        for (const e of edgesOfHex(id)) {
          const other = hexesOfEdge(e).find((h) => h !== id);
          const o = other ? view.explored[other] : undefined;
          if (!o || o.island !== p.homeIsland) edges.push(e);
        }
      }
      for (const e of edges) {
        const { a, b } = edgeSegment(e);
        g.moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
      g.stroke({ color: 0xffffff, width: 7, alpha: 0.55, cap: 'round', join: 'round' });
      for (const e of edges) {
        const { a, b } = edgeSegment(e);
        g.moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
      g.stroke({ color: colour, width: 4, alpha: 0.95, cap: 'round', join: 'round' });
    }
  }

  zoomBy(factor: number): void {
    const vp = this.viewport;
    this.setCamera(
      zoomAt(this.camera, vp, vp.width / 2, vp.height / 2, factor, this.minZoom),
      true,
    );
  }

  fitExplored(): void {
    const rect = this.exploredRect();
    if (rect) this.setCamera(fitRect(rect, this.viewport), true);
  }

  setSelection(sel: BoardSelection | null): void {
    this.selection = sel;
    this.redrawSelection();
    this.requestRender();
  }

  setHints(hints: BoardHints | undefined): void {
    this.hints = hints ?? {};
    const h = this.hit;
    h.hintVertices = new Set([...(hints?.vertices ?? []), ...(hints?.attackVertices ?? [])]);
    h.hintEdges = new Set([...(hints?.edges ?? []), ...(hints?.pillageEdges ?? [])]);
    h.hintHexes = new Set(hints?.hexes);
    h.hintStacks = new Set([...(hints?.stacks ?? []), ...(hints?.attackStacks ?? [])]);
    this.redrawHints();
    this.redrawSelection();
    this.requestRender();
  }

  /** Update every layer from a new PlayerView (diffed, so unchanged pieces are not rebuilt). */
  setView(view: PlayerView): void {
    this.view = view;
    if (!this.ready || !this.textures) return;
    const tex = this.textures;

    this.players.clear();
    view.players.forEach((p, i) => {
      this.players.set(p.id, {
        colour: parseColour(p.colour),
        shape: shapeIndex(p.colour, i),
        name: p.name,
      });
    });
    this.updateBounds();

    // --- terrain + fog: only hexes present in view.explored are drawn at all
    const hexWanted = new Set<string>();
    const fogWanted = new Set<string>();
    const landHexes = new Set<string>();
    for (const [id, hex] of Object.entries(view.explored)) {
      hexWanted.add(id);
      if (hex.terrain !== 'sea') landHexes.add(id);
      const p = hexPos(id);
      let foam = 0;
      if (hex.terrain === 'sea') {
        const c = parseHexId(id);
        foam = landMask((dq, dr) => {
          const n = view.explored[`${c.q + dq},${c.r + dr}`];
          return !!n && n.terrain !== 'sea';
        });
      }
      const sig = `${hex.terrain}|${hex.number ?? ''}|${foam}`;
      this.upsert(this.tiles, this.terrainLayer, id, sig, p.x, p.y, HEX_SIZE + 2, () => {
        const list = tex.tiles[hex.terrain];
        const variant =
          hex.terrain === 'sea' ? hashString(id) % SEA_VARIANTS : hashString(id) % list.length;
        const sprite = new Sprite(list[variant % list.length]);
        sprite.anchor.set(0.5);
        sprite.position.set(p.x, p.y);
        if (foam) sprite.addChild(new Graphics(foamContext(foam)));
        if (hex.number && tex.tokens[hex.number]) {
          const token = new Sprite(tex.tokens[hex.number]);
          token.anchor.set(0.5);
          token.position.set(0, 17);
          sprite.addChild(token);
        }
        return sprite;
      });
      if (!hex.visible) {
        fogWanted.add(id);
        this.upsert(this.fogTiles, this.fogLayer, id, 'dim', p.x, p.y, HEX_SIZE + 2, () => {
          const s = new Sprite(tex.dim);
          s.anchor.set(0.5);
          s.position.set(p.x, p.y);
          return s;
        });
      }
    }
    this.prune(this.tiles, hexWanted);
    this.prune(this.fogTiles, fogWanted);
    this.drawHomeIslands(view);

    // --- roads
    const roadWanted = new Set<string>();
    for (const [id, road] of Object.entries(view.roads)) {
      roadWanted.add(id);
      const info = this.info(road.owner);
      const seg = edgeSegment(id);
      this.upsert(
        this.roads,
        this.roadLayer,
        id,
        `${info.colour}`,
        seg.mid.x,
        seg.mid.y,
        40,
        () => {
          const g = new Graphics();
          drawRoad(g, seg, info.colour, 'fill');
          return g;
        },
      );
      this.upsert(
        this.roadOutlines,
        this.roadOutlineLayer,
        id,
        'outline',
        seg.mid.x,
        seg.mid.y,
        40,
        () => {
          const g = new Graphics();
          drawRoad(g, seg, info.colour, 'outline');
          return g;
        },
      );
    }
    this.prune(this.roads, roadWanted);
    this.prune(this.roadOutlines, roadWanted);

    // --- structures (+ owner labels for cities/castles)
    const structWanted = new Set<string>();
    const labelWanted = new Set<string>();
    for (const [id, s] of Object.entries(view.structures)) {
      structWanted.add(id);
      const info = this.info(s.owner);
      const p = vertexPos(id);
      this.upsert(
        this.structures,
        this.structureLayer,
        id,
        `${info.colour}|${info.shape}|${s.kind}|${s.archetype ?? ''}`,
        p.x,
        p.y,
        48,
        () => {
          const c = new Container();
          c.position.set(p.x, p.y);
          const g = new Graphics();
          drawStructure(g, s.kind, s.archetype, info.colour);
          const castleLook = s.castle && (s.kind === 'city' || s.kind === 'capital');
          drawOwnerBadge(g, info.shape, info.colour, castleLook ? -18 : -13, castleLook ? 14 : 10);
          c.addChild(g);
          return c;
        },
      );
      if (s.kind === 'city' || s.kind === 'capital' || s.castle) {
        labelWanted.add(id);
        this.upsert(
          this.labels,
          this.labelLayer,
          id,
          `${info.name}|${info.colour}`,
          p.x,
          p.y + 28,
          60,
          () => {
            const c = new Container();
            c.position.set(p.x, p.y + 30);
            const text = new Text({
              text: info.name,
              style: { fontFamily: TEXT_FONT, fontWeight: '700', fontSize: 11, fill: 0xfdf6e3 },
              resolution: 3,
            });
            text.anchor.set(0.5);
            const g = new Graphics();
            const w = text.width + 12;
            g.roundRect(-w / 2, -8, w, 16, 8)
              .fill({ color: 0x14110d, alpha: 0.78 })
              .stroke({ color: info.colour, width: 1.6 });
            c.addChild(g, text);
            return c;
          },
        );
      }
    }
    this.prune(this.structures, structWanted);
    this.prune(this.labels, labelWanted);

    // --- ghosts (last seen) - never drawn where a live piece exists
    const ghostWanted = new Set<string>();
    const liveStackVertices = new Set(Object.values(view.stacks).map((s) => s.vertex));
    for (const [id, gh] of Object.entries(view.ghosts)) {
      if (view.structures[id] || view.roads[id] || liveStackVertices.has(id)) continue;
      const info = this.info(gh.owner);
      const isEdge = id.split('|').length === 2;
      const p = isEdge ? edgeSegment(id).mid : vertexPos(id);
      ghostWanted.add(id);
      this.upsert(
        this.ghosts,
        this.ghostLayer,
        id,
        `${gh.kind}|${gh.level}|${gh.archetype ?? ''}|${gh.castle ? 1 : 0}|${info.colour}`,
        p.x,
        p.y,
        48,
        () => {
          const c = new Container();
          c.alpha = 0.55;
          if (gh.kind === 'road') {
            const g = new Graphics();
            drawRoad(g, edgeSegment(id), info.colour);
            c.addChild(g);
          } else if (gh.kind === 'stack') {
            const art = buildStackArt([], gh.level, info.colour, info.shape, 0, true);
            const at = stackAnchors(p, 1, false)[0] ?? p;
            art.position.set(at.x, at.y);
            c.addChild(art);
          } else {
            const body = new Container();
            body.position.set(p.x, p.y);
            const g = new Graphics();
            drawStructure(
              g,
              gh.kind as StructureKind,
              gh.archetype ?? (gh.castle ? 'fortress' : undefined),
              info.colour,
            );
            drawOwnerBadge(g, info.shape, info.colour, -13, 10);
            const ring = new Graphics();
            drawGhostRing(ring, 21);
            body.addChild(g, ring);
            c.addChild(body);
          }
          return c;
        },
      );
    }
    this.prune(this.ghosts, ghostWanted);

    // --- stacks (grouped per vertex so several stacks fan out)
    const perVertex = new Map<string, string[]>();
    for (const s of Object.values(view.stacks)) {
      const list = perVertex.get(s.vertex);
      if (list) list.push(s.id);
      else perVertex.set(s.vertex, [s.id]);
    }
    const stackWanted = new Set<string>();
    const stackPoints: StackPoint[] = [];
    this.stackPos.clear();
    for (const [vertex, ids] of perVertex) {
      ids.sort();
      const anchors = stackAnchors(vertexPos(vertex), ids.length, !!view.structures[vertex]);
      ids.forEach((sid, i) => {
        const s = view.stacks[sid];
        if (!s) return;
        const { x, y } = anchors[i] ?? vertexPos(vertex);
        stackWanted.add(sid);
        stackPoints.push({ id: sid, x, y });
        this.stackPos.set(sid, { x, y });
        const info = this.info(s.owner);
        const types = stackTypes(s.units);
        const cargo = Object.values(s.cargo ?? {}).reduce<number>((a, b) => a + (b ?? 0), 0);
        const sig = `${info.colour}|${types.join(',')}|${stackTotal(s.units)}|${cargo}|${x}|${y}`;
        this.upsert(this.stacks, this.stackLayer, sid, sig, x, y, 40, () => {
          const art = buildStackArt(
            types as UnitType[],
            stackTotal(s.units),
            info.colour,
            info.shape,
            cargo,
            false,
          );
          art.position.set(x, y);
          return art;
        });
      });
    }
    this.prune(this.stacks, stackWanted);

    // --- robber
    this.updateRobber(view);

    // --- hit-test context and cull list
    this.hit.explored = view.explored;
    this.hit.landHexes = landHexes;
    this.hit.stacks = stackPoints;
    this.hit.structureVertices = new Set(Object.keys(view.structures));
    this.hit.roadEdges = new Set(Object.keys(view.roads));
    this.rebuildCullList();

    if (!this.hasInitialCamera && Object.keys(view.explored).length > 0) {
      this.hasInitialCamera = true;
      const id = this.capitalId();
      if (id) this.setCamera({ ...anyPos(id), zoom: 0.95 }, false);
      else this.fitExplored();
    } else {
      this.applyCamera();
    }
    this.redrawHints();
    this.redrawSelection();
    this.requestRender();
  }

  // ---------- registry helpers ----------

  private info(owner: string): PlayerInfo {
    return this.players.get(owner) ?? GREY_PLAYER;
  }

  /** Create or replace an entry when its signature changed. */
  private upsert(
    reg: Registry,
    layer: Container,
    key: string,
    sig: string,
    x: number,
    y: number,
    r: number,
    build: () => Container,
  ): void {
    const old = reg.get(key);
    if (old && old.sig === sig) return;
    if (old) {
      layer.removeChild(old.obj);
      old.obj.destroy({ children: true });
    }
    const obj = build();
    layer.addChild(obj);
    reg.set(key, { obj, sig, x, y, r });
  }

  private prune(reg: Registry, keep: ReadonlySet<string>): void {
    for (const [key, e] of reg) {
      if (keep.has(key)) continue;
      e.obj.parent?.removeChild(e.obj);
      e.obj.destroy({ children: true });
      reg.delete(key);
    }
  }

  private updateRobber(view: PlayerView): void {
    if (!view.robber || !view.explored[view.robber]) {
      if (this.robberEntry) {
        this.robberEntry.obj.visible = false;
        this.robberEntry.sig = '';
      }
      return;
    }
    const p = hexPos(view.robber);
    const x = p.x - 17;
    const y = p.y + 4;
    if (!this.robberEntry) {
      const g = new Graphics();
      drawRobber(g);
      this.robberLayer.addChild(g);
      this.robberEntry = { obj: g, sig: '', x, y, r: 30 };
    }
    const e = this.robberEntry;
    e.obj.position.set(x, y);
    e.x = x;
    e.y = y;
    e.sig = view.robber;
  }

  private rebuildCullList(): void {
    const list = this.cullList;
    list.length = 0;
    for (const reg of [
      this.tiles,
      this.fogTiles,
      this.roads,
      this.roadOutlines,
      this.ghosts,
      this.structures,
      this.stacks,
      this.labels,
    ]) {
      for (const e of reg.values()) list.push(e);
    }
    if (this.robberEntry?.sig) list.push(this.robberEntry);
  }

  // ---------- bounds / capital ----------

  private updateBounds(): void {
    const view = this.view;
    let radius = 8;
    if (view) {
      const entry = balance.map.bySize.find((b) => b.maxPlayers >= view.settings.maxPlayers);
      radius = entry?.radius ?? balance.map.bySize[balance.map.bySize.length - 1]?.radius ?? 15;
      for (const id of Object.keys(view.explored))
        radius = Math.max(radius, hexDistanceFromOrigin(id));
    }
    this.bounds = mapBounds(radius);
    this.minZoom = minZoomFor(this.bounds, this.viewport);
    if (this.parchment) {
      const pad = 600;
      this.parchment.position.set(this.bounds.x0 - pad, this.bounds.y0 - pad);
      this.parchment.width = this.bounds.x1 - this.bounds.x0 + pad * 2;
      this.parchment.height = this.bounds.y1 - this.bounds.y0 + pad * 2;
    }
  }

  /** First beacon of the player, else their best own structure. */
  private capitalId(): string | undefined {
    const view = this.view;
    if (!view) return undefined;
    const beacon = view.beacons[view.me];
    if (beacon) return beacon;
    let best: string | undefined;
    for (const [id, s] of Object.entries(view.structures)) {
      if (s.owner !== view.me) continue;
      if (
        !best ||
        structureLevel(s.kind) > structureLevel(view.structures[best]?.kind ?? 'settlement')
      )
        best = id;
    }
    return best;
  }

  private exploredRect(): Rect | undefined {
    const ids = Object.keys(this.view?.explored ?? {});
    if (ids.length === 0) return undefined;
    const r: Rect = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const id of ids) {
      const p = hexPos(id);
      r.x0 = Math.min(r.x0, p.x - HEX_SIZE);
      r.y0 = Math.min(r.y0, p.y - HEX_SIZE);
      r.x1 = Math.max(r.x1, p.x + HEX_SIZE);
      r.y1 = Math.max(r.y1, p.y + HEX_SIZE);
    }
    return r;
  }

  // ---------- camera application / culling ----------

  private applyCamera(): void {
    if (!this.ready) return;
    const { zoom, x, y } = this.camera;
    const vp = this.viewport;
    this.world.scale.set(zoom);
    this.world.position.set(vp.width / 2 - x * zoom, vp.height / 2 - y * zoom);
    this.hit.zoom = zoom;
    this.labelLayer.visible = zoom >= LABEL_MIN_ZOOM;

    const rect = visibleWorldRect(this.camera, vp, 0);
    let visible = 0;
    for (const e of this.cullList) {
      const on = circleIntersectsRect(e.x, e.y, e.r, rect);
      e.obj.visible = on;
      if (on) visible++;
    }
    this.visibleObjects = visible;
    for (const fn of this.cameraListeners) fn();
    this.requestRender();
  }

  // ---------- overlays ----------

  private redrawHints(): void {
    const g = this.hintG;
    g.clear();
    const h = this.hints;
    for (const id of h.vertices ?? []) {
      const p = vertexPos(id);
      g.circle(p.x, p.y, 12)
        .fill({ color: COLOURS.hint, alpha: 0.28 })
        .stroke({ color: COLOURS.hint, width: 2.4 });
      g.circle(p.x, p.y, 3.2).fill(COLOURS.hint);
    }
    for (const id of h.edges ?? []) drawEdgeHint(g, edgeSegment(id), COLOURS.hint);
    for (const id of h.pillageEdges ?? []) drawPillageHint(g, edgeSegment(id), COLOURS.attack);
    for (const id of h.attackVertices ?? []) {
      const p = vertexPos(id);
      g.circle(p.x, p.y, 15)
        .fill({ color: COLOURS.attack, alpha: 0.22 })
        .stroke({ color: COLOURS.attack, width: 2.8 });
    }
    for (const id of h.hexes ?? []) {
      const p = hexPos(id);
      g.poly(hexPoints(p.x, p.y, HEX_SIZE - 4))
        .fill({ color: COLOURS.hint, alpha: 0.14 })
        .stroke({ color: COLOURS.hint, width: 3, alpha: 0.9 });
    }
    for (const id of h.stacks ?? []) {
      const p = this.stackPos.get(id);
      if (p) g.circle(p.x, p.y, 23).stroke({ color: COLOURS.hint, width: 3 });
    }
    for (const id of h.attackStacks ?? []) {
      const p = this.stackPos.get(id);
      if (p) g.circle(p.x, p.y, 23).stroke({ color: COLOURS.attack, width: 3.2 });
    }
    if (h.focusVertex) this.drawCrosshair(g, vertexPos(h.focusVertex));
    const path = h.path ?? [];
    for (let i = 0; i + 1 < path.length; i++) {
      const a = vertexPos(path[i] as string);
      const b = vertexPos(path[i + 1] as string);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const n = Math.max(1, Math.round(len / 9));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        g.circle(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, 2.4).fill(COLOURS.hintPath);
      }
    }
    if (path.length > 0) {
      const last = vertexPos(path[path.length - 1] as string);
      g.circle(last.x, last.y, 7)
        .fill({ color: COLOURS.hintPath, alpha: 0.9 })
        .stroke({ color: COLOURS.ink, width: 1.5 });
      this.showPathLabel(h.pathLabel, last);
    } else {
      this.showPathLabel(undefined, { x: 0, y: 0 });
    }
    this.hintG.visible = true;
    this.redrawHover();
  }

  /** Red crosshair on the attack target the player picked. */
  private drawCrosshair(g: Graphics, p: { x: number; y: number }): void {
    g.circle(p.x, p.y, 19).stroke({ color: COLOURS.attack, width: 3 });
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      g.moveTo(p.x + dx * 14, p.y + dy * 14)
        .lineTo(p.x + dx * 25, p.y + dy * 25)
        .stroke({ color: COLOURS.attack, width: 3, cap: 'round' });
    }
  }

  /** "1.5 MP left" tag next to the end of the path preview. */
  private showPathLabel(text: string | undefined, at: { x: number; y: number }): void {
    const tag = this.pathTag;
    if (!text) {
      tag.visible = false;
      return;
    }
    if (tag.children.length === 0) {
      const bg = new Graphics();
      const label = new Text({
        text: '',
        style: { fontFamily: TEXT_FONT, fontWeight: '800', fontSize: 12, fill: 0xfff1a8 },
        resolution: 3,
      });
      label.anchor.set(0, 0.5);
      tag.addChild(bg, label);
    }
    const [bg, label] = tag.children as [Graphics, Text];
    label.text = text;
    label.position.set(8, 0);
    bg.clear()
      .roundRect(0, -10, label.width + 16, 20, 10)
      .fill({ color: 0x14110d, alpha: 0.86 })
      .stroke({ color: COLOURS.hintPath, width: 1.2 });
    tag.position.set(at.x + 14, at.y - 22);
    tag.visible = true;
  }

  private drawTarget(
    g: Graphics,
    sel: BoardSelection,
    colour: number,
    width: number,
    alpha: number,
  ): void {
    switch (sel.kind) {
      case 'vertex': {
        const p = vertexPos(sel.id);
        g.circle(p.x, p.y, 17).stroke({ color: colour, width, alpha });
        break;
      }
      case 'edge': {
        const s = edgeSegment(sel.id);
        g.moveTo(s.a.x, s.a.y)
          .lineTo(s.b.x, s.b.y)
          .stroke({ color: colour, width: 14 + width, alpha: alpha * 0.55, cap: 'round' });
        break;
      }
      case 'hex': {
        const p = hexPos(sel.id);
        g.poly(hexPoints(p.x, p.y, HEX_SIZE - 3)).stroke({
          color: colour,
          width,
          alpha,
          join: 'round',
        });
        break;
      }
      case 'stack': {
        const p = this.stackPos.get(sel.id);
        if (p) g.circle(p.x, p.y, 25).stroke({ color: colour, width, alpha });
        break;
      }
    }
  }

  private redrawSelection(): void {
    this.selectG.clear();
    if (this.selection) this.drawTarget(this.selectG, this.selection, COLOURS.selection, 3.5, 1);
  }

  private redrawHover(): void {
    this.hoverG.clear();
    const h = this.hover;
    if (h && !(this.selection && this.selection.kind === h.kind && this.selection.id === h.id)) {
      this.drawTarget(this.hoverG, h, COLOURS.hover, 2, 0.55);
    }
  }

  // ---------- input ----------

  private attachInput(canvas: HTMLCanvasElement): void {
    const local = (e: { clientX: number; clientY: number }) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      opts?: AddEventListenerOptions,
    ) => {
      canvas.addEventListener(type, fn as EventListener, opts);
      this.cleanups.push(() => canvas.removeEventListener(type, fn as EventListener));
    };

    on('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      const p = local(e);
      this.pointers.set(e.pointerId, p);
      if (this.pointers.size === 1) {
        this.downAt = p;
        this.dragging = false;
      } else {
        this.dragging = true; // second finger: pinch, never a click
        this.pinchDist = this.pointerSpread();
      }
      this.tween = undefined;
    });

    on('pointermove', (e) => {
      const p = local(e);
      const prev = this.pointers.get(e.pointerId);
      if (!prev) {
        if (e.pointerType === 'mouse') this.updateHover(p.x, p.y);
        return;
      }
      if (this.pointers.size >= 2) {
        const before = this.pointerCentre();
        this.pointers.set(e.pointerId, p);
        const after = this.pointerCentre();
        const spread = this.pointerSpread();
        let cam = panBy(this.camera, after.x - before.x, after.y - before.y);
        if (this.pinchDist > 0 && spread > 0) {
          cam = zoomAt(cam, this.viewport, after.x, after.y, spread / this.pinchDist, this.minZoom);
        }
        this.pinchDist = spread;
        this.camera = clampCamera(cam, this.bounds);
        this.applyCamera();
        return;
      }
      this.pointers.set(e.pointerId, p);
      if (!this.dragging && this.downAt) {
        if (Math.hypot(p.x - this.downAt.x, p.y - this.downAt.y) > DRAG_THRESHOLD) {
          this.dragging = true;
          canvas.style.cursor = 'grabbing';
        }
      }
      if (this.dragging) {
        this.camera = clampCamera(panBy(this.camera, p.x - prev.x, p.y - prev.y), this.bounds);
        this.applyCamera();
      }
    });

    const end = (e: PointerEvent, cancelled: boolean) => {
      const wasDown = this.pointers.delete(e.pointerId);
      if (!wasDown) return;
      if (this.pointers.size === 0) {
        if (!this.dragging && !cancelled && e.button === 0) {
          const p = local(e);
          this.callbacks.onSelect(this.pick(p.x, p.y));
        }
        this.dragging = false;
        this.downAt = undefined;
        canvas.style.cursor = this.hover ? 'pointer' : 'grab';
      } else {
        this.pinchDist = this.pointerSpread();
      }
    };
    on('pointerup', (e) => end(e, false));
    on('pointercancel', (e) => end(e, true));
    on('pointerleave', (e) => {
      if (e.pointerType === 'mouse' && this.hover) this.setHover(null);
    });

    on(
      'wheel',
      (e) => {
        e.preventDefault();
        const p = local(e);
        const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        const factor = Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0016));
        this.tween = undefined;
        this.camera = clampCamera(
          zoomAt(this.camera, this.viewport, p.x, p.y, factor, this.minZoom),
          this.bounds,
        );
        this.applyCamera();
      },
      { passive: false },
    );
    canvas.style.cursor = 'grab';
  }

  private pointerSpread(): number {
    const pts = [...this.pointers.values()];
    const a = pts[0];
    const b = pts[1];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private pointerCentre(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    for (const p of this.pointers.values()) {
      x += p.x;
      y += p.y;
    }
    const n = Math.max(1, this.pointers.size);
    return { x: x / n, y: y / n };
  }

  private pick(sx: number, sy: number): BoardSelection | null {
    const w = screenToWorld(this.camera, this.viewport, sx, sy);
    return hitTest(w, this.hit);
  }

  private updateHover(sx: number, sy: number): void {
    const sel = this.pick(sx, sy);
    const cur = this.hover;
    if (sel?.kind === cur?.kind && sel?.id === cur?.id) return;
    this.setHover(sel);
  }

  private setHover(sel: BoardSelection | null): void {
    this.hover = sel;
    this.app.canvas.style.cursor = sel ? 'pointer' : 'grab';
    this.redrawHover();
    this.callbacks.onHover(sel);
    this.requestRender();
  }

  // ---------- render loop ----------

  requestRender(): void {
    if (this.raf || this.destroyed || !this.ready) return;
    this.raf = requestAnimationFrame((now) => this.frame(now));
  }

  private pulsing(): boolean {
    const h = this.hints;
    return !!(
      this.selection ||
      h.vertices?.length ||
      h.edges?.length ||
      h.hexes?.length ||
      h.stacks?.length ||
      h.attackVertices?.length ||
      h.attackStacks?.length ||
      h.pillageEdges?.length ||
      h.path?.length
    );
  }

  private frame(now: number): void {
    this.raf = 0;
    if (this.destroyed || !this.ready) return;
    let again = false;
    if (this.tween) {
      const t = (performance.now() - this.tween.start) / this.tween.duration;
      this.camera = lerpCamera(this.tween.from, this.tween.to, easeOutCubic(t));
      if (t >= 1) this.tween = undefined;
      else again = true;
      this.applyCameraNoRender();
    }
    if (this.pulsing() && !prefersReducedMotion()) {
      const k = 0.5 + 0.5 * Math.sin(now / 280);
      this.hintG.alpha = 0.65 + 0.35 * k;
      this.selectG.alpha = 0.7 + 0.3 * k;
      again = true;
    } else {
      this.hintG.alpha = 1;
      this.selectG.alpha = 1;
    }
    this.app.render();
    if (again) this.requestRender();
  }

  /** applyCamera without scheduling another frame (used from inside the frame). */
  private applyCameraNoRender(): void {
    const raf = this.raf;
    this.raf = -1; // blocks requestRender while applying
    this.applyCamera();
    this.raf = raf;
  }

  /** Debug: pan and zoom continuously for `ms` and report the CPU cost of a frame. */
  benchmark(ms: number): Promise<BenchmarkResult> {
    return new Promise((resolve) => {
      const start = performance.now();
      const origin = { ...this.camera };
      let frames = 0;
      let total = 0;
      let max = 0;
      const step = () => {
        const now = performance.now();
        const t = (now - start) / 1000;
        if (now - start >= ms || this.destroyed) {
          this.camera = origin;
          this.applyCamera();
          resolve({
            frames,
            cpuAvgMs: frames ? total / frames : 0,
            cpuMaxMs: max,
            visibleObjects: this.visibleObjects,
            totalObjects: this.cullList.length,
          });
          return;
        }
        const t0 = performance.now();
        this.camera = clampCamera(
          {
            x: origin.x + Math.cos(t * 1.3) * 500,
            y: origin.y + Math.sin(t * 1.7) * 350,
            zoom: clamp(origin.zoom * (0.8 + 0.5 * Math.sin(t * 0.9)), this.minZoom, MAX_ZOOM),
          },
          this.bounds,
        );
        this.raf = -1;
        this.applyCamera();
        this.raf = 0;
        this.app.render();
        const cost = performance.now() - t0;
        total += cost;
        max = Math.max(max, cost);
        frames++;
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }
}
