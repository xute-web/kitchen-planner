import { validDistance, wallLength } from './plan';
import type { KitchenPlan, Wall } from './plan';
import { overlaps } from './layout';
import type { Footprint } from './layout';

export type Heights = typeof defaultHeights;
export const defaultHeights = { ceiling: 2600, windowBase: 900, windowHeight: 1300, doorHeight: 2050 };
export const upperCatalog = {
  cupboard: { name: 'Навесной шкаф', width: 600, height: 800, depth: 370 },
  hood: { name: 'Вытяжка', width: 600, height: 215, depth: 387 },
};
export interface UpperUnit {
  kind: keyof typeof upperCatalog;
  wall: Wall;
  offset: number;
  base: number;
  width?: number;
  height?: number;
  depth?: number;
}

export function upperSize(unit: UpperUnit) {
  const defaults = upperCatalog[unit.kind];
  return { width: unit.width ?? defaults.width, height: unit.height ?? defaults.height, depth: unit.depth ?? defaults.depth };
}

export function roomHeightIssue(heights: Heights) {
  if (!validDistance(heights.ceiling) || !validDistance(heights.windowBase, 0)
    || !validDistance(heights.windowHeight) || !validDistance(heights.doorHeight)) {
    return 'Проверьте высоту потолка, окна и двери.';
  }
  if (heights.windowBase + heights.windowHeight > heights.ceiling || heights.doorHeight > heights.ceiling) {
    return 'Окно и дверь должны помещаться ниже потолка.';
  }
  return '';
}

export function upperError(plan: KitchenPlan, heights: Heights, unit: UpperUnit, others: UpperUnit[]) {
  const heightIssue = roomHeightIssue(heights);
  if (heightIssue) return heightIssue;
  const size = upperSize(unit);
  if (!Object.values(size).every(value => validDistance(value))) return 'Введите ширину, высоту и глубину в целых миллиметрах больше нуля.';
  if (!validDistance(unit.offset, 0) || !validDistance(unit.base, 0)) return 'Введите отступ и высоту в целых миллиметрах.';
  const face = { x: unit.offset, y: unit.base, width: size.width, height: size.height };
  if (unit.offset < 0 || unit.base < 0 || unit.offset + size.width > wallLength(plan.room, unit.wall)
    || unit.base + size.height > heights.ceiling || size.depth > wallLength(plan.room, unit.wall === 'north' || unit.wall === 'south' ? 'west' : 'north')) {
    return 'Модуль не помещается на стене по ширине, глубине или высоте.';
  }
  for (const [kind, opening] of Object.entries(plan.openings)) {
    if (opening.wall === unit.wall && overlaps(face, {
      x: opening.offset, width: opening.width,
      y: kind === 'window' ? heights.windowBase : 0,
      height: kind === 'window' ? heights.windowHeight : heights.doorHeight,
    })) return 'Модуль перекрывает окно или дверь.';
  }
  if (others.some(other => {
    const footprint = upperFootprint(plan, other);
    const otherSize = upperSize(other);
    return unit.base < other.base + otherSize.height && other.base < unit.base + size.height
      && overlaps(upperFootprint(plan, unit), footprint);
  })) return 'Модуль пересекается с другим верхним модулем.';
  return '';
}

export function upperFootprint(plan: KitchenPlan, unit: UpperUnit) {
  const size = upperSize(unit);
  const horizontal = unit.wall === 'north' || unit.wall === 'south';
  return {
    x: horizontal ? unit.offset : unit.wall === 'east' ? plan.room.length - size.depth : 0,
    y: horizontal ? unit.wall === 'south' ? plan.room.width - size.depth : 0 : unit.offset,
    width: horizontal ? size.width : size.depth,
    height: horizontal ? size.depth : size.width,
  };
}

export function findUpperPosition(plan: KitchenPlan, heights: Heights, draft: UpperUnit, others: UpperUnit[]) {
  const span = upperSize(draft).width;
  const limit = wallLength(plan.room, draft.wall) - span;
  if (!validDistance(draft.offset, 0) || !validDistance(limit, 0)) return null;
  const candidates = new Set([draft.offset, 0, limit]);
  for (const opening of Object.values(plan.openings)) {
    if (opening.wall !== draft.wall) continue;
    candidates.add(opening.offset - span);
    candidates.add(opening.offset + opening.width);
  }
  const horizontal = draft.wall === 'north' || draft.wall === 'south';
  for (const other of others) {
    const box = upperFootprint(plan, other);
    const start = horizontal ? box.x : box.y;
    candidates.add(start - span);
    candidates.add(start + (horizontal ? box.width : box.height));
  }
  return [...candidates].filter(offset => offset >= 0 && offset <= limit)
    .sort((a, b) => Math.abs(a - draft.offset) - Math.abs(b - draft.offset))
    .map(offset => ({ ...draft, offset }))
    .find(unit => !upperError(plan, heights, unit, others)) ?? null;
}

export function hoodAboveCooktop(plan: KitchenPlan, cooktop: Footprint, base: number): UpperUnit | null {
  const rotation = cooktop.rotation ?? 0;
  const wall = rotation === 90 ? 'east' : rotation === 180 ? 'south' : rotation === 270 ? 'west' : 'north';
  const { length, width } = plan.room;
  const distance = wall === 'north' ? cooktop.y : wall === 'south' ? width - cooktop.y - cooktop.height
    : wall === 'west' ? cooktop.x : length - cooktop.x - cooktop.width;
  if (distance < 0 || distance > 20) return null;
  const horizontal = wall === 'north' || wall === 'south';
  const center = horizontal ? cooktop.x + cooktop.width / 2 : cooktop.y + cooktop.height / 2;
  return { kind: 'hood', wall, offset: Math.round(center - upperCatalog.hood.width / 2), base };
}
