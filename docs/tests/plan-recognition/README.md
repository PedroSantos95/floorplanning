# Plan recognition test

Tested on 23 December 2026 for AGE-81. Question: how well does the AI read walls, doors and windows from a floor plan image, and how much of step 26 (AGE-105) is worth building?

**5 AI calls were made, out of a limit of 10.** Each image was sent once. No call failed and the prompt was not changed between images. [calls.jsonl](calls.jsonl) logs every call.

## Results

| Image | Walls in the plan | Found | Missed | Invented | Doors found | Windows found | Doors and windows invented | Time |
| -- | -- | -- | -- | -- | -- | -- | -- | -- |
| 1. Clean digital plan, real | 16 | 16 | 0 | 0 | 8 of 8 | 8 of 8 | 0 | 8.3 s |
| 2. Clean digital plan, drawn | 12 | 12 | 0 | 0 | 9 of 9 | 9 of 9 | 0 | 8.4 s |
| 3. Furniture and dimension text, drawn | 12 | 12 | 0 | 0 | 6 of 6 | 8 of 8 | 0 | 7.7 s |
| 4. Scan of a printed 1910s plan, real | 21 | 21 | 0 | **3** | 4 of 4 | 11 of 11 | **2 doors** | 12.4 s |
| 5. Angled walls, drawn | 11 | 11 | 0 | 0 | 4 of 4 | 8 of 8 | 0 | 6.7 s |

No door or window was missed, and none was given the wrong type. Every opening pointed at the right wall.

Wall centre lines were on average within 2 px of the measured line on images 1, 2, 3 and 5, and within 3 px on the scan. Walls that meet share the same corner point, except for a few gaps of up to 6 px on the scan. Images 2 to 5 were sent at the same time, which may have affected their times slightly.

### What went wrong on the scan

The answer has 30 walls for the 21 in the plan:

- **3 are invented.** Wall 21 runs along the open side of the kitchen steps and the front of a cupboard, where the plan has only thin lines. Both invented doors sit on it. Walls 26 and 27 are the sides of a built-in sideboard.
- 5 are small solid pieces left out of the wall count: the two stubs beside the den (28, 29), the end of a cupboard (22) and two sides of the chimney (24, 25).
- 1 is a second piece of a wall that was counted once (20).

Two more openings could be read either way and are not counted as errors: a door to the coat closet, and a window where the plan has an opening beside the refrigerator.

A user would fix this plan by deleting three walls. Their doors go with them.

## Pictures

Red is a wall, green a door, blue a window.

| Image sent | Result drawn over it |
| -- | -- |
| ![](images/01-clean-real-flat.png) | ![](overlays/01-clean-real-flat.png) |
| ![](images/02-clean-flat.png) | ![](overlays/02-clean-flat.png) |
| ![](images/03-furnished-dimensions.png) | ![](overlays/03-furnished-dimensions.png) |
| ![](images/04-scanned-1910s.jpg) | ![](overlays/04-scanned-1910s.jpg) |
| ![](images/05-angled-walls.png) | ![](overlays/05-angled-walls.png) |

## Limits of this test

- Five images is a small sample, and three of them were drawn for the test. Those have cleaner lines than many real plans.
- The scan is flat, straight and has strong contrast. **A phone photo taken at an angle, a small blurry listing image and a coloured or textured plan were not tested.**
- Each image was sent once, so the test does not show how much the answer varies between calls.

## How the calls were made

The image goes in through standard input, so the tool needs no file access at all. Run from an empty folder:

```sh
claude -p --model opus --effort low \
  --input-format stream-json --output-format stream-json --verbose \
  --json-schema "$(cat schema.json)" \
  --tools "" --strict-mcp-config --setting-sources "" --disable-slash-commands \
  --no-session-persistence \
  --system-prompt "You read floor plans and return their geometry as data." \
  < message.jsonl
```

`message.jsonl` is one line, with `{width}` and `{height}` in [prompt.txt](prompt.txt) replaced by the size of the image:

```json
{"type":"user","message":{"role":"user","content":[{"type":"image","source":{"type":"base64","media_type":"image/png","data":"..."}},{"type":"text","text":"<prompt.txt>"}]}}
```

The answer is `structured_output` in the output line whose `type` is `result`. The shape is in [schema.json](schema.json).

- **Login.** `claude auth status` showed the signed-in claude.ai account, and every call reported `apiKeySource: none`. The script removes all `ANTHROPIC*` and `CLAUDE*` environment variables first, so an API key cannot be picked up by accident.
- **Access.** The only tool available was `StructuredOutput`, which returns the answer. The measured walls could not be read.
- **Version.** Claude Code 2.1.356, model `claude-opus-5-6`.
- **Usage.** About 2,300 to 3,500 tokens in and 770 to 1,550 out per call.

[run.mjs](run.mjs) makes the calls. It refuses an image that was already sent and stops at 10 calls. It was tested first with made-up answers.

## How the results were counted

The walls and openings in [truth/](truth) are exact for the drawn plans. For images 1 and 4 they were measured by hand before the calls. [score.mjs](score.mjs) compares them with [answers/](answers):

- A wall is found when at least 80% of its length has a returned wall within 12 px.
- An opening is found when one of the same type covers at least half its width.
- A returned wall is invented when less than half of it lies on something in the plan.

The overlays were then checked by eye. For the scan, `truth` also lists features that can be read either way, written down before the call. The script accepts all of those and reports no inventions. The table above is stricter: it counts the three walls and two doors that a person would have to delete.

## Images

None shows a real address or personal data. The longest side is 1400 px, below the limit of 1568 px.

| Image | Source | Licence |
| -- | -- | -- |
| 1 | Left half of [Tyneside flat floorplan](https://commons.wikimedia.org/wiki/File:Tyneside_flat_floorplan.png) by Andy Dingley, cropped. The overlay adds the detected walls. | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), also for the crop and the overlay |
| 2, 3, 5 | Drawn for this test | Same as this repository |
| 4 | Ground floor from [Plan Book of American Dwellings, page 200](https://commons.wikimedia.org/wiki/File:Plan_Book_of_American_Dwellings_-_DPLA_-_2380d583fe67f32b5db9e15e73dac93d_(page_200).jpg) by Glenn L. Saxton, cropped | Public domain |

## Recommendation for step 26

**Build as planned.** All 72 walls and all 75 doors and windows were found across the five plans, including the furnished plan, the scan and the angled walls. The only errors were three extra walls and two extra doors on the scan, which the user can delete with the normal tools. Keep the preview with accept or discard, and keep tracing by hand as the fallback, because phone photos taken at an angle and small blurry images were not tested.
