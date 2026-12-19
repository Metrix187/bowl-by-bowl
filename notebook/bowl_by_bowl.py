# %% [markdown]
# # Bowl by Bowl: forecast the wait, so the fundraising goal can be finite
#
# **Bowl by Bowl** is a digital fundraising add-on for PetFinder.my, shelters and
# individual rescuers. A donor does not see a lonely "Donate now" button. They see
# one animal, a forecast of how long that animal is likely to wait for a home, and
# a goal measured in bowls: one bowl is one day of food. The goal is finite and
# specific because a model sets it.
#
# This notebook is the data science behind that product. It:
#
# 1. loads the PetFinder.my Adoption Prediction starter data (listing profiles and
#    how fast each pet was adopted),
# 2. trains a small gradient-boosted model that forecasts the wait from fields a
#    rescuer already fills in,
# 3. validates it with rescuer-grouped cross-validation against two baselines,
# 4. checks calibration, because a goal built on over-confident odds is a wrong goal,
# 5. backtests the fundraising use directly: how many care days would a
#    model-set goal over-ask or under-ask, compared with a flat goal,
# 6. looks at where the model is wrong, and
# 7. exports the model as plain JSON that the website runs in the visitor's
#    browser, with test vectors so the browser code can prove it matches.
#
# Nothing here calls a paid API or needs a GPU. The whole notebook runs on a CPU
# in a few minutes.
#
# **Data note.** Only the starter dataset provided for this hackathon is read.
# The live PetFinder.my site is never queried. No row of the dataset is written
# into the exported files: the website receives model parameters, aggregate
# metrics and made-up test profiles only.

# %%
import datetime
import json
import math
import os
import platform
import warnings

import lightgbm as lgb
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import sklearn
from scipy.optimize import minimize_scalar
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, cohen_kappa_score, log_loss, roc_auc_score
from sklearn.model_selection import GroupKFold, GroupShuffleSplit, StratifiedKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

warnings.filterwarnings("ignore")
pd.set_option("display.width", 160)
pd.set_option("display.max_columns", 40)

SEED = 20261219
OUT_DIR = os.environ.get("BBB_OUT_DIR", "/kaggle/working" if os.path.isdir("/kaggle/working") else ".")
os.makedirs(OUT_DIR, exist_ok=True)
print("python", platform.python_version(), "| lightgbm", lgb.__version__, "| sklearn", sklearn.__version__)

# %% [markdown]
# ## 1. Load the starter data
#
# The file is found by searching the input folder for a `train.csv` that has the
# Adoption Prediction columns, so the notebook keeps working if the folder layout
# changes. Set `BBB_DATA_DIR` to run it somewhere else.

# %%
def find_file(roots, filename, must_have_cols=None):
    """Return the first file called `filename` under `roots` whose header has `must_have_cols`."""
    for root in roots:
        if not root or not os.path.isdir(root):
            continue
        for dirpath, _dirnames, filenames in os.walk(root):
            if filename in filenames:
                path = os.path.join(dirpath, filename)
                if must_have_cols:
                    try:
                        cols = set(pd.read_csv(path, nrows=1).columns)
                    except Exception:
                        continue
                    if not set(must_have_cols) <= cols:
                        continue
                return path
    return None


ROOTS = [os.environ.get("BBB_DATA_DIR"), "/kaggle/input"]
TRAIN_PATH = find_file(ROOTS, "train.csv", ["AdoptionSpeed", "RescuerID", "PhotoAmt"])
if TRAIN_PATH is None:
    raise FileNotFoundError(
        "Could not find the Adoption Prediction train.csv. On Kaggle, add the "
        "'PetFinder.my - AI Fur Good' competition data to this notebook. Elsewhere, "
        "set BBB_DATA_DIR to a folder that holds it."
    )
DATA_ROOT = os.path.dirname(os.path.dirname(TRAIN_PATH))
SYNTHETIC = os.path.exists(os.path.join(DATA_ROOT, "SYNTHETIC.txt"))
print("train.csv:", TRAIN_PATH)
if SYNTHETIC:
    print("NOTE: this is the synthetic smoke-test data, not PetFinder.my data. "
          "Every number below is meaningless until the notebook runs on the real starter data.")

raw = pd.read_csv(TRAIN_PATH)
print(raw.shape)
raw.head(3)

# %%
def read_labels(filename, id_col, name_col):
    path = find_file([DATA_ROOT, os.path.dirname(DATA_ROOT)] + ROOTS, filename, [id_col, name_col])
    if path is None:
        return {}
    t = pd.read_csv(path)
    return {int(i): str(nm) for i, nm in zip(t[id_col], t[name_col])}


STATE_NAMES = read_labels("state_labels.csv", "StateID", "StateName")
COLOR_NAMES = read_labels("color_labels.csv", "ColorID", "ColorName")
BREED_NAMES = read_labels("breed_labels.csv", "BreedID", "BreedName")
MIXED_BREED_ID = next((i for i, nm in BREED_NAMES.items() if nm.strip().lower() == "mixed breed"), 307)
print(len(STATE_NAMES), "states |", len(COLOR_NAMES), "colours |", len(BREED_NAMES), "breeds | mixed breed id", MIXED_BREED_ID)

# %% [markdown]
# ## 2. What is being predicted
#
# `AdoptionSpeed` has five classes. The product needs days, so each class is
# mapped to a representative number of days in care inside a 100-day planning
# window. The last class is censored (the pet was still waiting at 100 days), so
# every forecast in this notebook is a forecast of **care days within the first
# 100 days**, never of the full wait.

# %%
CLASS_LABELS = ["same day", "1 to 7 days", "8 to 30 days", "31 to 90 days", "no adoption by 100 days"]
CLASS_DAYS = np.array([0.0, 4.0, 19.0, 60.0, 100.0])  # midpoints; class 4 capped at the horizon
HORIZON_DAYS = 100
N_CLASS = 5

y = raw["AdoptionSpeed"].astype(int).values
groups = raw["RescuerID"].astype(str).values
dist = pd.Series(y).value_counts(normalize=True).sort_index()
print(pd.DataFrame({"class": CLASS_LABELS, "days used": CLASS_DAYS, "share": dist.values.round(3)}).to_string(index=False))
print(f"\nmean care days within {HORIZON_DAYS} days: {CLASS_DAYS[y].mean():.1f}")
print(f"rescuers: {len(set(groups))} | listings per rescuer: median {pd.Series(groups).value_counts().median():.0f}, "
      f"max {pd.Series(groups).value_counts().max()}")

# %% [markdown]
# ## 3. Features a rescuer can type into a form
#
# The deployed model may only use fields that exist at the moment a rescuer
# creates a campaign, and that a browser can compute without a server. That rules
# out image embeddings and the Google sentiment files, on purpose, so the model
# costs nothing to run. Section 8 tests one such addition, the description text,
# and it did not improve the held-out score.
#
# Every feature below has a matching line in the website's `model.js`.

# %%
FEATURES = [
    "type", "age_months", "is_mixed", "gender", "color1", "n_colors", "maturity_size",
    "fur_length", "vaccinated", "dewormed", "sterilized", "health", "quantity", "fee",
    "state_freq", "rescuer_listings", "video_amt", "photo_amt", "desc_chars", "desc_words",
    "desc_nonascii_share", "name_missing",
]

STATE_FREQ = (raw["State"].astype(int).value_counts(normalize=True)).to_dict()
RESCUER_COUNT = raw["RescuerID"].astype(str).value_counts().to_dict()


def name_is_missing(name):
    if not isinstance(name, str):
        return 1
    s = name.strip().lower()
    if s == "":
        return 1
    return int(("no name" in s) or ("unnamed" in s) or ("not named" in s))


def featurize(df, rescuer_listings=None):
    """Raw listing columns -> the model's feature table. Mirrors featurize() in model.js."""
    out = pd.DataFrame(index=df.index)
    desc = df["Description"].fillna("").astype(str).str.strip()
    out["type"] = df["Type"].astype(int)
    out["age_months"] = df["Age"].astype(float)
    b1 = df["Breed1"].astype(int)
    b2 = df["Breed2"].fillna(0).astype(int)
    out["is_mixed"] = ((b1 == MIXED_BREED_ID) | (b2 == MIXED_BREED_ID) | ((b2 != 0) & (b2 != b1))).astype(int)
    out["gender"] = df["Gender"].astype(int)
    out["color1"] = df["Color1"].astype(int)
    out["n_colors"] = (df[["Color1", "Color2", "Color3"]].fillna(0).astype(int) > 0).sum(axis=1)
    out["maturity_size"] = df["MaturitySize"].astype(int)
    out["fur_length"] = df["FurLength"].astype(int)
    out["vaccinated"] = df["Vaccinated"].astype(int)
    out["dewormed"] = df["Dewormed"].astype(int)
    out["sterilized"] = df["Sterilized"].astype(int)
    out["health"] = df["Health"].astype(int)
    out["quantity"] = df["Quantity"].astype(float)
    out["fee"] = df["Fee"].astype(float)
    out["state_freq"] = df["State"].astype(int).map(STATE_FREQ).fillna(0.0).astype(float)
    if rescuer_listings is None:
        rescuer_listings = df["RescuerID"].astype(str).map(RESCUER_COUNT).fillna(1)
    out["rescuer_listings"] = np.asarray(rescuer_listings, dtype=float)
    out["video_amt"] = df["VideoAmt"].fillna(0).astype(float)
    out["photo_amt"] = df["PhotoAmt"].fillna(0).astype(float)
    out["desc_chars"] = desc.str.len().astype(float)
    out["desc_words"] = desc.apply(lambda s: float(len(s.split())))
    out["desc_nonascii_share"] = desc.apply(lambda s: (sum(ord(c) > 127 for c in s) / len(s)) if s else 0.0)
    out["name_missing"] = df["Name"].apply(name_is_missing).astype(int)
    return out[FEATURES].astype(float)


X = featurize(raw)
print(X.describe().T[["mean", "min", "max"]].round(2).to_string())

# %% [markdown]
# `rescuer_listings` counts how many listings the same rescuer has in the data.
# It is a profile fact, not an outcome, so it does not leak the label. It is
# still a caveat for deployment: on the website a rescuer types this number in,
# and a new rescuer has no history. The error analysis reports small rescuers
# separately for that reason.

# %% [markdown]
# ## 4. Validation design
#
# * **Grouped by rescuer.** One rescuer often lists many similar animals. A plain
#   random split puts the same rescuer on both sides and flatters the model. All
#   headline numbers use 5-fold `GroupKFold` on `RescuerID`. Section 8 shows the
#   random-split number next to it so the size of that flattery is visible.
# * **No peeking for early stopping.** The number of boosting rounds for each
#   fold is chosen on an inner split of that fold's training rescuers, then the
#   model is refit and scored once on the held-out rescuers.
# * **Baselines.** (a) class shares from the training fold, the same forecast for
#   every pet, which is what a flat goal amounts to. (b) a logistic regression on
#   species, age, photo count and whether there is a fee.

# %%
LGB_PARAMS = dict(
    objective="multiclass", num_class=N_CLASS, learning_rate=0.08, num_leaves=15,
    min_child_samples=40, feature_fraction=0.8, bagging_fraction=0.8, bagging_freq=1,
    lambda_l2=1.0, verbose=-1, seed=SEED, deterministic=True, force_row_wise=True, num_threads=4,
)
MAX_ROUNDS = 300  # also caps the size of the file the browser downloads


def pick_rounds(Xtr, ytr, gtr, params=LGB_PARAMS):
    inner = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=SEED)
    a, b = next(inner.split(Xtr, ytr, gtr))
    booster = lgb.train(
        params, lgb.Dataset(Xtr.iloc[a], ytr[a]), num_boost_round=MAX_ROUNDS,
        valid_sets=[lgb.Dataset(Xtr.iloc[b], ytr[b])],
        callbacks=[lgb.early_stopping(40, verbose=False)],
    )
    return max(20, int(booster.best_iteration or MAX_ROUNDS))


def fit_lgb(Xtr, ytr, rounds, params=LGB_PARAMS):
    return lgb.train(params, lgb.Dataset(Xtr, ytr), num_boost_round=rounds)


def simple_features(Xf):
    return np.column_stack([
        (Xf["type"] == 1).astype(float), np.log1p(Xf["age_months"]), np.log1p(Xf["photo_amt"]),
        (Xf["fee"] > 0).astype(float),
    ])


def full_probs(model, Xs):
    """predict_proba padded to all five classes, in case a fold lacks one."""
    p = model.predict_proba(Xs)
    full = np.full((len(Xs), N_CLASS), 1e-6)
    full[:, model.classes_.astype(int)] = p
    return full / full.sum(axis=1, keepdims=True)


def run_cv(Xf, y, splits, groups_for_inner, fixed_rounds=None, extra=None):
    """Out-of-fold probabilities for the prior, the simple baseline and LightGBM."""
    n = len(y)
    oof = {k: np.zeros((n, N_CLASS)) for k in ["prior", "simple", "lgb"]}
    fold_id = np.zeros(n, dtype=int)
    rounds_used = []
    for k, (tr, va) in enumerate(splits):
        fold_id[va] = k
        prior = np.bincount(y[tr], minlength=N_CLASS) / len(tr)
        oof["prior"][va] = prior
        lr = make_pipeline(StandardScaler(), LogisticRegression(max_iter=500))
        lr.fit(simple_features(Xf.iloc[tr]), y[tr])
        oof["simple"][va] = full_probs(lr, simple_features(Xf.iloc[va]))
        Xtr, Xva = Xf.iloc[tr], Xf.iloc[va]
        if extra is not None:
            Etr, Eva = extra(tr, va)
            Xtr = pd.concat([Xtr.reset_index(drop=True), Etr], axis=1)
            Xva = pd.concat([Xva.reset_index(drop=True), Eva], axis=1)
        rounds = fixed_rounds or pick_rounds(Xtr, y[tr], groups_for_inner[tr])
        rounds_used.append(rounds)
        oof["lgb"][va] = fit_lgb(Xtr, y[tr], rounds).predict(Xva)
    return oof, fold_id, rounds_used


group_splits = list(GroupKFold(n_splits=5).split(X, y, groups))
oof, fold_id, rounds_used = run_cv(X, y, group_splits, groups)
print("boosting rounds chosen per fold:", rounds_used)

# %% [markdown]
# ## 5. Headline results
#
# Metrics, all on rescuers the model never saw:
#
# * **log loss** over the five classes: the honest measure of the probabilities.
# * **quadratic weighted kappa** on the most likely class: the metric of the
#   original Adoption Prediction competition, for comparison with public work.
# * **AUC, long wait**: can the model rank pets that were still waiting at 100
#   days above pets that were not. The donor feed is ranked by this.
# * **care-day error**: mean absolute gap, in days, between the forecast care
#   days and the realised care days inside the 100-day window. The goal shown to
#   donors is built from this number, so it matters most.

# %%
def expected_days(P):
    return P @ CLASS_DAYS


def score(y, P):
    true_days = CLASS_DAYS[y]
    pred_days = expected_days(P)
    long_wait = (y == 4).astype(int)
    out = {
        "log_loss": float(log_loss(y, P, labels=list(range(N_CLASS)))),
        "qwk": float(cohen_kappa_score(y, P.argmax(1), weights="quadratic")),
        "accuracy": float(accuracy_score(y, P.argmax(1))),
        "auc_long_wait": float(roc_auc_score(long_wait, P[:, 4])) if 0 < long_wait.mean() < 1 else float("nan"),
        "brier_long_wait": float(np.mean((P[:, 4] - long_wait) ** 2)),
        "care_days_mae": float(np.mean(np.abs(pred_days - true_days))),
        "care_days_bias": float(np.mean(pred_days - true_days)),
    }
    return out


def fold_spread(y, P, fold_id, key):
    vals = [score(y[fold_id == k], P[fold_id == k])[key] for k in sorted(set(fold_id))]
    return float(np.std(vals))


rows = []
for name, label in [("prior", "Baseline A: same forecast for every pet"),
                    ("simple", "Baseline B: logistic regression, 4 features"),
                    ("lgb", "Bowl by Bowl model: LightGBM, 22 form fields")]:
    s = score(y, oof[name])
    s["model"] = label
    s["log_loss_fold_sd"] = fold_spread(y, oof[name], fold_id, "log_loss")
    rows.append(s)
headline = pd.DataFrame(rows).set_index("model")
print(headline.round(4).T.to_string())

# %% [markdown]
# ## 6. Calibration
#
# The goal shown to a donor is an expectation over the five classes, so the
# probabilities have to mean what they say. Two checks:
#
# * a reliability table for "still waiting at 100 days": pets are sorted into ten
#   bins by predicted chance, and each bin's average prediction is compared with
#   the share that really were still waiting;
# * one-parameter temperature scaling, fitted on the out-of-fold predictions. If
#   the fitted temperature is close to 1 the model was already calibrated. The
#   website applies the fitted temperature. (It is fitted on the same
#   out-of-fold predictions it is scored on. With a single parameter the
#   optimism is small, and it is flagged here so nobody has to guess.)

# %%
def apply_temperature(P, T):
    logp = np.log(np.clip(P, 1e-12, 1)) / T
    logp -= logp.max(axis=1, keepdims=True)
    Q = np.exp(logp)
    return Q / Q.sum(axis=1, keepdims=True)


def fit_temperature(y, P):
    res = minimize_scalar(lambda T: log_loss(y, apply_temperature(P, T), labels=list(range(N_CLASS))),
                          bounds=(0.5, 3.0), method="bounded")
    return float(res.x)


def reliability(event, p, bins=10):
    order = pd.qcut(pd.Series(p).rank(method="first"), bins, labels=False)
    tab = pd.DataFrame({"bin": order, "p": p, "y": event}).groupby("bin").agg(
        n=("y", "size"), predicted=("p", "mean"), observed=("y", "mean"))
    ece = float((tab["n"] / tab["n"].sum() * (tab["predicted"] - tab["observed"]).abs()).sum())
    return tab, ece


TEMPERATURE = fit_temperature(y, oof["lgb"])
P_cal = apply_temperature(oof["lgb"], TEMPERATURE)
rel_raw, ece_raw = reliability((y == 4).astype(int), oof["lgb"][:, 4])
rel_cal, ece_cal = reliability((y == 4).astype(int), P_cal[:, 4])
print(f"fitted temperature: {TEMPERATURE:.3f}")
print(f"expected calibration error, long wait: raw {ece_raw:.4f} -> scaled {ece_cal:.4f}")
print(f"log loss: raw {score(y, oof['lgb'])['log_loss']:.4f} -> scaled {score(y, P_cal)['log_loss']:.4f}")
print("\nreliability after scaling (still waiting at 100 days):")
print(rel_cal.round(3).to_string())

fig, ax = plt.subplots(figsize=(5.2, 5))
ax.plot([0, 1], [0, 1], color="#999999", lw=1, ls="--", label="perfect")
ax.plot(rel_raw["predicted"], rel_raw["observed"], marker="o", color="#b9772b", label=f"raw (ECE {ece_raw:.3f})")
ax.plot(rel_cal["predicted"], rel_cal["observed"], marker="o", color="#1f6f78", label=f"temperature scaled (ECE {ece_cal:.3f})")
ax.set_xlabel("predicted chance of still waiting at 100 days")
ax.set_ylabel("observed share")
ax.set_title("Reliability on unseen rescuers")
ax.legend(frameon=False)
fig.tight_layout()
fig.savefig(os.path.join(OUT_DIR, "calibration.png"), dpi=140)
plt.close(fig)

# %% [markdown]
# ## 7. Backtest of the fundraising use
#
# Accuracy numbers do not say whether the model helps raise money well. This
# section replays the product on held-out pets.
#
# Each pet gets a goal in care days. After the fact we know the realised care
# days inside the 100-day window. A goal that is too high asks donors for money
# that pet did not need (in the product it rolls over to the rescuer's next
# longest-waiting pet, but it is still a wrong ask). A goal that is too low
# leaves care days unfunded. Three ways to set the goal are compared:
#
# * **flat**: every pet gets the training-fold average (what a sitewide
#   "sponsor a pet for RM X" button does),
# * **simple**: forecast from Baseline B,
# * **model**: forecast from the calibrated LightGBM model.
#
# Then the donor feed. The feed and the sponsor match both push attention to the
# pets forecast to wait longest. The check: of all care days that really
# happened, what share belonged to the top 20% of pets by forecast. A random
# feed would capture 20%.

# %%
def goal_backtest(y, P):
    true_days = CLASS_DAYS[y]
    goal = expected_days(P)
    order = np.argsort(-goal, kind="stable")
    top = order[: max(1, int(0.2 * len(y)))]
    return {
        "goal_mae_days": float(np.mean(np.abs(goal - true_days))),
        "over_asked_days_per_pet": float(np.mean(np.clip(goal - true_days, 0, None))),
        "unfunded_days_per_pet": float(np.mean(np.clip(true_days - goal, 0, None))),
        "top20_share_of_care_days": float(true_days[top].sum() / max(true_days.sum(), 1e-9)),
        "top20_long_wait_rate": float((y[top] == 4).mean()),
    }


backtest = pd.DataFrame({
    "flat goal": goal_backtest(y, oof["prior"]),
    "simple forecast": goal_backtest(y, apply_temperature(oof["simple"], 1.0)),
    "Bowl by Bowl model": goal_backtest(y, P_cal),
}).T
backtest["base_long_wait_rate"] = float((y == 4).mean())
print(backtest.round(3).to_string())
mae_gain = 1 - backtest.loc["Bowl by Bowl model", "goal_mae_days"] / backtest.loc["flat goal", "goal_mae_days"]
print(f"\nmodel-set goals cut the care-day goal error by {100 * mae_gain:.1f}% against a flat goal")

# %% [markdown]
# ## 8. What the simple, free-to-run model gives up
#
# Two honesty checks.
#
# **Random split versus rescuer split.** Same model, same settings, but folds
# drawn at random. The gap between the two is the part of the score that comes
# from recognising a rescuer, which a new rescuer does not benefit from.
#
# **Adding the description text.** A TF-IDF bag of words reduced to 50 SVD
# components, fitted inside each training fold, is added to the features. This
# cannot ship to the browser as cheaply, so it is not deployed. On the
# rescuer-grouped folds it did not improve the held-out score.

# %%
median_rounds = int(np.median(rounds_used))
random_splits = list(StratifiedKFold(n_splits=5, shuffle=True, random_state=SEED).split(X, y))
oof_random, fold_random, _ = run_cv(X, y, random_splits, groups, fixed_rounds=median_rounds)

desc_all = raw["Description"].fillna("").astype(str)


def text_svd(tr, va):
    vec = TfidfVectorizer(min_df=3, max_features=20000, ngram_range=(1, 2), sublinear_tf=True)
    Ttr = vec.fit_transform(desc_all.iloc[tr])
    Tva = vec.transform(desc_all.iloc[va])
    k = int(min(50, max(2, Ttr.shape[1] - 1)))
    svd = TruncatedSVD(n_components=k, random_state=SEED)
    cols = [f"text_svd_{i}" for i in range(k)]
    return pd.DataFrame(svd.fit_transform(Ttr), columns=cols), pd.DataFrame(svd.transform(Tva), columns=cols)


oof_text, _, _ = run_cv(X, y, group_splits, groups, extra=text_svd)

ablation = pd.DataFrame({
    "deployed model, rescuer-grouped folds": score(y, oof["lgb"]),
    "deployed model, random folds (flattering)": score(y, oof_random["lgb"]),
    "plus description text, rescuer-grouped folds": score(y, oof_text["lgb"]),
}).T[["log_loss", "qwk", "auc_long_wait", "care_days_mae"]]
print(ablation.round(4).to_string())

# %% [markdown]
# ## 9. Where the model is wrong
#
# Errors are broken out by segment on the held-out predictions. `bias_days` is
# forecast minus realised: positive means the goal over-asks for that group,
# negative means it leaves care days unfunded. Segments with a large bias are
# the ones where a rescuer should override the suggested goal, and the website
# lets them.

# %%
def band(values, edges, labels):
    return pd.cut(values, bins=edges, labels=labels, right=True, include_lowest=True).astype(str)


seg = pd.DataFrame({
    "species": np.where(X["type"] == 1, "dog", "cat"),
    "age": band(X["age_months"], [-1, 3, 12, 36, 1e9], ["0 to 3 months", "4 to 12 months", "1 to 3 years", "over 3 years"]),
    "photos": band(X["photo_amt"], [-1, 0, 3, 1e9], ["no photo", "1 to 3 photos", "4 or more photos"]),
    "rescuer size": band(X["rescuer_listings"], [-1, 1, 10, 1e9], ["1 listing", "2 to 10 listings", "over 10 listings"]),
    "health": np.where(X["health"] <= 1, "healthy", "injured or unwell"),
    "group listing": np.where(X["quantity"] > 1, "several animals", "one animal"),
})
true_days = CLASS_DAYS[y]
pred_days = expected_days(P_cal)
seg_rows = []
for col in seg.columns:
    for value, idx in seg.groupby(col).groups.items():
        idx = np.asarray(idx)
        if len(idx) < 30:
            continue
        seg_rows.append({
            "segment": col, "value": value, "n": int(len(idx)),
            "long_wait_rate": float((y[idx] == 4).mean()),
            "mae_days": float(np.mean(np.abs(pred_days[idx] - true_days[idx]))),
            "bias_days": float(np.mean(pred_days[idx] - true_days[idx])),
            "log_loss": float(log_loss(y[idx], P_cal[idx], labels=list(range(N_CLASS)))),
        })
segments = pd.DataFrame(seg_rows)
print(segments.round(3).to_string(index=False))
worst = segments.reindex(segments["bias_days"].abs().sort_values(ascending=False).index).head(3)
print("\nlargest goal bias:")
for _, r in worst.iterrows():
    direction = "over-asks" if r["bias_days"] > 0 else "under-asks"
    print(f"  {r['segment']} = {r['value']}: {direction} by {abs(r['bias_days']):.1f} days on average (n={r['n']})")

# %%
conf = pd.crosstab(pd.Series(y, name="actual"), pd.Series(P_cal.argmax(1), name="most likely class"), normalize="index")
conf = conf.reindex(index=range(N_CLASS), columns=range(N_CLASS), fill_value=0.0)
print("row-normalised confusion matrix (rows: actual class):")
print(conf.round(2).to_string())
print("\nThe model rarely names 'same day' as most likely because that class is small. "
      "The product never uses the most likely class, only the expected care days and the long-wait chance.")

# %% [markdown]
# ## 10. Final model and what drives it
#
# The shipped model is trained on every listing with the median number of rounds
# from the grouped folds. Gain importance shows which form fields carry the
# forecast. It is an association in historical listings, not proof that changing
# a field changes the outcome, and the website's tips say so.

# %%
final_model = fit_lgb(X, y, median_rounds)
importance = pd.Series(final_model.feature_importance("gain"), index=FEATURES).sort_values(ascending=False)
importance = (importance / importance.sum()).round(4)
print(importance.head(12).to_string())

fig, ax = plt.subplots(figsize=(6, 4.6))
importance.head(12)[::-1].plot.barh(ax=ax, color="#1f6f78")
ax.set_xlabel("share of total gain")
ax.set_title("Which form fields carry the forecast")
fig.tight_layout()
fig.savefig(os.path.join(OUT_DIR, "importance.png"), dpi=140)
plt.close(fig)

by_photos = pd.DataFrame({"photos": np.clip(X["photo_amt"], 0, 8).astype(int), "realised": true_days, "forecast": pred_days})
print("\ncare days by photo count (8 means 8 or more), held-out forecasts:")
print(by_photos.groupby("photos").agg(n=("realised", "size"), realised=("realised", "mean"), forecast=("forecast", "mean")).round(1).to_string())

# %% [markdown]
# ## 11. Export for the browser
#
# The trees are flattened into arrays and written as JSON. The website walks
# them with a few dozen lines of JavaScript: no server, no ONNX runtime, no
# model download beyond this one file. Leaf values are rounded to 8 significant
# digits to keep the download small; the check below confirms the rounded export
# still matches LightGBM.
#
# To prove the browser code computes the same thing, the export carries test
# vectors. They are **made-up profiles**, generated below, never rows of the
# dataset. The repository's test recomputes them and must agree to six decimals.

# %%
def flatten_tree(structure):
    f, t, l, r, v = [], [], [], [], []

    def walk(node):
        i = len(f)
        f.append(-1); t.append(0.0); l.append(-1); r.append(-1); v.append(0.0)
        if "leaf_value" in node and "split_feature" not in node:
            v[i] = float(f"{node['leaf_value']:.8g}")  # 8 significant digits keeps the file small
            return i
        if node.get("decision_type", "<=") != "<=":
            raise ValueError("only numeric '<=' splits are supported by the browser runtime")
        f[i] = int(node["split_feature"])
        t[i] = float(node["threshold"])
        l[i] = walk(node["left_child"])
        r[i] = walk(node["right_child"])
        return i

    walk(structure)
    return {"f": f, "t": t, "l": l, "r": r, "v": v}


dump = final_model.dump_model()
trees = [flatten_tree(info["tree_structure"]) for info in dump["tree_info"]]
assert len(trees) == median_rounds * N_CLASS


def predict_from_export(trees, Xn, temperature):
    """Reference implementation of the browser runtime, in Python."""
    rawscore = np.zeros((Xn.shape[0], N_CLASS))
    for ti, tr in enumerate(trees):
        for row in range(Xn.shape[0]):
            i = 0
            while tr["f"][i] >= 0:
                i = tr["l"][i] if Xn[row, tr["f"][i]] <= tr["t"][i] else tr["r"][i]
            rawscore[row, ti % N_CLASS] += tr["v"][i]
    z = rawscore / temperature
    z -= z.max(axis=1, keepdims=True)
    P = np.exp(z)
    return P / P.sum(axis=1, keepdims=True)


rng = np.random.default_rng(SEED)
state_ids = sorted(STATE_FREQ, key=lambda s: -STATE_FREQ[s])
words = "gentle playful rescued from the market loves people and other pets needs a calm home".split()
profiles = []
for i in range(40):
    n_words = int(rng.choice([0, 6, 25, 80, 160]))
    profiles.append({
        "type": int(rng.choice([1, 2])), "name": str(rng.choice(["Test Pet", "", "No Name", "Demo"])),
        "age": int(rng.choice([1, 2, 3, 6, 12, 24, 48, 96])), "mixed": bool(rng.random() < 0.6),
        "gender": int(rng.choice([1, 2, 3])), "color1": int(rng.integers(1, 8)), "nColors": int(rng.integers(1, 4)),
        "size": int(rng.integers(1, 5)), "fur": int(rng.integers(1, 4)),
        "vaccinated": int(rng.integers(1, 4)), "dewormed": int(rng.integers(1, 4)), "sterilized": int(rng.integers(1, 4)),
        "health": int(rng.choice([1, 1, 1, 2, 3])), "quantity": int(rng.choice([1, 1, 1, 2, 5])),
        "fee": int(rng.choice([0, 0, 0, 50, 150])), "state": int(rng.choice(state_ids)),
        "rescuerListings": int(rng.choice([1, 2, 5, 20, 150])), "videos": int(rng.choice([0, 0, 1])),
        "photos": int(rng.choice([0, 1, 2, 3, 5, 9])),
        "description": " ".join(rng.choice(words, n_words)) + (" 小猫" if i % 7 == 0 else ""),
    })


def profiles_to_frame(profiles):
    other_breed = next((b for b in BREED_NAMES if b != MIXED_BREED_ID), MIXED_BREED_ID + 1)
    rows = []
    for p in profiles:
        colors = [p["color1"]] + [1] * (p["nColors"] - 1) + [0] * (3 - p["nColors"])
        rows.append({
            "Type": p["type"], "Name": p["name"], "Age": p["age"],
            "Breed1": MIXED_BREED_ID if p["mixed"] else other_breed, "Breed2": 0, "Gender": p["gender"],
            "Color1": colors[0], "Color2": colors[1], "Color3": colors[2],
            "MaturitySize": p["size"], "FurLength": p["fur"], "Vaccinated": p["vaccinated"],
            "Dewormed": p["dewormed"], "Sterilized": p["sterilized"], "Health": p["health"],
            "Quantity": p["quantity"], "Fee": p["fee"], "State": p["state"], "RescuerID": "made-up",
            "VideoAmt": p["videos"], "Description": p["description"], "PhotoAmt": p["photos"],
        })
    return pd.DataFrame(rows)


frame = profiles_to_frame(profiles)
Xp = featurize(frame, rescuer_listings=[p["rescuerListings"] for p in profiles])
P_lgb = apply_temperature(final_model.predict(Xp), TEMPERATURE)
P_exp = predict_from_export(trees, Xp.values, TEMPERATURE)
max_gap = float(np.abs(P_lgb - P_exp).max())
print(f"largest gap between LightGBM and the exported trees on 40 made-up profiles: {max_gap:.2e}")
assert max_gap < 1e-6, "exported trees do not reproduce LightGBM"

parity = [{"profile": p, "features": [float(v) for v in Xp.iloc[i].values], "probs": [float(v) for v in P_exp[i]]}
          for i, p in enumerate(profiles)]

# %%
def clean(obj):
    """Make numpy numbers and NaN safe for strict JSON."""
    if isinstance(obj, dict):
        return {str(k): clean(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [clean(v) for v in obj]
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (float, np.floating)):
        return None if (math.isnan(obj) or math.isinf(obj)) else float(obj)
    return obj


metrics = {
    "synthetic": bool(SYNTHETIC),
    "n_listings": int(len(raw)),
    "n_rescuers": int(len(set(groups))),
    "validation": "5-fold GroupKFold on RescuerID; rounds chosen on an inner rescuer split",
    "class_labels": CLASS_LABELS,
    "class_share": [float(v) for v in dist.values],
    "headline": headline.reset_index().to_dict(orient="records"),
    "calibration": {
        "temperature": TEMPERATURE, "ece_long_wait_raw": ece_raw, "ece_long_wait_scaled": ece_cal,
        "log_loss_scaled": score(y, P_cal)["log_loss"],
        "reliability_scaled": rel_cal.reset_index().to_dict(orient="records"),
    },
    "backtest": backtest.reset_index().rename(columns={"index": "policy"}).to_dict(orient="records"),
    "goal_error_cut_vs_flat": float(mae_gain),
    "ablation": ablation.reset_index().rename(columns={"index": "setup"}).to_dict(orient="records"),
    "segments": segments.to_dict(orient="records"),
    "importance": importance.to_dict(),
    "rounds": median_rounds,
}

model_json = {
    "meta": {
        "name": "bowl-by-bowl-wait-forecast",
        "format": 1,
        "created": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d"),
        "synthetic": bool(SYNTHETIC),
        "trained_on": ("synthetic smoke-test rows (not real data)" if SYNTHETIC
                       else "PetFinder.my Adoption Prediction starter data, train.csv"),
        "n_listings": int(len(raw)),
        "lightgbm": lgb.__version__,
        "rounds": median_rounds,
        "horizon_days": HORIZON_DAYS,
        "summary": {
            "log_loss": metrics["calibration"]["log_loss_scaled"],
            "qwk": score(y, P_cal)["qwk"],
            "auc_long_wait": score(y, P_cal)["auc_long_wait"],
            "care_days_mae": float(backtest.loc["Bowl by Bowl model", "goal_mae_days"]),
            "care_days_mae_flat": float(backtest.loc["flat goal", "goal_mae_days"]),
            "top20_share_of_care_days": float(backtest.loc["Bowl by Bowl model", "top20_share_of_care_days"]),
            "ece_long_wait": ece_cal,
        },
    },
    "features": FEATURES,
    "class_labels": CLASS_LABELS,
    "class_days": [float(d) for d in CLASS_DAYS],
    "num_class": N_CLASS,
    "temperature": TEMPERATURE,
    "encoders": {
        "state_freq": {str(k): float(v) for k, v in STATE_FREQ.items()},
        "state_names": {str(k): v for k, v in STATE_NAMES.items() if k in STATE_FREQ},
        "color_names": {str(k): v for k, v in COLOR_NAMES.items() if 1 <= k <= 7},
    },
    "trees": trees,
    "parity": parity,
}

with open(os.path.join(OUT_DIR, "model.json"), "w") as fh:
    json.dump(clean(model_json), fh, separators=(",", ":"), allow_nan=False)
with open(os.path.join(OUT_DIR, "metrics.json"), "w") as fh:
    json.dump(clean(metrics), fh, indent=1, allow_nan=False)
size_kb = os.path.getsize(os.path.join(OUT_DIR, "model.json")) / 1024
print(f"wrote model.json ({size_kb:.0f} KB, {len(trees)} trees) and metrics.json to {OUT_DIR}")

# %% [markdown]
# ## 12. Numbers for the writeup
#
# The cell below prints the validation paragraph used in the project writeup, so
# the writeup can never drift from what this notebook measured.

# %%
m = score(y, P_cal)
b_model, b_flat = backtest.loc["Bowl by Bowl model"], backtest.loc["flat goal"]
summary = f"""On {len(raw):,} listings from {len(set(groups)):,} rescuers, scored on rescuers held out of training
(5-fold GroupKFold), the forecast reaches log loss {m['log_loss']:.3f} against {headline.iloc[0]['log_loss']:.3f} for a
same-for-everyone baseline and {headline.iloc[1]['log_loss']:.3f} for a 4-feature logistic regression. Quadratic weighted
kappa is {m['qwk']:.3f} and AUC for "still waiting at 100 days" is {m['auc_long_wait']:.3f}. After one-parameter
temperature scaling (T = {TEMPERATURE:.2f}) the long-wait calibration error is {ece_cal:.3f}. In the fundraising
backtest a model-set goal misses the realised care days by {b_model['goal_mae_days']:.1f} days on average against
{b_flat['goal_mae_days']:.1f} for a flat goal ({100 * mae_gain:.0f}% less), and the top 20% of pets by forecast account
for {100 * b_model['top20_share_of_care_days']:.0f}% of all care days (a random feed: 20%). With random folds instead
of rescuer-grouped folds log loss would read {ablation.iloc[1]['log_loss']:.3f}; adding description text would give
{ablation.iloc[2]['log_loss']:.3f}."""
print(summary)
with open(os.path.join(OUT_DIR, "writeup_numbers.md"), "w") as fh:
    fh.write(summary + "\n")

# %% [markdown]
# ## Limits
#
# * The data is historical listings from one platform and one country. The
#   forecast should be re-fitted on fresh PetFinder.my data before real use.
# * The last class is censored at 100 days. The model forecasts care days inside
#   that window and says nothing about what happens after it.
# * Class midpoints stand in for exact days, which the data does not contain.
# * The forecast is correlational. More photos go with faster adoption in the
#   data; that is not proof that adding photos causes it.
# * `rescuer_listings` helps experienced rescuers' forecasts more than new
#   rescuers'. Section 9 reports the single-listing group on its own line.
# * No donation data exists in the starter set, so nothing here predicts how
#   much a campaign will raise. The writeup states those assumptions separately.
