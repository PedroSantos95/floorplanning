# Parts-list models: test on five real products

Test for AGE-82, run on 23 December 2026. Can an AI describe a piece of furniture as a list of simple shapes, well enough that the model built from it is recognisable, the right size and the right colours?

## Recommendation

**Build step 30 (AGE-109) as planned, for all furniture and not only boxy pieces. Do not build step 31 (AGE-110) for now: the correction round used one more AI call each time and neither second result was clearly better.**

All five first answers were recognisable, passed every check and filled the product's size to within 1 mm. The soft pieces were weaker than the hard ones but still clearly the product.

## Results

| Product | Recognisable? | Parts | Call time | What is wrong |
| -- | -- | -- | -- | -- |
| Shelf: IKEA BILLY, narrow | Yes | 11 | 10.4 s | Almost nothing. Right number of shelves. No wood grain, and flatter, darker sides than in the photo. |
| Table: Maine Cottage Inga | Yes | 20 | 24.4 s | Looks wider and heavier than in the photo. The curved brackets under the top are there but hardly visible. The four chairs in front were correctly left out. |
| Sofa: Ligne Roset Multy | Yes | 34 | 37.0 s | Too stiff and tidy: no folds, and hard edges on the cushions. The arms are thin slabs that float beside the seat. |
| Armchair: Munna Soft & Creamy | Yes, the weakest | 49 | 60.2 s | Wings and arms are thick flat panels with visible facets, where the real ones are thin and curve around the sitter. The back is flat. The buttoning became a drawn diamond grid. |
| Hard case: Carl Hansen CH24 Wishbone chair | Yes, the best | 27 | 52.2 s | The woven seat is a smooth surface with four seams, so the weave is lost. A small dark patch at one back corner of the seat. |

Pictures, photo beside model:

![Shelf](products/shelf/compare.png)
![Table](products/table/compare.png)
![Sofa](products/sofa/compare.png)
![Armchair](products/armchair/compare.png)
![Chair](products/chair/compare.png)

The models also hold up from behind, which the photos do not show (`back-1.png` in each product folder).

## Correction rounds

The two weakest results were sent back with a picture of the model and the first parts list.

| Product | Second result better? | Parts | Call time | What changed |
| -- | -- | -- | -- | -- |
| Armchair | No, about the same | 51 | 98.5 s | Slightly warmer colour and more regular buttoning. The thick faceted wings and arms, its main fault, stayed. The back gained faint vertical stripes. |
| Sofa | No, slightly worse | 38 | 53.6 s | A better rolled top edge on the back and one thick mattress instead of thin layers. But the attempt at softness added a large oval bulge on the back that the product does not have. The floating arms stayed. |

Both rounds took longer than the first call. The remaining faults look like limits of the simple shapes more than mistakes the AI can see and fix.

## AI calls

**7 real calls of the 10 allowed**: 5 first answers and 2 correction rounds. None failed and none was repeated. [calls.json](calls.json) is the log, written before each call starts. One call is one run of the command; inside it the tool takes 3 or 4 turns to read the pictures and answer.

The command, run in an empty folder holding only `photo.jpg` (and `model.png` in a correction round), with the prompt on standard input:

```
claude -p --model opus --effort low --output-format json --json-schema "<answer.schema.json>" --safe-mode --restricted --strict-mcp-config --no-session-persistence --tools Read --allowedTools Read
```

- `opus` was `claude-opus-5-6`, with Claude Code 2.1.356.
- The calls used the signed-in login: `claude auth status` reported a claude.ai login, and the script removes every `ANTHROPIC_*` and `CLAUDE*` variable, so no API key could be used.
- `--safe-mode` and `--restricted` keep personal instructions, plugins and settings out of the call, and the only tool is reading files.

## Limits of this test

- Each product was tried once, so the spread between runs is unknown. The two corrections are a small sample too.
- The verdicts are one reviewer's judgement, comparing the pictures side by side.
- BILLY and the Wishbone chair are famous designs. The AI may know them beyond the photo, so expect less from an unknown product.
- The product name was sent with the photo, as the app would do.
- The camera side was set by hand per product to match its photo. It is always 30° to the side and 15° up. The app will not know the side, which matters for a future correction round.
- The sizes come from published listings. The sofa and the table are sold in more than one size, and the photo does not say which it shows. The table's size is from a Houzz listing, not from the maker. This may be why the table looks too wide.
- No photo from a plain shop page was tested. Four of the five photos have a room or a busy scene behind the product, which is harder than a plain background.

## Notes for step 30

- `prompt.md` and `answer.schema.json` worked unchanged on the first try. All seven answers also passed with the tolerance cut to 0.5 mm. The page itself allows 5 mm or 1 %, whichever is larger.
- Calls took 10 to 60 seconds, so «Working…» needs to cover about a minute.
- For `lathe`, `tube` and `extrude` the points decide the form, not `size` (except the thickness of an extrude). Check the size of the built geometry, as the viewer does, not the numbers in the list.
- Colours vary slightly between parts, up to 11 different ones in a model. Group near-equal colours before merging parts into meshes.
- `extrude` has sharp edges, which is most of what makes the armchair look hard. A small bevel in the builder would soften it without any AI call. This was not tried.

## Files

| File | What it is |
| -- | -- |
| `prompt.md`, `correction.md` | The prompt, and the text added to it in a correction round |
| `answer.schema.json` | The fixed answer shape |
| `viewer.html` | Stand-alone Three.js page. Open it and choose an `answer-*.json` or a sample. Needs internet for Three.js 0.188.0. |
| `run.mjs` | Makes the calls and pictures. The commands are at the top of the file. |
| `samples/` | Made-up answers: one good, nine that must be refused |
| `products/<product>/` | Photo, answers and pictures |

`node run.mjs check` runs the samples through the page with no AI call. To see a refusal by hand, open `viewer.html` and choose `samples/outside-box.json`: the page shows "Refused: part 1 (arm) is 100 mm outside the size box on x". The page treats an answer as data: it accepts only the known fields and shape names and never runs anything from it.

## Photo credits

All photos are from Wikimedia Commons, reduced to at most 1024 px. The `compare.png` pictures contain them and carry the same licence.

| Photo | Author | Licence | Size source |
| -- | -- | -- | -- |
| [Shelf](https://commons.wikimedia.org/wiki/File:Ikea_Billy_bookcase.jpg) | Jakub Súkeník | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [IKEA](https://www.ikea.com/gb/en/p/billy-bookcase-white-50263838/), narrow BILLY, 40 × 28 × 202 cm |
| [Table](https://commons.wikimedia.org/wiki/File:Maine_Cottage_Inga_Dining_Table.jpg) | Maine Cottage | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Houzz](https://www.houzz.in/photos/inga-trestle-dining-table-phvw-vp~4879712), 72 × 42 × 30 in |
| [Sofa](https://commons.wikimedia.org/wiki/File:Sofa_Ligne_Roset_(fcm).jpg) | Frank C. Müller | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Ligne Roset](https://www.ligne-roset.com/ie/tearsheet/collection/416), Multy 155 with arms, 188 × 103 × 82 cm. The model was identified from the photo. |
| [Armchair](https://commons.wikimedia.org/wiki/File:Munna_Soft_%26_Creamy.jpg) | Munna | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) | [1stDibs](https://www.1stdibs.com/furniture/seating/armchairs/soft-creamy-armchair-munna/id-f_43575002), 82 × 88 × 113 cm |
| [Chair](https://commons.wikimedia.org/wiki/File:Hans_J_Wegner_Wishbone_Chair.jpg) | Nasjonalmuseet | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0) | [Architonic](https://www.architonic.com/en/product/carl-hansen-sn-ch24/1411626), 55 × 51 × 76 cm |
