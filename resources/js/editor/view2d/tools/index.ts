import { BrickWall, Hand, MousePointer2 } from '@lucide/vue';
import SelectOverlay from '@/editor/view2d/tools/SelectOverlay.vue';
import SelectPanel from '@/editor/view2d/tools/SelectPanel.vue';
import { createSelectTool } from '@/editor/view2d/tools/selectTool';
import type { ToolDefinition } from '@/editor/view2d/tools/tool';
import { createWallTool } from '@/editor/view2d/tools/wallTool';
import WallToolOverlay from '@/editor/view2d/tools/WallToolOverlay.vue';
import { t } from '@/lib/i18n';

export const SELECT_TOOL: ToolDefinition = {
    id: 'select',
    name: t('editor.tool_select'),
    icon: MousePointer2,
    shortcut: 'v',
    cursor: 'default',
    create: createSelectTool,
    overlay: SelectOverlay,
    panel: SelectPanel,
    clicksLengths: true,
};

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
export const TOOLS: readonly ToolDefinition[] = [
    SELECT_TOOL,
    HAND_TOOL,
    WALL_TOOL,
];
