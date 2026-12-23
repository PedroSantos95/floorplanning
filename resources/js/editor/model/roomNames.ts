import { encloses } from './geometry.ts';
import limits from './limits.json' with { type: 'json' };
import type { Plan } from './plan.ts';
import type { Room } from './rooms.ts';
import type { NewId } from './walls.ts';
import { randomId } from './walls.ts';

/**
 * Give a room a name. An empty one removes it. What was kept from other rooms
 * that are now part of this one goes, so that it cannot come up later.
 */
export function setRoomName(
    plan: Plan,
    room: Room,
    text: string,
    newId: NewId = randomId,
): Plan {
    const name = cleanName(text);

    if (name === (room.details?.name ?? '')) {
        return plan;
    }

    const others = (plan.rooms ?? []).filter(
        (entry) => !encloses(room.lines, entry),
    );
    const id = room.details?.id ?? newId();

    return {
        ...plan,
        rooms: name
            ? [{ id, ...room.label, name }, ...others].slice(0, limits.rooms)
            : others,
    };
}

/**
 * A name the server accepts. It trims text too and refuses what is then empty,
 * and it also trims characters that cannot be seen.
 */
function cleanName(text: string): string {
    const name = text
        .replace(/\p{Cs}/gu, '')
        .replace(/[\s\p{Cc}]+/gu, ' ')
        .trim();
    const isVisible = /[^\s\p{C}\p{DI}\u2800\u{1D159}]/u.test(name);

    return isVisible
        ? Array.from(name).slice(0, limits.roomName).join('').trim()
        : '';
}
