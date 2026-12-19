# Prompt for Claude Code: finish and publish the Bowl by Bowl entry

Three things have to be done by Sky first, by hand, because they are accounts and
agreements in her name:

1. Have a Kaggle account, with the phone check done.
2. On the "PetFinder.my - AI Fur Good" hackathon page on Kaggle, press **Join Hackathon** and accept the rules.
3. In Kaggle, open Settings, then API, press **Create New Token**, and put the downloaded `kaggle.json` in `~/.kaggle/` on this computer.

Then unzip `bowl-by-bowl.zip` somewhere, open Claude Code in that folder, and paste everything below the line.

---

You are finishing a hackathon entry called Bowl by Bowl for the Kaggle hackathon "PetFinder.my - AI Fur Good" (competition slug `petfinder-ai-fur-good`, final deadline February 28, 2027 at 11:59 PM UTC). This folder is the whole project. Read `README.md` first.

Ground rules for this job:

* Commit and push as me. Do not add yourself as a co-author and do not add any "generated with" line to commits.
* The competition data may only be used under the competition rules. Never commit it, never copy rows of it into `docs/`, and never publish it. `model.json` and `metrics.json` from the notebook are fine: they hold model parameters, aggregate numbers and made-up test profiles only.
* Never send requests to petfinder.my.
* Never print, copy or commit `~/.kaggle/kaggle.json`.
* Stop and ask me before each of these: making the GitHub repository public, turning on GitHub Pages, and anything that would publish to YouTube or submit on Kaggle. Uploading the video and submitting the writeup are mine to do by hand.
* If a step fails, fix the cause and carry on. Do not skip a failing test.

Steps:

1. **Check the project.** Run `npm install` and `npm test`. All 12 checks should pass. At this point `docs/data/model.json` is a placeholder trained on made-up rows (`"synthetic": true`).

2. **Train on the real data, on Kaggle.**
   * Make sure the Kaggle CLI works: `pip install --user kaggle` if needed, then `kaggle competitions list -s petfinder` should answer without an auth error. If it says I have not accepted the rules, stop and tell me to do step 2 of the by-hand list.
   * In `notebook/kernel-metadata.json`, replace `KAGGLE_USERNAME` with my Kaggle username (read it from the `username` field of `~/.kaggle/kaggle.json` without showing the key).
   * `kaggle kernels push -p notebook`. It is pushed private. Then poll `kaggle kernels status <id>` until it is `complete`. If it errors, fetch the log with `kaggle kernels output <id> -p build/kaggle-out`, fix `notebook/bowl_by_bowl.py`, rebuild the notebook with `python tools/build_notebook.py notebook/bowl_by_bowl.py notebook/bowl_by_bowl.ipynb`, and push again. The notebook finds `train.csv` by searching `/kaggle/input`, so a path problem should not happen, but check the first cells' output if it does.
   * `kaggle kernels output <id> -p build/kaggle-out`. You should get `model.json`, `metrics.json`, `writeup_numbers.md`, `calibration.png`, `importance.png`.
   * Confirm `metrics.json` has `"synthetic": false` and about 14,993 listings. If it says synthetic, the notebook did not find the real data: stop and tell me.

3. **Put the real model on the site.** Copy `build/kaggle-out/model.json` and `build/kaggle-out/metrics.json` into `docs/data/`. Run `npm test` again. The parity checks now run against the real model and must pass. Run `npm run serve`, open the site and check that the red "Placeholder forecast" banner is gone, the pet pages show forecasts, and the "How it works" page shows the validation tables.

4. **Sanity-check the science and tell me plainly what you see.** Read `build/kaggle-out/writeup_numbers.md` and `metrics.json`. The model should beat both baselines on log loss and on care-day error under the rescuer-grouped folds. If it does not, or the gain over the flat goal is under about 3%, stop and tell me before going further, because the writeup's claims depend on it.

5. **Fill in the writeup.** In `submission/WRITEUP.md` replace:
   * `[[VALIDATION_PARAGRAPH]]` with the text of `writeup_numbers.md`,
   * `[[ERROR_SENTENCE]]` with one sentence naming the two segments with the largest `bias_days` in `metrics.json` and the size of the bias,
   * `[[N_FEATURES]]` with the number of entries in `features` in `model.json`,
   * `[[MODEL_KB]]` with the size of `docs/data/model.json` in KB,
   * `[[SITE_KB]]` with the total size of `docs/` in KB.
   Leave the three link placeholders for later. Count the words: Kaggle's limit is 1,500. If it is over, shorten the "Limits" section first. Do not change any claim to say more than the notebook measured.

6. **Git and GitHub.** `git init` if needed, commit everything except what `.gitignore` excludes. Show me the list of files to be published and ask before creating the repository. On my yes: create a public repository named `bowl-by-bowl` under my account with `gh repo create`, push `main`, and turn on GitHub Pages from the `docs/` folder of `main`. Wait until the Pages address answers, then load it and confirm the site works there (model loads, no placeholder banner). Put the live address and the repository address into `submission/WRITEUP.md`, and commit and push again.

7. **Record the demo video and screenshots.** `npm install --no-save playwright`, `npx playwright install chromium`, then `node tools/record_demo.mjs <live address>`. It writes `build/video/bowl-by-bowl-demo.webm` (under 3 minutes) and `build/shots/*.png`. Watch for any "page error" lines it prints and fix them. If `ffmpeg` is installed, also make an mp4: `ffmpeg -i build/video/bowl-by-bowl-demo.webm -c:v libx264 -pix_fmt yuv420p build/video/bowl-by-bowl-demo.mp4`. Check the length is under 3:00.

8. **Make the notebook ready to attach.** The hackathon asks for a public Kaggle notebook. Do not make it public yourself. Tell me its address so I can attach it to the writeup and switch it to public when I submit.

9. **Finish with a short list for me**, with the exact files and addresses:
   * the video file to upload to YouTube,
   * the cover image `submission/cover.png` and the screenshots in `build/shots/`,
   * the notebook address,
   * the live site and repository addresses,
   * the final `submission/WRITEUP.md` and its word count,
   * anything you could not do or check.
