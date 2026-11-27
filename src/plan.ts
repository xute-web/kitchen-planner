export const wallNames = {
  north: 'Верхняя', east: 'Правая', south: 'Нижняя', west: 'Левая',
} as const;

export const openingNames = { window: 'Окно', door: 'Дверь' } as const;
export type Wall = keyof typeof wallNames;
export type OpeningKind = keyof typeof openingNames;

export interface Opening {
  wall: Wall;
  width: number;
  offset: number;
}

export interface KitchenPlan {
  version: 1;
  room: { length: number; width: number };
  openings: Record<OpeningKind, Opening>;
}

export const initialPlan: KitchenPlan = {
  version: 1,
  room: { length: 4200, width: 3200 },
  openings: {
    window: { wall: 'north', width: 1400, offset: 1100 },
    door: { wall: 'west', width: 900, offset: 1900 },
  },
};

export function validDistance(value: number, minimum = 1) {
  return Number.isSafeInteger(value) && value >= minimum;
}

export function wallLength(room: KitchenPlan['room'], wall: Wall) {
  return wall === 'north' || wall === 'south' ? room.length : room.width;
}

// Horizontal walls start on the left. Vertical walls start at the top.
export function wallPoint(room: KitchenPlan['room'], wall: Wall, distance: number) {
  switch (wall) {
    case 'north': return { x: distance, y: 0 };
    case 'south': return { x: distance, y: room.width };
    case 'west': return { x: 0, y: distance };
    case 'east': return { x: room.length, y: distance };
  }
}

export function validatePlan(plan: KitchenPlan) {
  const { room, openings } = plan;
  const roomValid = validDistance(room.length) && validDistance(room.width);
  const errors: Record<OpeningKind, string[]> = { window: [], door: [] };
  const finish = (opening: Opening) => opening.offset + opening.width;

  for (const kind of ['window', 'door'] as const) {
    const opening = openings[kind];
    const length = wallLength(room, opening.wall);
    if (!validDistance(opening.width)) errors[kind].push('Укажите целую ширину больше 0 мм.');
    if (!validDistance(opening.offset, 0)) errors[kind].push('Укажите целый отступ от 0 мм.');
    if (!errors[kind].length && validDistance(length) && finish(opening) > length) {
      const maxOffset = length - opening.width;
      const fix = maxOffset >= 0
        ? `Уменьшите отступ до ${maxOffset} мм или меньше.`
        : `При отступе 0 мм ширина проёма может быть до ${length} мм.`;
      errors[kind].push(`Проём выходит за границу стены на ${opening.offset - maxOffset} мм. ${fix}`);
    }
  }

  const { window, door } = openings;
  const overlap = window.wall === door.wall
    && [window, door].every(({ width, offset }) => validDistance(width) && validDistance(offset, 0))
    && Math.max(window.offset, door.offset) < Math.min(finish(window), finish(door));
  if (overlap) {
    const shared = Math.min(finish(window), finish(door)) - Math.max(window.offset, door.offset);
    const message = `Окно и дверь пересекаются на ${shared} мм. Измените отступ или выберите другую стену.`;
    errors.window.push(message);
    errors.door.push(message);
  }

  return { roomValid, errors, valid: roomValid && !errors.window.length && !errors.door.length };
}
