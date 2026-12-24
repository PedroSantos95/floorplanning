import type { Component, ComputedRef } from 'vue';
import type { Point } from '../../model/geometry.ts';
import type { LibraryModel } from '../../model/library.ts';
import type { OutlinedModels } from '../../model/outline.ts';
import type { HomeSettings } from '../../model/plan.ts';
import type { View } from '../../model/viewport.ts';
import type { CustomModels } from '../../store/customModels.ts';
import type { PlanDetection } from '../../store/detection.ts';
import type { HomeStore } from '../../store/homeStore.ts';

/** The pointer over the plan. */
export type PlanPointer = {
    /** Pixels from the top left corner of the plan view. */
    screen: Point;
    /** The same place in millimetres, without snapping or rounding. */
    plan: Point;
    /** Alt is held, which turns snapping off. */
    alt: boolean;
    shift: boolean;
    /** A label under the pointer that can be clicked. */
    label?: PlanLabel;
    /** Milliseconds, to recognise a double click. */
    time: number;
};

/** The length of a wall, the area of a room or a measurement. */
export type PlanLabel =
    | { of: 'wall'; wallId: string; centre: Point }
    | { of: 'room'; centre: Point }
    | { of: 'measurement'; id: string };

/** What a tool may use. */
export type ToolContext = {
    store: Pick<
        HomeStore,
        | 'plan'
        | 'items'
        | 'run'
        | 'undo'
        | 'redo'
        | 'cancel'
        | 'selection'
        | 'select'
        | 'itemActions'
        | 'products'
        | 'planImage'
        | 'isImageBusy'
        | 'uploadPlanImage'
        | 'removePlanImage'
    >;
    settings: HomeSettings;
    /** Reads the plan image with the AI. It goes on when the tool is left. */
    detection: PlanDetection;
    /** Builds models with the AI. It goes on when something else is selected. */
    customModels: CustomModels;
    /** The models that items refer to, by id. */
    library: ReadonlyMap<string, LibraryModel> & OutlinedModels;
    view: { readonly value: View };
    /** Move the plan until a point of it is at a point of the screen. */
    glide: (plan: Point, screen: Point) => void;
    /** Bring everything in view. */
    fit: () => void;
    /** The middle of the plan view, in pixels. */
    centre: () => Point;
};

/** The line of help under the plan. */
export type ToolHint = { text: string; isProblem?: boolean };

/**
 * A tool while it is active. It is made when the user picks it and thrown away
 * when they pick another one. Only the left mouse button reaches a tool.
 */
export type Tool = {
    hint?: ComputedRef<ToolHint>;
    /** Takes the place of the cursor in the definition. */
    cursor?: ComputedRef<string>;
    pointerDown?: (pointer: PlanPointer) => void;
    pointerMove?: (pointer: PlanPointer) => void;
    pointerUp?: (pointer: PlanPointer) => void;
    pointerLeave?: () => void;
    /** Return true when the tool used the key. */
    keyDown?: (event: KeyboardEvent) => boolean;
    /** The same for a letter pressed with Ctrl or Cmd. */
    controlKeyDown?: (letter: string, event: KeyboardEvent) => boolean;
    /** Return true to replace the usual undo and redo. */
    undo?: () => boolean;
    redo?: () => boolean;
};

/** A tool as the toolbar and the plan view know it. */
export type ToolDefinition = {
    id: string;
    name: string;
    icon: Component;
    /** One lower-case letter. */
    shortcut: string;
    cursor: string;
    create: (context: ToolContext) => Tool;
    /** Draws inside the SVG, on top of the plan. Gets `tool`, `view` and `plan`. */
    overlay?: Component;
    /**
     * HTML over the plan, such as fields. Gets `tool` and `view`, and emits
     * `done` to give the keyboard back to the plan.
     */
    panel?: Component;
    /** The labels of walls, rooms and measurements can be clicked. */
    clicksLabels?: boolean;
    /** Dragging with the left button moves the plan. */
    pans?: boolean;
};
