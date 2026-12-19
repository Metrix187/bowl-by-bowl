# Bowl by Bowl

A digital fundraising add-on for rescue pets, built for the Kaggle hackathon
**PetFinder.my - AI Fur Good**.

A plain "Donate now" button asks for an open-ended amount for no one in
particular. Bowl by Bowl gives every pet a goal with an end. A small model
forecasts how many days the pet is likely to need care before adoption, and the
goal is the food for those days, counted in bowls, plus any vaccination or
neutering still to do. Donors fill bowls. Sponsors match them, steered to the
pets forecast to wait longest.

Everything is static files. The model runs in the visitor's browser.

## What is in this repository

| Folder | What it holds |
|---|---|
| `docs/` | The website (served as is by any static host). `docs/js/model.js` is the browser inference code, `docs/data/model.json` the exported model. |
| `notebook/` | The Kaggle notebook: training, rescuer-grouped validation, calibration, a backtest of the fundraising use, error analysis and the export. `bowl_by_bowl.py` is the same notebook as a script. |
| `test/` | `npm test` checks that the browser code reproduces the notebook's numbers on test vectors, and clicks through every page in a simulated DOM. |
| `tools/` | Notebook builder, a synthetic-data generator for smoke tests, and the demo video recorder. |
| `submission/` | Writeup text, video outline and cover image. |

## Run it

```bash
npm install
npm test          # 12 checks
npm run serve     # then open http://localhost:8080
```

## Retrain the model

The model is trained on the starter data of the hackathon (the PetFinder.my
Adoption Prediction listings). That data may only be used under the competition
rules and is **not** in this repository.

On Kaggle: add the hackathon's data to `notebook/bowl_by_bowl.ipynb` and run all
cells. Download `model.json` and `metrics.json` from the output and put them in
`docs/data/`. Then run `npm test`: the test reads the vectors inside
`model.json` and fails if the browser code disagrees with the notebook.

Without the data, you can still smoke test the pipeline on made-up rows:

```bash
python tools/make_synthetic.py build/synth
BBB_DATA_DIR=build/synth BBB_OUT_DIR=build/out jupyter nbconvert --to notebook --execute notebook/bowl_by_bowl.ipynb --output-dir build
```

A model made this way is marked `"synthetic": true` and the site shows a
warning banner while it is in use.

## What is real and what is simulated

Real: the forecast model, its validation, the goal arithmetic, the goal limits,
the sponsor-match allocation, the embed card.

Simulated: payments (a test checkout with an approved and a declined result),
the sponsor and its pool, the demo pets and rescuers, and the price table,
which holds placeholder assumptions for a shelter to replace.

The site never contacts PetFinder.my and contains no PetFinder.my listing data.

## Licence

Code: MIT. Written documentation: CC BY 4.0.
