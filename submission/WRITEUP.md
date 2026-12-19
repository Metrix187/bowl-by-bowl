# Bowl by Bowl: a forecast sets the goal, donors fill it one day of food at a time

**Live demo:** https://metrix187.github.io/bowl-by-bowl/
**Code:** https://github.com/Metrix187/bowl-by-bowl
**Notebook:** attached under Project Files
**Video:** [[YOUTUBE_URL]]

## The problem

A "Donate now" button asks for an open-ended amount for no one in particular. A rescuer's real cost is concrete: every animal costs money each day it waits for a home, and some wait far longer than others. PetFinder.my's earlier competitions taught models to predict how fast a pet is adopted. Bowl by Bowl uses that prediction for the thing fundraising lacks: a specific goal, for one animal, with an end.

## What it does

1. **A rescuer fills in a listing.** The same fields as an adoption profile.
2. **A model forecasts the wait.** It gives the chance of adoption within 7, 30 and 90 days, or of still waiting at 100 days, and from those the expected days of care inside a 100-day window.
3. **The forecast becomes the goal.** One bowl is one day of food. The goal is the forecast days in bowls, plus vaccination, deworming or neutering if the listing says they are still to do. A 10 by 10 grid shows funded days, the goal, and the days nobody is asked to pay for.
4. **Donors give by the week of bowls.** When the goal is met, the campaign closes. If the pet is adopted early, unused bowls roll over to the same rescuer's pet with the longest forecast wait.
5. **Sponsors match.** A sponsor sets one monthly pool. The forecast steers it toward pets likely to wait longest with the most still unfunded, and it is released one ringgit per donor ringgit.
6. **Rescuers get tips and a widget.** The campaign form shows which listing changes go with a shorter forecast in past data, and gives one line of embed code for a listing page.

The product is static files. The model is a JSON file of decision trees that the visitor's browser runs. There is no server, account, database or paid API. A campaign link carries the listing itself, and the goal is recomputed from it on every visit.

## Who pays, and how the money reaches rescuers

* **Donors** pay in weeks of bowls. They get a named animal, a finite goal and a visible effect.
* **Sponsors** (pet food brands, clinics, company giving budgets) fund the match pool. They get a public count of bowls matched and the assurance that money goes where the model says the need is longest.

In production, money moves through a payment provider's hosted checkout (FPX, cards, e-wallets) and pays out to the bank details already verified on the rescuer's or shelter's PetFinder.my account, or to PetFinder.my's own fund with a per-pet ledger. Bowl by Bowl never sees card data.

## What is simulated in the demo

* **Payments.** A test checkout records a pledge in the browser. Judges can try an approved and a declined result. No card is asked for.
* **The sponsor and its pool.**
* **The pets, rescuers and starting totals.** All made up, with drawn avatars. No PetFinder.my listing data is on the site.
* **Prices.** The price table holds placeholder assumptions. A shelter enters its own bowl price inside fixed limits.

## Data and model

Only the hackathon's starter data is used: the PetFinder.my Adoption Prediction listings. The live site was never queried. No dataset row is published: the site receives model parameters, aggregate metrics and made-up test profiles.

The model is a LightGBM multiclass classifier on 22 fields a rescuer can type into a form (species, age, health and vaccination status, photo and video counts, description length, fee, state, how many pets the rescuer has listed). Image embeddings and sentiment files were left out on purpose so that inference is free. The notebook tests one such addition, the description text, and it did not improve the held-out score.

The trees are exported to a 227 KB JSON file and walked by a few dozen lines of JavaScript. The export carries test vectors, and the repository's test fails if the browser result differs from the notebook's by more than one part in a million.

## Validation

On 14,993 listings from 5,595 rescuers, scored on rescuers held out of training
(5-fold GroupKFold), the forecast reaches log loss 1.358 against 1.466 for a
same-for-everyone baseline and 1.434 for a 4-feature logistic regression. Quadratic weighted
kappa is 0.305 and AUC for "still waiting at 100 days" is 0.758. After one-parameter
temperature scaling (T = 0.98) the long-wait calibration error is 0.020. In the fundraising
backtest a model-set goal misses the realised care days by 31.4 days on average against
35.4 for a flat goal (11% less), and the top 20% of pets by forecast account
for 30% of all care days (a random feed: 20%). With random folds instead
of rescuer-grouped folds log loss would read 1.314; adding description text would give
1.365.

How it was done, in the attached notebook:

* **Rescuer-grouped folds.** One rescuer lists many similar animals, so all headline numbers use 5-fold GroupKFold on the rescuer. The notebook also shows the more flattering random-fold number.
* **No peeking.** Boosting rounds are chosen on an inner split of each training fold.
* **Baselines.** The same forecast for every pet (what a flat goal amounts to), and a four-feature logistic regression.
* **Calibration.** A reliability table for "still waiting at 100 days" and one-parameter temperature scaling.
* **A backtest of the product itself.** On held-out pets: how many care days a forecast-set goal over-asks or under-asks compared with a flat goal, and what share of all care days falls in the top fifth of the donor feed.
* **Error analysis.** By species, age, photo count, rescuer size, health and group listings. The goal falls shortest for listings with no photo (by about 5.4 days on average, 341 pets) and for pets listed as injured or unwell (about 4.0 days, 515 pets). The campaign form lets the rescuer move the goal between 0.5 and 1.5 times the forecast for this reason.

## Cost per 1,000 active users against funds raised

* **Hosting:** RM0. The site is about 316 KB of static files, which fits the free plan of a static host.
* **Inference:** RM0. It runs on the visitor's device.
* **Payment fees:** paid out of gifts, not by the shelter up front. At Stripe Malaysia's published rate for domestic cards and FPX (3% + RM1.00), a week of cat bowls (RM17.50) loses RM1.53, or 8.7%. A month (RM75) loses RM3.25, or 4.3%. A single RM2.50 bowl would lose 43%, which is why gifts are grouped by the week and the smallest gift is four bowls.

No donation data exists in the starter set, so the funds side is an assumption, shown as a range:

| Of 1,000 visitors, share who give | Gifts at an average RM25 | Raised | Payment fees | Hosting and inference | Net to animals |
|---|---|---|---|---|---|
| 1% | 10 | RM250 | RM17.50 | RM0 | RM232.50 |
| 2% | 20 | RM500 | RM35 | RM0 | RM465 |
| 4% | 40 | RM1,000 | RM70 | RM0 | RM930 |

A sponsor match can add up to the same amount again. The fixed cost is zero at any volume, so the system cannot cost a rescuer more than it raises.

## Safeguards against bots and abuse

* **Goals have a ceiling.** A campaign cannot ask for more than 1.5 times the forecast, more than 100 days, or more than twice the reference bowl price. Because the goal is recomputed from the listing, an edited link cannot inflate it.
* **Campaigns close** when the goal is met.
* **The match follows donors.** Sponsor money is released only against completed donor payments, so scripted views or clicks earn nothing.
* **Checkout guards.** The demo rejects instant submissions, a hidden field only scripts fill, and more than six pledges in ten minutes. In production these belong to the payment provider's hosted checkout and fraud screening.
* **Who can raise money.** In production a campaign attaches to an existing PetFinder.my rescuer account.

## Limits

* The data is historical, from one platform and one country, and should be refitted on fresh listings before real use.
* The last adoption class is censored at 100 days, and class midpoints stand in for exact days.
* The forecast is correlational. The tips say so.
* New rescuers have no listing history, and the notebook reports them separately.
* Nothing here predicts how much a campaign will raise.
