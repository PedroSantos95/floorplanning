import type { Texture } from 'three';
import { SRGBColorSpace, TextureLoader } from 'three';

export type PhotoFiles = {
    /**
     * The photo at an address, which starts to load when it is first asked for.
     * Nothing while it loads or when it cannot be loaded. Show a `clone()`.
     */
    get: (url: string) => Texture | undefined;
    dispose: () => void;
};

/** Loads each photo of a product once, however many items show it. */
export function createPhotoFiles({
    onLoad,
    load = (url) => new TextureLoader().loadAsync(url),
}: {
    onLoad: () => void;
    load?: (url: string) => Promise<Texture>;
}): PhotoFiles {
    const photos = new Map<string, Texture | undefined>();
    let isDisposed = false;

    const fetchPhoto = async (url: string) => {
        let photo: Texture;

        try {
            photo = await load(url);
        } catch (error) {
            // The box keeps the colour of the product.
            console.error(error);

            return;
        }

        if (isDisposed) {
            photo.dispose();

            return;
        }

        photo.colorSpace = SRGBColorSpace;
        photo.anisotropy = 4;
        photos.set(url, photo);
        onLoad();
    };

    return {
        get(url) {
            if (!photos.has(url)) {
                photos.set(url, undefined);
                void fetchPhoto(url);
            }

            return photos.get(url);
        },
        dispose() {
            isDisposed = true;
            photos.forEach((photo) => photo?.dispose());
            photos.clear();
        },
    };
}
