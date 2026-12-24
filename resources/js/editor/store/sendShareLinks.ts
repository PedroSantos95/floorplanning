import type { Answer } from '@/editor/store/sendVariant';
import { send } from '@/editor/store/sendVariant';
import { destroy, index, store } from '@/routes/homes/share-links';

/** A link to a variant, as its owner sees it. Its address is not known again. */
export type ShareLink = {
    id: number;
    variantName: string;
    createdAt: string;
    /** For good. */
    isSwitchedOff: boolean;
};

type Failed = { problem: string };

/** What the owner of a home does with its share links. None of these rejects. */
export function shareLinkRequests(home: number) {
    return {
        list: async () => read<{ links: ShareLink[] }>(await send(index(home))),
        /** The only answer that has the address of the link. */
        create: async (variant: number) =>
            read<{ link: ShareLink; url: string }>(
                await send(store({ home, variant })),
            ),
        /** Returns why it did not work, or nothing. */
        async switchOff(shareLink: number): Promise<string | undefined> {
            const answer = await send(destroy({ home, shareLink }));

            return 'problem' in answer ? answer.problem : undefined;
        },
    };
}

function read<Body>(answer: Answer): Body | Failed {
    return 'problem' in answer ? answer : (JSON.parse(answer.data) as Body);
}
