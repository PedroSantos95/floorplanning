import { BrickWall, Hand } from '@lucide/vue';
import type { ToolDefinition } from '@/editor/view2d/tools/tool';
import { createWallTool } from '@/editor/view2d/tools/wallTool';
import WallToolOverlay from '@/editor/view2d/tools/WallToolOverlay.vue';
import { t } from '@/lib/i18n';

export const HAND_TOOL: ToolDefinition = {
    id: 'hand',
    name: t('editor.tool_hand'),
    icon: Hand,
    shortcut: 'h',
    cursor: 'grab',
    create: () => ({}),
    pans: true,
};

export const WALL_TOOL: ToolDefinition = {
    id: 'wall',
    name: t('editor.tool_wall'),
    icon: BrickWall,
    shortcut: 'w',
    cursor: 'crosshair',
    create: createWallTool,
    overlay: WallToolOverlay,
};

/** The tools of the plan view, in the order of the toolbar. */
export const TOOLS: readonly ToolDefinition[] = [HAND_TOOL, WALL_TOOL];
