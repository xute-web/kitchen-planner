import { createModule, getFootprint, moduleSpecs } from './modules';
import type { KitchenModule } from './modules';
import { validatePlan, wallNames } from './plan';
import type { KitchenPlan, Wall } from './plan';

export type LayoutMode = 'straight' | 'corner';
export interface Footprint { x: number; y: number; width: number; height: number; kind?: ModuleKind; rotation?: number; corner?: Wall; model?: KitchenModule }

function entrance(plan: KitchenPlan) {
  const { length: w, width: h } = plan.room;
  const door = plan.openings.door;
  const horizontal = door.wall === 'north' || door.wall === 'south';
  const s = door.width;
  return {
    x: horizontal ? door.offset : door.wall === 'east' ? w - s : 0,
    y: horizontal ? (door.wall === 'south' ? h - s : 0) : door.offset,
    width: horizontal ? door.width : s,
    height: horizontal ? s : door.width,
  };
}

function overlapsDoorSweep(plan: KitchenPlan, module: Footprint, entry = entrance(plan)) {
  const { wall, width: radius } = plan.openings.door;
  const hingeX = entry.x + (wall === 'east' ? radius : 0);
  const hingeY = entry.y + (wall === 'south' || wall === 'west' ? radius : 0);
  return outline(module).some(part => {
    if (!overlaps(part, entry)) return false;
    // The closest point of the part to the hinge must lie within the drawn quarter-circle.
    const dx = Math.max(part.x - hingeX, 0, hingeX - part.x - part.width);
    const dy = Math.max(part.y - hingeY, 0, hingeY - part.y - part.height);
    return dx * dx + dy * dy < radius * radius;
  });
}

export function placementCheck(plan: KitchenPlan) {
  const entry = entrance(plan);
  return (m: Footprint) => m.x >= 0 && m.y >= 0 && m.x + m.width <= plan.room.length
    && m.y + m.height <= plan.room.width && !overlapsDoorSweep(plan, m, entry);
}

export function overlaps(a: Footprint, b: Footprint) {
  return outline(a).some(p => outline(b).some(q => p.x < q.x + q.width && p.x + p.width > q.x
    && p.y < q.y + q.height && p.y + p.height > q.y));
}

export function outline(module: Footprint): Footprint[] {
  if (module.kind !== 'cornerL') return [module];
  const { x, y, width, height, corner } = module;
  const depth = module.model?.armWidth ?? 560;
  const bottom = corner === 'south' || corner === 'west';
  const right = corner === 'east' || corner === 'south';
  return [
    { x, y: bottom ? y + height - depth : y, width, height: depth },
    { x: right ? x + width - depth : x, y: bottom ? y : y + depth, width: depth, height: height - depth },
  ];
}


export function pointInModule(module: Footprint, x: number, y: number) {
  return outline(module).some(part => x >= part.x && x <= part.x + part.width && y >= part.y && y <= part.y + part.height);
}

export function openingZone(box: Footprint): Footprint | null {
  const module = box.model;
  if (!module) return null;
  const handle = module.handle;
  const { x, y, width, height } = box;
  if (box.kind === 'cornerL') {
    if (!handle.has) return null;
    const arm = module.armWidth ?? 560;
    const corner = box.corner ?? 'north';
    return { x: corner === 'east' || corner === 'south' ? x : x + arm,
      y: corner === 'south' || corner === 'west' ? y : y + arm, width: width - arm, height: height - arm };
  }
  const drawers = handle.kind === 'drawers' || handle.kind === 'door+drawers';
  const door = handle.kind === 'door' || handle.kind === 'door+drawers';
  const reach = Math.max(drawers || box.kind === 'push' ? module.drawerReach ?? 450 : 0,
    door ? Math.ceil(module.width / (module.width >= 800 ? 2 : 1)) : 0);
  if (!reach) return null;
  switch (box.rotation) {
    case 90: return { x: x - reach, y, width: reach, height };
    case 180: return { x, y: y - reach, width, height: reach };
    case 270: return { x: x + width, y, width: reach, height };
    default: return { x, y: y + height, width, height: reach };
  }
}

export function moduleIssue(plan: KitchenPlan, candidate: Footprint, others: Footprint[]) {
  if (!placementCheck(plan)(candidate)) return 'Модуль выходит за границы или перекрывает вход.';
  const zone = openingZone(candidate);
  if (zone && (zone.x < 0 || zone.y < 0 || zone.x + zone.width > plan.room.length
    || zone.y + zone.height > plan.room.width)) return 'Ручка/дверца упирается в стену.';
  if (zone && overlapsDoorSweep(plan, zone)) return 'Зона открывания перекрывает вход.';
  for (const other of others) {
    const name = catalog[other.kind ?? 'cabinet'].name;
    if (overlaps(candidate, other)) return `Модуль пересекается с «${name}».`;
    const otherZone = openingZone(other);
    if ((zone && overlaps(zone, other)) || (otherZone && overlaps(otherZone, candidate))) {
      return `Ручка/дверца упирается в «${name}».`;
    }
    const hasDrawers = (box: Footprint) => box.model?.handle.kind.includes('drawers');
    if (hasDrawers(candidate) && hasDrawers(other)
      && ((candidate.rotation ?? 0) + 180) % 360 === (other.rotation ?? 0)
      && zone && otherZone && overlaps(zone, otherZone)) {
      const rotation = candidate.rotation ?? 0;
      const gap = rotation === 90 || rotation === 270
        ? Math.max(candidate.x, other.x) - Math.min(candidate.x + candidate.width, other.x + other.width)
        : Math.max(candidate.y, other.y) - Math.min(candidate.y + candidate.height, other.y + other.height);
      if (gap < 900) return 'Между встречными ящиками нужно 900 мм.';
    }
  }
  return '';
}

export function resizeSnapEdges(plan: KitchenPlan, original: Footprint, neighbors: Footprint[], horizontal: boolean) {
  const overlapsAxis = (box: Footprint) => horizontal
    ? box.y < original.y + original.height && box.y + box.height > original.y
    : box.x < original.x + original.width && box.x + box.width > original.x;
  return [0, horizontal ? plan.room.length : plan.room.width,
    ...[entrance(plan), ...neighbors.flatMap(outline)].filter(overlapsAxis).flatMap(box =>
      horizontal ? [box.x, box.x + box.width] : [box.y, box.y + box.height])];
}

export const gridStep = 10;
const snapDistance = 20;
export const catalog = moduleSpecs;
export type ModuleKind = keyof typeof moduleSpecs;
export const moduleKinds = (Object.keys(catalog) as ModuleKind[]).filter(kind => !['filler', 'cornerL', 'cornerBlind'].includes(kind));
export const widthsFor = (kind: ModuleKind) => {
  if (kind === 'cabinet' || kind === 'push') return [300, 400, 450, 500, 600, 800];
  if (kind === 'drawers') return [400, 500, 600, 800, 900];
  const { minWidth, maxWidth, width } = catalog[kind];
  return [...new Set([minWidth, width, maxWidth])].sort((a, b) => a - b);
};
export const hasStandardWidths = (kind: ModuleKind) => catalog[kind].minWidth !== catalog[kind].maxWidth
  && kind !== 'cornerL' && kind !== 'filler';

export function makeModule(kind: ModuleKind, width: number = catalog[kind].width): Footprint {
  return getFootprint(createModule(kind, width));
}
export function keepInside(plan: KitchenPlan, module: Footprint): Footprint | null {
  const maxX = plan.room.length - module.width;
  const maxY = plan.room.width - module.height;
  if (!(maxX >= 0 && maxY >= 0)) return null;
  const snap = (value: number, max: number) =>
    Math.max(0, Math.min(Math.round(value / gridStep), Math.floor(max / gridStep))) * gridStep;
  return { ...module, x: snap(module.x, maxX), y: snap(module.y, maxY) };
}

export function snapToNeighbors(module: Footprint, neighbors: Footprint[]) {
  let dx = snapDistance + 1;
  let dy = snapDistance + 1;
  for (const other of neighbors) {
    if (module.y < other.y + other.height && module.y + module.height > other.y) {
      for (const gap of [other.x + other.width - module.x, other.x - module.x - module.width]) {
        if (Math.abs(gap) < Math.abs(dx)) dx = gap;
      }
    }
    if (module.x < other.x + other.width && module.x + module.width > other.x) {
      for (const gap of [other.y + other.height - module.y, other.y - module.y - module.height]) {
        if (Math.abs(gap) < Math.abs(dy)) dy = gap;
      }
    }
  }
  return { ...module, x: module.x + (Math.abs(dx) <= snapDistance ? dx : 0), y: module.y + (Math.abs(dy) <= snapDistance ? dy : 0) };
}

export function snapToWalls(plan: KitchenPlan, module: Footprint) {
  const right = plan.room.length - module.width;
  const bottom = plan.room.width - module.height;
  const x = Math.abs(module.x) <= snapDistance ? 0 : Math.abs(module.x - right) <= snapDistance ? right : module.x;
  const y = Math.abs(module.y) <= snapDistance ? 0 : Math.abs(module.y - bottom) <= snapDistance ? bottom : module.y;
  return { ...module, x, y };
}

export function faceRoomAtWall(plan: KitchenPlan, box: Footprint): Footprint {
  if (box.kind === 'cornerL' || box.kind === 'cornerBlind' || box.kind === 'filler') return box;
  const { length, width } = plan.room;
  const contacts = [
    { gap: Math.abs(box.y), rotation: 0 },
    { gap: Math.abs(length - box.x - box.width), rotation: 90 },
    { gap: Math.abs(width - box.y - box.height), rotation: 180 },
    { gap: Math.abs(box.x), rotation: 270 },
  ];
  const touching = contacts.filter(side => side.gap <= 1);
  if (!touching.length || touching.some(side => side.rotation === (box.rotation ?? 0))) return box;
  const rotation = touching[0].rotation;
  const turned = (rotation - (box.rotation ?? 0)) % 180 !== 0;
  const w = turned ? box.height : box.width;
  const h = turned ? box.width : box.height;
  const x = rotation === 270 ? 0 : rotation === 90 ? length - w : Math.max(0, Math.min(length - w, box.x));
  const y = rotation === 0 ? 0 : rotation === 180 ? width - h : Math.max(0, Math.min(width - h, box.y));
  return { ...box, rotation, width: w, height: h, x, y };
}

export function rotateModule(module: Footprint): Footprint {
  const nextCorner = { north: 'east', east: 'south', south: 'west', west: 'north' } as const;
  return {
    ...module, width: module.height, height: module.width, rotation: ((module.rotation ?? 0) + 90) % 360,
    corner: module.kind === 'cornerL' ? nextCorner[module.corner ?? 'north'] : module.corner,
  };
}

const isHorizontal = (wall: Wall) => wall === 'north' || wall === 'south';

export interface ArrangementOptions {
  fill?: boolean;
  corner?: 'cornerL' | 'cornerBlind';
  end?: 'start' | 'end';
  locked?: Footprint[];
}

export function arrange(
  plan: KitchenPlan, mode: LayoutMode, wall: Wall, requested: (ModuleKind | Footprint)[], offset = 0,
  options: ArrangementOptions = {},
) {
  const failure = (message: string) => ({ modules: [] as Footprint[], message });
  if (!validatePlan(plan).valid) return failure('Исправьте размеры и проёмы.');
  if (!requested.length) return failure('Укажите количество модулей.');
  const { length, width } = plan.room;
  const entry = entrance(plan);
  const parts = requested.map(item => typeof item === 'string' ? makeModule(item) : item);
  const dimension = (side: Wall) => isHorizontal(side) ? length : width;
  const angle = { north: 0, east: 90, south: 180, west: 270 };
  const runWidth = (part: Footprint) => part.rotation === 90 || part.rotation === 270 ? part.height : part.width;

  function at(part: Footprint, side: Wall, start: number) {
    const horizontal = isHorizontal(side);
    const span = runWidth(part);
    const depth = part.rotation === 90 || part.rotation === 270 ? part.width : part.height;
    return { ...part,
      x: horizontal ? start : side === 'east' ? length - depth : 0,
      y: horizontal ? side === 'south' ? width - depth : 0 : start,
      width: horizontal ? span : depth,
      height: horizontal ? depth : span,
      rotation: angle[side],
    };
  }

  function segments(side: Wall) {
    const limit = dimension(side);
    const horizontal = isHorizontal(side);
    const strip = at(makeModule('filler', limit), side, 0);
    if (!overlaps(strip, entry)) return [[0, limit]];
    const begin = horizontal ? entry.x : entry.y;
    const end = begin + (horizontal ? entry.width : entry.height);
    return [[0, begin], [end, limit]].filter(([a, b]) => b > a);
  }

  function run(items: Footprint[], side: Wall, start: number, end: number, reverse: boolean) {
    let cursor = reverse ? end : start;
    let total = 0;
    const modules = items.map(part => {
      const span = runWidth(part);
      const position = reverse ? cursor - span : cursor;
      cursor += reverse ? -span : span;
      total += span;
      return at(part, side, position);
    });
    const remainder = end - start - total;
    if (remainder < 0) return null;
    if (options.fill && remainder && remainder < 300) {
      modules.push(at(makeModule('filler', remainder), side, reverse ? start : cursor));
    }
    const extra = remainder ? ` + ${remainder} мм ${options.fill && remainder < 300 ? 'под добор' : 'свободно'}` : '';
    return { modules, label: `${wallNames[side]} стена — ${total} мм${extra}` };
  }

  function result(modules: Footprint[], labels: string[]) {
    const locked = options.locked ?? [];
    if (!modules.every((module, i) => !moduleIssue(plan, module, [...locked, ...modules.filter((_, j) => j !== i)]))) return null;
    return { modules: [...locked, ...modules], message: labels.join(' · ') };
  }

  if (mode === 'straight') {
    let available = 0;
    for (const [a, b] of segments(wall)) {
      const start = Math.max(offset, a);
      available = Math.max(available, b - start);
      const row = run(parts, wall, start, b, false);
      const candidate = row && result(row.modules, [row.label]);
      if (candidate) return candidate;
    }
    const needed = parts.reduce((sum, part) => sum + runWidth(part), 0);
    return failure(`${wallNames[wall]} стена — не хватает ${Math.max(0, needed - available)} мм. Доступно ${available} мм.`);
  }

  const horizontal = isHorizontal(wall);
  const sides: Wall[] = horizontal ? ['west', 'east'] : ['north', 'south'];
  const allEnds = options.end ? [options.end === 'start' ? 0 : 1] : [0, 1];
  let shortage = Infinity;
  for (const index of allEnds) {
    const side = sides[index];
    const right = wall === 'east' || side === 'east';
    const bottom = wall === 'south' || side === 'south';
    const corner = makeModule(options.corner ?? 'cornerL');
    const cornerDepth = corner.height;
    const cornerWidth = corner.width;
    const cornerPart = {
      ...at(corner, wall, index ? dimension(wall) - cornerWidth : 0),
      x: right ? length - (horizontal ? cornerWidth : cornerDepth) : 0,
      y: bottom ? width - (horizontal ? cornerDepth : cornerWidth) : 0,
      width: horizontal ? cornerWidth : cornerDepth,
      height: horizontal ? cornerDepth : cornerWidth,
      corner: (bottom ? (right ? 'south' : 'west') : (right ? 'east' : 'north')) as Wall,
    };
    const reverseSide = wall === 'south' || wall === 'east';
    const mainSegment = segments(wall).find(([a, b]) => index ? b === dimension(wall) : a === 0);
    const sideSegment = segments(side).find(([a, b]) => reverseSide ? b === dimension(side) : a === 0);
    if (!mainSegment || !sideSegment) continue;
    const [mainStart, mainEnd] = mainSegment;
    const [sideStart, sideEnd] = sideSegment;
    const mainGap = (cornerPart ? cornerWidth : 0) + offset;
    const sideGap = cornerDepth + offset;
    for (let split = parts.length - 1; split > 0; split--) {
      const mainMissing = Math.max(0, parts.slice(0, split).reduce((sum, part) => sum + runWidth(part), 0) - (mainEnd - mainStart - mainGap));
      const sideMissing = Math.max(0, parts.slice(split).reduce((sum, part) => sum + runWidth(part), 0) - (sideEnd - sideStart - sideGap));
      shortage = Math.min(shortage, mainMissing + sideMissing);
      const row = run(parts.slice(0, split), wall, mainStart + (index ? 0 : mainGap), mainEnd - (index ? mainGap : 0), !!index);
      const leg = run(parts.slice(split), side, sideStart + (reverseSide ? 0 : sideGap), sideEnd - (reverseSide ? sideGap : 0), reverseSide);
      if (!row || !leg) continue;
      const cornerModules = cornerPart ? [cornerPart] : [];
      const labels = cornerPart ? [`Угол — ${cornerWidth} × ${cornerDepth} мм`] : [];
      const candidate = result([...cornerModules, ...row.modules, ...leg.modules], [...labels, row.label, leg.label]);
      if (candidate) return candidate;
    }
  }
  const missing = Number.isFinite(shortage) && shortage > 0 ? ` Не хватает как минимум ${shortage} мм.` : '';
  return failure(`Набор не помещается на стене «${wallNames[wall]}» и смежной стене.${missing} Выберите другой угол или уменьшите ширину набора.`);
}
export function shiftGroup(plan: KitchenPlan, modules: Footprint[], wall: Wall, distance: number) {
  const horizontal = isHorizontal(wall);
  const fits = placementCheck(plan);
  const shifted = modules.map(module => ({
    ...module, x: module.x + (horizontal ? distance : 0), y: module.y + (horizontal ? 0 : distance),
  }));
  return shifted.every((module, index) => fits(module)
    && !moduleIssue(plan, module, shifted.filter((_, i) => index !== i))) ? shifted : null;
}

export function findFreePosition(plan: KitchenPlan, module: Footprint, modules: Footprint[]) {
  const door = plan.openings.door;
  const fits = placementCheck(plan);
  const up = (distance: number) => Math.ceil(distance / gridStep) * gridStep;
  const eastOfDoor = isHorizontal(door.wall) ? door.offset + door.width : door.width;
  const southOfDoor = isHorizontal(door.wall) ? door.width : door.offset + door.width;
  const columns = [0, up(eastOfDoor), ...modules.map(other => up(other.x + other.width))];
  const rows = [0, up(southOfDoor), ...modules.map(other => up(other.y + other.height))];
  const orderedColumns = [...new Set(columns)].sort((a, b) => a - b);
  for (const y of [...new Set(rows)].sort((a, b) => a - b)) {
    for (const x of orderedColumns) {
      const candidate = faceRoomAtWall(plan, { ...module, x, y });
      if (fits(candidate) && !moduleIssue(plan, candidate, modules)) return candidate;
    }
  }
  return null;
}

export function nearestFreePosition(plan: KitchenPlan, target: Footprint, modules: Footprint[]) {
  const fits = placementCheck(plan);
  const bounded = keepInside(plan, target);
  if (!bounded) return null;
  const xs = new Set([bounded.x]);
  const ys = new Set([bounded.y]);
  const maxX = plan.room.length - target.width;
  const maxY = plan.room.width - target.height;
  const include = (values: Set<number>, value: number, max: number) => {
    for (const rounded of [Math.floor(value / gridStep), Math.ceil(value / gridStep)]) {
      values.add(Math.max(0, Math.min(rounded, Math.floor(max / gridStep))) * gridStep);
    }
  };
  const targetZone = openingZone(target);
  const obstacles = [entrance(plan), ...modules, ...modules.flatMap(box => openingZone(box) ?? [])];
  for (const obstacle of obstacles.flatMap(outline)) {
    for (const part of [...outline(target), ...(targetZone ? [targetZone] : [])]) {
      include(xs, obstacle.x - (part.x - target.x) - part.width, maxX);
      include(xs, obstacle.x + obstacle.width - (part.x - target.x), maxX);
      include(ys, obstacle.y - (part.y - target.y) - part.height, maxY);
      include(ys, obstacle.y + obstacle.height - (part.y - target.y), maxY);
    }
  }
  let best: Footprint | null = null;
  let distance = Infinity;
  for (const x of xs) {
    for (const y of ys) {
      const candidate = faceRoomAtWall(plan, { ...target, x, y });
      const score = (candidate.x - target.x) ** 2 + (candidate.y - target.y) ** 2;
      if (score < distance && fits(candidate) && !moduleIssue(plan, candidate, modules)) {
        best = candidate;
        distance = score;
      }
    }
  }
  return best;
}
