import type { KitchenPlan, Wall } from './plan';
import type { Footprint, ModuleKind } from './layout';

export type Rotation = 0 | 90 | 180 | 270;
export type ModuleType = 'base' | 'corner' | 'sink' | 'dishwasher' | 'oven' | 'hob' | 'fridge' | 'tall' | 'countertop';
export interface Handle {
  has: boolean;
  kind: 'none' | 'door' | 'drawers' | 'door+drawers';
  drawersCount: number;
  side: 'left' | 'right' | 'center';
}
export interface KitchenModule {
  id: string;
  kind: ModuleKind;
  type: ModuleType;
  name: string;
  width: number;
  depth: number;
  minWidth: number;
  maxWidth: number;
  minDepth: number;
  maxDepth: number;
  resizable: { w: boolean; d: boolean };
  handle: Handle;
  rotation: Rotation;
  x: number;
  y: number;
  corner?: Wall;
  armWidth?: number;
  drawerReach?: number;
  locked?: boolean;
}

const spec = (name: string, width: number, minWidth: number, maxWidth: number, type: ModuleType,
  handle: Handle['kind'] = 'none', depth = 560, minDepth = 510, maxDepth = 600) =>
  ({ name, width, depth, minWidth, maxWidth, minDepth, maxDepth, type, handle });

export const moduleSpecs = {
  cabinet: spec('Тумба с дверцей', 600, 300, 800, 'base', 'door'),
  drawers: spec('Тумба с ящиками', 400, 400, 900, 'base', 'drawers'),
  mixed: spec('Тумба с ящиком и дверцей', 600, 400, 800, 'base', 'door+drawers'),
  push: spec('Тумба без ручек', 600, 300, 800, 'base'),
  sink: spec('Мойка', 600, 600, 1000, 'sink'),
  dishwasher: spec('ПММ', 450, 450, 450, 'dishwasher', 'none', 560, 560, 560),
  dishwasherWide: spec('ПММ', 600, 600, 600, 'dishwasher', 'none', 560, 560, 560),
  oven: spec('Духовка', 600, 600, 600, 'oven', 'none', 560, 560, 560),
  hob: spec('Плита', 600, 500, 600, 'hob'),
  fridge: spec('Холодильник', 600, 600, 600, 'fridge', 'none', 600, 600, 600),
  fridgeCompact: spec('Холодильник компактный', 550, 550, 550, 'fridge', 'none', 580, 580, 580),
  fridgeWide: spec('Холодильник широкий', 700, 700, 700, 'fridge', 'none', 680, 680, 680),
  fridgeDouble: spec('Холодильник двухдверный', 900, 900, 900, 'fridge', 'none', 730, 730, 730),
  worktop: spec('Столешница', 800, 300, 1200, 'countertop'),
  tall: spec('Пенал', 600, 400, 800, 'tall', 'door'),
  filler: spec('Добор', 50, 1, 299, 'countertop'),
  cornerL: spec('уг. шкафчик', 900, 900, 1000, 'corner', 'door', 900, 900, 1000),
  cornerBlind: spec('уг. шкафчик (глухой)', 1000, 1000, 1000, 'corner', 'none', 600, 600, 600),
} as const;

export function createModule(kind: ModuleKind, width = moduleSpecs[kind].width, id = ''): KitchenModule {
  const { name, depth, minWidth, maxWidth, minDepth, maxDepth, type, handle } = moduleSpecs[kind];
  return { id, kind, type, name, width, depth, minWidth, maxWidth, minDepth, maxDepth,
    resizable: { w: minWidth !== maxWidth, d: minDepth !== maxDepth },
    handle: { kind: handle, has: handle !== 'none', drawersCount: handle === 'drawers' ? 2 : 1, side: 'right' },
    rotation: 0, x: 0, y: 0, ...(kind === 'cornerL' ? { armWidth: 560 } : {}) };
}

function sideways(rotation: number) { return rotation === 90 || rotation === 270; }

export function getFootprint(module: KitchenModule): Footprint {
  return {
    x: module.x, y: module.y, width: sideways(module.rotation) ? module.depth : module.width,
    height: sideways(module.rotation) ? module.width : module.depth,
    kind: module.kind, rotation: module.rotation, corner: module.corner, model: module,
  };
}

export function fromFootprint(box: Footprint, id = ''): KitchenModule {
  const kind = box.kind ?? 'cabinet';
  const rotation = (box.rotation ?? 0) as Rotation;
  const model = box.model ?? createModule(kind, undefined, id);
  return { ...model, name: moduleSpecs[kind].name, id: model.id || id,
    x: box.x, y: box.y, rotation, corner: box.corner,
    width: sideways(rotation) ? box.height : box.width, depth: sideways(rotation) ? box.width : box.height };
}

export function migrateModule(module: KitchenModule | Footprint, id: string) {
  if ('depth' in module) {
    const { name: _legacyName, ...data } = module;
    return { ...data, id: data.id || id, name: moduleSpecs[data.kind].name };
  }
  return fromFootprint(module, id);
}

export function angleAfter(rotation: number, delta: number) {
  return ((rotation + delta) % 360) as Rotation;
}

export function tryRotation(
  plan: KitchenPlan, original: Footprint, valid: (candidate: Footprint) => boolean,
  turn: (module: Footprint) => Footprint,
) {
  let rotated = original;
  for (const degrees of [90, 180, 270]) {
    rotated = turn(rotated);
    const maxX = plan.room.length - rotated.width;
    const maxY = plan.room.width - rotated.height;
    if (maxX < 0 || maxY < 0) continue;
    const candidate = { ...rotated,
      x: Math.max(0, Math.min(maxX, Math.round(original.x + (original.width - rotated.width) / 2))),
      y: Math.max(0, Math.min(maxY, Math.round(original.y + (original.height - rotated.height) / 2))) };
    if (valid(candidate)) return { module: candidate, degrees };
  }
  return { module: original, degrees: 0 };
}

export function resizeModule(module: KitchenModule, width: number, depth: number) {
  const clamp = (value: number, current: number, min: number, max: number) =>
    Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : current;
  return { ...module,
    width: module.resizable.w ? clamp(width, module.width, module.minWidth, module.maxWidth) : module.width,
    depth: module.resizable.d ? clamp(depth, module.depth, module.minDepth, module.maxDepth) : module.depth,
  };
}

export type ResizeEdge = 'left' | 'right' | 'top' | 'bottom';

export function resizeFromEdge(
  original: Footprint, edge: ResizeEdge, movement: number, valid: (candidate: Footprint) => boolean, snapEdges: number[] = [],
) {
  const horizontal = edge === 'left' || edge === 'right';
  const negative = edge === 'left' || edge === 'top';
  const model = fromFootprint(original);
  const widthAxis = horizontal !== sideways(model.rotation);
  const before = widthAxis ? model.width : model.depth;
  const startEdge = horizontal ? original.x + (negative ? 0 : original.width)
    : original.y + (negative ? 0 : original.height);
  const target = startEdge + movement;
  const closest = snapEdges.reduce((best, edge) => Math.abs(edge - target) < Math.abs(best - target) ? edge : best, Infinity);
  const travel = Math.abs(closest - target) <= 20 ? closest - startEdge : Math.round(movement / 10) * 10;
  const size = before + travel * (negative ? -1 : 1);
  const desired = resizeModule(model, widthAxis ? size : model.width, widthAxis ? model.depth : size);
  const limit = widthAxis ? desired.width : desired.depth;
  const direction = Math.sign(limit - before);
  let best = original;
  let current = before;
  while (current !== limit) {
    current += direction * Math.min(10, Math.abs(limit - current));
    const box = getFootprint(resizeModule(model, widthAxis ? current : model.width, widthAxis ? model.depth : current));
    if (negative && horizontal) box.x = original.x + original.width - box.width;
    if (negative && !horizontal) box.y = original.y + original.height - box.height;
    if (!valid(box)) break;
    best = box;
  }
  return best;
}
