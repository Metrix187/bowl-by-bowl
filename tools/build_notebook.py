"""Turn notebook/bowl_by_bowl.py (cells marked with '# %%') into notebook/bowl_by_bowl.ipynb."""
import sys

import nbformat

src, dst = sys.argv[1], sys.argv[2]
cells, kind, buf = [], None, []


def flush():
    if kind is None:
        return
    text = "\n".join(buf).strip("\n")
    if not text:
        return
    if kind == "markdown":
        lines = [ln[2:] if ln.startswith("# ") else ln.lstrip("#") for ln in text.split("\n")]
        cells.append(nbformat.v4.new_markdown_cell("\n".join(lines)))
    else:
        cells.append(nbformat.v4.new_code_cell(text))


for line in open(src, encoding="utf-8").read().split("\n"):
    if line.startswith("# %%"):
        flush()
        kind = "markdown" if "[markdown]" in line else "code"
        buf = []
    else:
        buf.append(line)
flush()
nb = nbformat.v4.new_notebook(cells=cells, metadata={
    "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
    "language_info": {"name": "python"},
})
for i, c in enumerate(nb.cells):
    c["id"] = f"cell-{i:02d}"
nbformat.write(nb, dst)
print(f"{len(cells)} cells -> {dst}")
