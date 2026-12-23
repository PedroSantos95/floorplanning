import {
    BrickWall,
    DoorOpen,
    Grid2x2,
    Hand,
    Image,
    MousePointer2,
    Ruler,
} from '@lucide/vue';
import ImagePanel from '@/editor/view2d/tools/ImagePanel.vue';
import { createImageTool } from '@/editor/view2d/tools/imageTool';
import ImageToolOverlay from '@/editor/view2d/tools/ImageToolOverlay.vue';
import MeasurePanel from '@/editor/view2d/tools/MeasurePanel.vue';
import { createMeasureTool } from '@/editor/view2d/tools/measureTool';
import MeasureToolOverlay from '@/editor/view2d/tools/MeasureToolOverlay.vue';
import { createOpeningTool } from '@/editor/view2d/tools/openingTool';
import OpeningToolOverlay from '@/editor/view2d/tools/OpeningToolOverlay.vue';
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
    clicksLabels: true,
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

export const DOOR_TOOL: ToolDefinition = {
    id: 'door',
    name: t('editor.tool_door'),
    icon: DoorOpen,
    shortcut: 'd',
    cursor: 'crosshair',
    create: (context) => createOpeningTool('door', context),
    overlay: OpeningToolOverlay,
};

export const WINDOW_TOOL: ToolDefinition = {
    id: 'window',
    name: t('editor.tool_window'),
    icon: Grid2x2,
    shortcut: 'n',
    cursor: 'crosshair',
    create: (context) => createOpeningTool('window', context),
    overlay: OpeningToolOverlay,
};

export const MEASURE_TOOL: ToolDefinition = {
    id: 'measure',
    name: t('editor.tool_measure'),
    icon: Ruler,
    shortcut: 'm',
    cursor: 'crosshair',
    create: createMeasureTool,
    overlay: MeasureToolOverlay,
    panel: MeasurePanel,
};

export const IMAGE_TOOL: ToolDefinition = {
    id: 'image',
    name: t('plan_image.title'),
    icon: Image,
    shortcut: 'i',
    cursor: 'default',
    create: createImageTool,
    overlay: ImageToolOverlay,
    panel: ImagePanel,
};

/** The tools of the plan view, in the order of the toolbar. */
export const TOOLS: readonly ToolDefinition[] = [
    SELECT_TOOL,
    HAND_TOOL,
    WALL_TOOL,
    DOOR_TOOL,
    WINDOW_TOOL,
    MEASURE_TOOL,
    IMAGE_TOOL,
];
