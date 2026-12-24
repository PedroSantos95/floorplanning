# Working on Floor Planning

- Read README.md for setup and current scope. Keep changes small and test the user-visible workflow.
- Laravel owns permissions and data. A home belongs to the user who created it. Derive access from the authenticated user and exercise denial for a second user in feature tests.
- Use English identifiers. Interface copy is in English and goes through `lang/en.json`, read by `t()` in Vue and `__()` in Laravel. Use Vue, TypeScript, Inertia and existing UI components. Regenerate Wayfinder routes through the build.
- Run the README checks before handoff. Report anything skipped. Never run destructive database resets against user data.
- Do not commit personal floor plans, keys or generated reports. Use synthetic fixtures in tests.

## Editor

- Store every length as whole millimetres. The 3D scene uses one unit per metre. Convert only with `resources/js/editor/model/units.ts`. The interface shows metres and centimetres.
- A home is one set of data shown by two views. The 2D plan (SVG) and the 3D view (Three.js) both read and change the same store. Neither view keeps its own copy.
- Change the plan and the items only with a command, `store.run(...)` in `resources/js/editor/store/homeStore.ts`. It adds undo and redo and saves every change by itself. Return a new object each time and never change a stored document in place. Read "Extend the editor" in README.md before you add a command, a tool or a snap source, and "Extend the 3D view" before you add something to the 3D scene.
- The plan, the settings and the plan image belong to the home, and the items and dismissals to a variant. A copy of a variant has new item ids, so whatever is saved in a variant and refers to an item id is changed in `app/Homes/VariantCopy.php`, with a test. Read "Variants" in README.md first.
- What someone with a share link gets is named field by field in `app/Homes/SharedHome.php`. A new field of the plan or of an item is private until it is added there. Decide it, and change `tests/Feature/Homes/SharedHomeTest.php` with it. Shared pages have no session and no user: add only routes that read to `routes/shared.php`. Read "How a shared variant is sent" in README.md first.
- Walls meet only at corners. Whatever adds or moves a wall splits the walls it touches or crosses. Round a point to whole millimetres when it is placed, not while calculating.
- The shape of the saved data and the rules for saving are a contract. Read "How a home is saved" in README.md before you change a field, and change the TypeScript type and the check in `app/Homes` together.
- The plan image is private like its home. Read "The plan image" in README.md first. Its file is read only through `PlanImageController`, and an upload is checked and drawn anew by `app/Homes/PlanPicture.php`. `mmPerPixel` counts the pixels of the stored file. Convert only with `editor/model/planImage.ts`.
- What the AI finds on the plan image is a preview until the user accepts it. Read "Read walls from the plan image" in README.md first. The stored answer stays in pixels, and only `editor/model/detection.ts` turns it into walls.
- A measurement is two fixed points in the plan document and never a wall or an item. Only `model/measurements.ts`, `model/measureSnap.ts` and what draws or selects it look at `plan.measurements`. Read "Measure" in README.md first.
- Delete homes and users through their models, so that their files go too.
- Everything the user or the app adds can be dragged, resized and deleted, with undo and redo.
- Every drag of an item asks `model/snapItem.ts`, and passes `from` and `before` so that the item does not turn again. What rounding leaves of an overlap has to stay below `TOUCHING` in `model/overlaps.ts`. Read "Where a dragged item goes" in README.md first.
- Whatever changes the size of an item asks `model/itemSize.ts`, and the server checks the same limits in `app/Homes/ItemSize.php`. Change both together with `tests/fixtures/item-sizes.json`.
- `footprintOf` is the box around an item, for its size, handles and snapping. Whether something is on, in or beside an item is asked with its real shape, `model/outline.ts`. A new library model needs its `outline`.
- An item with a `productId` keeps the exact size of its product. It becomes a box before it gets another size by itself. A product can be deleted at any time, and its items stay in every variant. Read "Place a product" in README.md first.
- A custom model is a list of shapes from the AI and is only data. `app/Products/Parts/CheckedParts.php` checks it before it is stored. Change `Parts/PartGeometry.php` and `view3d/partsModel.ts` together with `tests/fixtures/parts-extents.json`. Whatever asks for the shape of an item gets its models from `withCustomModels` in `model/customModel.ts`. Read "Build a custom model" in README.md first.
- What a variant costs comes only from `shoppingList` in `model/shoppingList.ts`. Never add up prices anywhere else, and never add two currencies. A price that the user typed changes only when the user says so. Read "Shopping list" in README.md first.
- Warnings about what does not fit are worked out from the plan and the items and never saved. Only a dismissed one is saved. A warning never stops the user. A check that is too slow for every step of a drag waits with `store/settled.ts`. Read "Fit checks" under "Extend the editor" in README.md before you add a check.
- The furniture library is `resources/library/catalogue.json` with files in `public/library`. Never change or remove a model id. Accept a model only when its source page confirms commercial use and changes today. Read "Furniture library" in README.md first.
- `editor/model` holds plain TypeScript. It imports neither Vue nor Three.js, and `vp check` enforces this. Use relative imports with the `.ts` extension there so `node --test` can load it.
- Three.js objects are never reactive. Keep the renderer, scene, meshes, materials and lights in plain variables outside Vue state. If one must sit in Vue state, wrap it in `markRaw` or `shallowRef`. Never put one in `ref` or `reactive`.
- Whoever creates a renderer, geometry, material or texture disposes it when the view leaves the page, stops its `ResizeObserver` and calls `renderer.forceContextLoss()`. `view3d/homeScene.ts` and `HomeView3D.vue` do this.
- Draw a 3D frame when something changed, not in a permanent loop. Only a walk draws all the time, and it stops when the walk ends. Ask for it with `request()` in `view3d/frames.ts`.
- Paint and floors are part of the plan and not of a variant. A colour goes into the points of a wall or a plain floor and never into a material of its own. Never change or remove a floor id of `editor/model/floorMaterials.json`, and accept a texture only when its source page confirms commercial use and changes today. Read "Paint" and "Floor textures" in README.md first.
- Light strengths, colours, exposure and tone mapping are in `view3d/lighting.ts` only. Every mesh says whether it throws and receives shadows. Read "Light" and "Shadows" in README.md before you add a light, a material or a mesh.
- Whether an item is a lamp is asked only with `isLamp` in `model/lamps.ts`, and its settings only with `lightOf`, because most lamps have none stored. Never add or remove a light of Three.js for a lamp. Read "Lamps" under "Extend the 3D view" in README.md first.
- Import Three.js by name from `three` and only from files that the editor page loads, so other pages do not download it.

## Pages of shops

- Open an address that came from a user or a page only with `App\Products\Fetch\SafeFetcher`. Read "Products from a link" in README.md first. Never add a setting that switches its checks off.
- Tests use `FakeShop` and never a live shop. When a shop refuses, tell the user. Do not work around it.
- Never fill in a size that the page does not state.

## AI calls

- Every AI call goes through `App\Ai\AiConnection`, and every button for one is an `AiButton`. Read "Use the AI connection" in README.md first. Never start an AI tool in another way.
- Automated tests and CI never call an AI tool. They use recorded answers. A test that tries to start one fails.
- Text from a page, a file or a user goes in `material` of an `AiRequest`, never in `prompt`.
- The app calls AI only when the user presses a button that says so. One call per action, with no automatic retries. Results are stored and the same input is never sent twice.
- Every AI answer is data. Check it against a fixed shape before use and never run code from it.
