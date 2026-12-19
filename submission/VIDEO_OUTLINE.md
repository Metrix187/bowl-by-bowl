# Demo video outline (3 minutes or less)

The judges screen every entry on its video first and shortlist 100, and the
rules say flashy editing earns nothing. So the video is one plain screen
recording of the live site with a caption bar.

`tools/record_demo.mjs` records it without anyone touching the mouse:

```bash
npm install --no-save playwright && npx playwright install chromium
node tools/record_demo.mjs https://YOUR-LIVE-SITE/
# -> build/video/bowl-by-bowl-demo.webm and build/shots/*.png (screenshots for the gallery)
```

Run it only after the real model is on the live site, so the numbers on screen
are the real ones.

| Time | On screen | Caption |
|---|---|---|
| 0:00 | Home, feed | Bowl by Bowl. Every pet has a goal with an end. |
| 0:12 | Feed, longest wait first | A model forecasts each pet's days in care. The feed shows the longest waits first. |
| 0:28 | A campaign page | The forecast, as odds of adoption by 7, 30 and 90 days. |
| 0:42 | Bowl grid and goal table | The goal is those days in bowls of food, plus vet items still to do. Nothing past the forecast is asked for. |
| 0:58 | Checkout, declined | Test checkout. A declined payment records nothing. |
| 1:08 | Checkout, approved | An approved gift fills bowls, and the sponsor match doubles it. |
| 1:22 | Start a campaign, typing | A rescuer types a new listing. The forecast and goal update on fresh input, in the browser. |
| 1:45 | Tips and limits | Tips from past listings. The rescuer can move the goal, inside fixed limits. |
| 1:58 | Sponsor match | One sponsor pool, steered by the forecast to the longest waits. |
| 2:15 | How it works | Validated on rescuers the model never saw, against two baselines, with a backtest of the goal itself. |
| 2:35 | Test listing page | One line of embed code puts the card on a listing page. |
| 2:45 | Home | Static files, no server, no paid API. Running cost: zero. |

If you would rather speak over it than use captions, record your voice over
the same footage. That part is optional.
