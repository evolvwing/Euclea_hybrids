"""Build cropped adult wing galleries from the source crop manifest and JPEGs."""

import argparse
import csv
import json
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from statistics import mean

import numpy as np
from PIL import Image

DOCS = Path(__file__).resolve().parents[1] / "docs"
TRAITS = {"FW": "forewing", "HW": "hindwing"}
FOREWING_STATES = {"Inc-like", "Palmate", "Del-like", "Ambiguous"}
COLS, ROWS = 5, 6
WIDTH, HEIGHT = 512, 496


def read_csv(path):
    with path.open(newline="", encoding="utf-8-sig") as stream:
        return list(csv.DictReader(stream))


def wing_brightness(image):
    """Return median luminance for warm wing pixels, omitting the gray substrate."""
    red, green, blue = np.asarray(image, dtype=np.int16).transpose(2, 0, 1)
    wing = (red >= green + 3) & (green >= blue + 1) & (red >= blue + 8)
    if np.count_nonzero(wing) < 512:
        return None
    luminance = 0.2126 * red[wing] + 0.7152 * green[wing] + 0.0722 * blue[wing]
    return float(np.median(luminance))


def build_sheet(trait, number, crops, source_dir):
    asset = Path("wing-crops") / f"{trait.lower()}-{number:02}.webp"
    sheet = Image.new("RGB", (COLS * WIDTH, ROWS * HEIGHT), "#e6e6e6")
    images = {}
    for index, row in enumerate(crops):
        crop_path = Path(row["crop_file"])
        with Image.open(source_dir / crop_path) as source:
            image = source.convert("RGB")
        dimensions = (int(row["canvas_width_px"]), int(row["canvas_height_px"]))
        if image.size != dimensions or dimensions != (WIDTH, HEIGHT):
            raise ValueError(f"Unexpected crop dimensions: {crop_path}")
        y, x = divmod(index, COLS)
        sheet.paste(image, (x * WIDTH, y * HEIGHT))
        brightness = wing_brightness(image) if trait == "HW" else None
        images[row["crop_file"]] = ({
            "filename": crop_path.name,
            "sheet": asset.as_posix(),
            "x": x,
            "y": y,
            "cols": COLS,
            "rows": ROWS,
            "w": WIDTH,
            "h": HEIGHT,
        }, brightness)
    sheet.save(DOCS / asset, format="WEBP", quality=92, method=4)
    return images


def scores_by_specimen(paths, specimens):
    scores = {}
    for path in paths:
        for row in read_csv(path):
            specimen = row["image_id"]
            pattern = row["forewing_pattern"]
            if specimen not in specimens or specimen in scores or pattern not in FOREWING_STATES:
                raise ValueError(f"Unknown specimen, duplicate score, or invalid pattern: {row!r}")
            scores[specimen] = pattern
    return scores


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("source_dir", type=Path)
    parser.add_argument(
        "--forewing-scores", type=Path, nargs="+", default=[],
        help="One or more CSVs of provisional per-specimen forewing calls.",
    )
    args = parser.parse_args()

    source_rows = read_csv(args.manifest)
    groups = defaultdict(dict)
    for row in source_rows:
        trait = row["wing_type"]
        specimen = row["specimen_id"]
        filename = Path(row["crop_file"]).stem
        primary = f"{specimen}_{trait}"
        if trait not in TRAITS or filename not in (primary, f"{primary}_left"):
            raise ValueError(f"Unexpected wing crop: {filename}")
        side = "left" if filename.endswith("_left") else "primary"
        group = groups[trait, specimen]
        if side in group:
            raise ValueError(f"Duplicate wing crop: {filename}")
        group[side] = row
    specimen_scores = scores_by_specimen(
        args.forewing_scores,
        {specimen for trait, specimen in groups if trait == "FW"},
    )

    crops_by_trait = defaultdict(list)
    display_groups = {}
    for key, sides in groups.items():
        trait, specimen = key
        primary = sides.get("primary")
        if primary is None:
            raise ValueError(f"Missing primary {trait} crop for {specimen}")
        left = sides.get("left")
        if left and (args.source_dir / left["crop_file"]).read_bytes() == (
            args.source_dir / primary["crop_file"]
        ).read_bytes():
            sides = {"left": left}
        display_groups[key] = sides
        crops_by_trait[trait].extend(sides.values())

    (DOCS / "wing-crops").mkdir(parents=True, exist_ok=True)
    batch_size = COLS * ROWS
    batches = [
        (trait, offset // batch_size + 1, crops[offset:offset + batch_size], args.source_dir)
        for trait, crops in crops_by_trait.items()
        for offset in range(0, len(crops), batch_size)
    ]
    images = {}
    with ThreadPoolExecutor(max_workers=8) as pool:
        for batch in pool.map(lambda batch: build_sheet(*batch), batches):
            images.update(batch)
    galleries = {trait: [] for trait in TRAITS.values()}
    hindwing_broods = defaultdict(list)
    for (trait, specimen), sides in groups.items():
        primary = sides["primary"]
        cross = primary["group"]
        brood = primary["brood"].replace("_", "-" if cross == "F2" else "")
        row = {
            "image_id": specimen,
            "filename": Path(primary["crop_file"]).name,
            "cross": cross,
            "brood": brood,
            "wings": [],
        }
        display_sides = display_groups[trait, specimen]
        if len(display_sides) != len(sides):
            row["crop_filenames"] = [Path(source["crop_file"]).name for source in sides.values()]
        brightnesses = []
        for side, source in sorted(display_sides.items()):
            if source["group"] != cross or source["brood"] != primary["brood"]:
                raise ValueError(f"Wing metadata disagree for {specimen}")
            wing, brightness = images[source["crop_file"]]
            if side == "primary" and "left" in sides:
                side = "right"
            row["wings"].append({"side": side, **wing})
            if brightness is not None:
                brightnesses.append(brightness)
        if trait == "HW":
            if brightnesses:
                row["hindwing_brightness"] = round(mean(brightnesses), 2)
                hindwing_broods[brood].append(row)
        elif specimen in specimen_scores:
            row["forewing_pattern"] = specimen_scores[specimen]
            row["forewing_provisional"] = True
        galleries[TRAITS[trait]].append(row)

    for rows in hindwing_broods.values():
        rows.sort(key=lambda row: (row["hindwing_brightness"], row["image_id"]))
        for order, row in enumerate(rows, start=1):
            row["hindwing_order"] = order
    for rows in galleries.values():
        rows.sort(key=lambda row: tuple(
            int(part) if part.isdecimal() else part for part in row["image_id"].split("_")
        ))
    (DOCS / "wing-crops.json").write_text(
        json.dumps(galleries, separators=(",", ":")) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
