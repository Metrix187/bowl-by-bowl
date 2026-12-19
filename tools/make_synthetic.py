"""Make a SYNTHETIC stand-in for the PetFinder.my adoption-prediction files.

Why this exists: the real competition data may only be used by people who have
accepted the competition rules, and it must not be redistributed. This script
writes made-up rows with the same column names so the notebook can be smoke
tested anywhere. Nothing here is real PetFinder.my data, and a model trained on
it says nothing about real pets.

Usage: python tools/make_synthetic.py OUT_DIR [N_ROWS]
"""
import os
import sys

import numpy as np
import pandas as pd

out = sys.argv[1]
n = int(sys.argv[2]) if len(sys.argv) > 2 else 6000
rng = np.random.default_rng(7)
os.makedirs(os.path.join(out, "train"), exist_ok=True)

states = ["Johor", "Kedah", "Kelantan", "Kuala Lumpur", "Labuan", "Melaka",
          "Negeri Sembilan", "Pahang", "Perak", "Perlis", "Pulau Pinang",
          "Sabah", "Sarawak", "Selangor", "Terengganu"]
state_ids = np.arange(90001, 90001 + len(states))  # made-up ids on purpose
pd.DataFrame({"StateID": state_ids, "StateName": states}).to_csv(
    os.path.join(out, "state_labels.csv"), index=False)
colors = ["Black", "Brown", "Golden", "Yellow", "Cream", "Gray", "White"]
pd.DataFrame({"ColorID": range(1, 8), "ColorName": colors}).to_csv(
    os.path.join(out, "color_labels.csv"), index=False)
breeds = pd.DataFrame({
    "BreedID": [1, 2, 3, 4, 5, 6],
    "Type": [1, 1, 1, 2, 2, 1],
    "BreedName": ["Synthetic Hound", "Synthetic Terrier", "Synthetic Spitz",
                  "Synthetic Shorthair", "Synthetic Longhair", "Mixed Breed"],
})
breeds.to_csv(os.path.join(out, "breed_labels.csv"), index=False)

n_rescuers = n // 4
rescuer_pool = np.array([f"synth-rescuer-{i:05d}" for i in range(n_rescuers)])
weights = rng.pareto(1.2, n_rescuers) + 0.05
weights /= weights.sum()
rescuer = rng.choice(rescuer_pool, size=n, p=weights)

typ = rng.choice([1, 2], n, p=[0.54, 0.46])
age = np.clip(rng.gamma(0.9, 11, n).round(), 0, 255).astype(int)
mixed = rng.random(n) < 0.6
breed1 = np.where(mixed, 6, np.where(typ == 1, rng.choice([1, 2, 3], n), rng.choice([4, 5], n)))
breed2 = np.where(rng.random(n) < 0.2, rng.choice([1, 2, 3, 4, 5], n), 0)
gender = rng.choice([1, 2, 3], n, p=[0.37, 0.48, 0.15])
color1 = rng.choice(range(1, 8), n)
color2 = np.where(rng.random(n) < 0.6, rng.choice(range(1, 8), n), 0)
color3 = np.where((color2 > 0) & (rng.random(n) < 0.4), rng.choice(range(1, 8), n), 0)
size = rng.choice([1, 2, 3, 4], n, p=[0.23, 0.68, 0.085, 0.005])
fur = rng.choice([1, 2, 3], n, p=[0.59, 0.36, 0.05])
vacc = rng.choice([1, 2, 3], n, p=[0.39, 0.48, 0.13])
deworm = rng.choice([1, 2, 3], n, p=[0.56, 0.32, 0.12])
steril = rng.choice([1, 2, 3], n, p=[0.21, 0.67, 0.12])
health = rng.choice([1, 2, 3], n, p=[0.96, 0.035, 0.005])
quantity = np.where(gender == 3, rng.integers(2, 8, n), 1)
fee = np.where(rng.random(n) < 0.84, 0, rng.choice([20, 50, 100, 150, 300], n))
state = rng.choice(state_ids, n, p=np.array([5, 1, 1, 26, 0.2, 1, 2, 1, 3, 0.2, 6, 0.3, 0.3, 52, 1]) / 100.0)
video = (rng.random(n) < 0.04).astype(int)
photo = np.clip(rng.poisson(3.6, n), 0, 30)
words = np.clip(rng.gamma(1.4, 45, n).round(), 0, 900).astype(int)
vocab = ("friendly playful healthy rescued looking for home loving kitten puppy "
         "please call adopt vaccinated calm shy sweet stray found near active").split()
desc = [" ".join(rng.choice(vocab, w)) if w else np.nan for w in words]
name = np.where(rng.random(n) < 0.1, None,
                rng.choice(["Momo", "Lucky", "Baby", "Brownie", "Coco", "No Name", "Mimi"], n))

# A made-up outcome rule, only so the smoke test has signal to find.
score = (0.035 * np.minimum(age, 60) - 0.09 * np.minimum(photo, 8)
         + 0.35 * (typ == 1) + 0.25 * (steril == 1) + 0.4 * (health > 1)
         - 0.002 * np.minimum(words, 200) + 0.3 * (quantity > 1)
         + rng.normal(0, 1.0, n))
cuts = np.quantile(score, [0.03, 0.24, 0.51, 0.73])
speed = np.digitize(score, cuts)

df = pd.DataFrame({
    "Type": typ, "Name": name, "Age": age, "Breed1": breed1, "Breed2": breed2,
    "Gender": gender, "Color1": color1, "Color2": color2, "Color3": color3,
    "MaturitySize": size, "FurLength": fur, "Vaccinated": vacc,
    "Dewormed": deworm, "Sterilized": steril, "Health": health,
    "Quantity": quantity, "Fee": fee, "State": state, "RescuerID": rescuer,
    "VideoAmt": video, "Description": desc,
    "PetID": [f"synth-{i:06d}" for i in range(n)], "PhotoAmt": photo.astype(float),
    "AdoptionSpeed": speed,
})
df.to_csv(os.path.join(out, "train", "train.csv"), index=False)
with open(os.path.join(out, "SYNTHETIC.txt"), "w") as fh:
    fh.write("Synthetic stand-in data made by tools/make_synthetic.py. Not real PetFinder.my data.\n")
print(f"wrote {n} synthetic rows to {out}")
