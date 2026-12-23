import { http } from '@inertiajs/vue3';
import type { Point } from '@/editor/model/geometry';
import limits from '@/editor/model/limits.json';
import type { StoredPlanImage } from '@/editor/model/planImage';
import { t } from '@/lib/i18n';
import { destroy, store } from '@/routes/homes/image';

/** Sending and reading a large image takes longer than a usual save. */
const TIMEOUT_MS = 120_000;

export type UploadAnswer = { image: StoredPlanImage } | { problem: string };

/**
 * Send an image file. The server decides whether it is one. `at` is where its
 * centre goes, and `replaces` the image that the user agreed to replace.
 */
export async function sendPlanImage(
    homeId: number,
    file: File,
    at: Point,
    replaces: number | undefined,
): Promise<UploadAnswer> {
    const tooLarge = {
        problem: t('plan_image.too_large', {
            size: limits.planImageBytes / 1024 / 1024,
        }),
    };

    if (file.size > limits.planImageBytes) {
        return tooLarge;
    }

    try {
        const { url, method } = store(homeId, { query: { ...at, replaces } });
        const { data } = await http.getClient().request({
            url,
            method,
            data: file,
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/octet-stream',
            },
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });

        const image = JSON.parse(data).planImage as StoredPlanImage;

        await loadPicture(image.url);

        return { image };
    } catch (error) {
        const { status, data } = responseOf(error);

        if (status === 413) {
            return tooLarge;
        }

        return {
            problem:
                (status === 409 || status === 422
                    ? messageIn(data)
                    : undefined) ?? t('plan_image.upload_failed'),
        };
    }
}

/** Returns whether the image is gone. */
export async function deletePlanImage(
    homeId: number,
    imageId: number,
): Promise<boolean> {
    try {
        await http.getClient().request({
            ...destroy({ home: homeId, planImage: imageId }),
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });

        return true;
    } catch (error) {
        return responseOf(error).status === 404;
    }
}

/**
 * Fetch the picture before it is shown, or the user is asked to click on an
 * empty plan. When this fails, the plan view says so.
 */
async function loadPicture(url: string): Promise<void> {
    const picture = new Image();

    picture.src = url;
    await picture.decode().catch(() => undefined);
}

function responseOf(error: unknown): { status?: number; data?: string } {
    return (
        (error as { response?: { status?: number; data?: string } }).response ??
        {}
    );
}

function messageIn(data: string | undefined): string | undefined {
    try {
        const { message } = JSON.parse(data ?? '') as { message?: unknown };

        return typeof message === 'string' ? message : undefined;
    } catch {
        return undefined;
    }
}
