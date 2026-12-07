# Image quality evaluation workflow (T19)

The quality evaluator is intentionally separate from the Copilot intent accuracy evaluation and from provider runtime smoke tests. It reports one result per `task + provider + model`; passing one group cannot hide a failing group.

## Manifest contract

`node scripts/quality-eval.cjs <manifest.json> [report.json]` validates a JSON manifest with:

- `schemaVersion: 1` and a dataset ID/revision.
- `dataset.rightsConfirmed: true` plus a recorded `rightsSource` before any image enters the set.
- Exactly 40 `development` and 20 `holdout` items by default. Each has a unique ID, relative source path, SHA-256, and content group. Repeated image hashes and cross-split leakage fail validation.
- A versioned rubric with criteria labels and `criteriaByTask`. Only applicable criteria are scored for each task.
- Each holdout run binds the item, task, provider, model, configuration SHA-256, output path/hash, and two distinct rater IDs. Scores are integers 1–5 and severe failures are recorded explicitly.
- `requiredGroups` lists every `task + provider + model` combination chosen for release acceptance. A missing group makes the report invalid, even if another group passes.
- Rater outcome disagreement requires an adjudication decision and rationale.

The default release threshold is 20 scored holdout pairs and at least 17 passing pairs for every task/provider/model group. A case passes only when both raters score every applicable criterion at least 4/5 and record no severe failure, unless a documented adjudication resolves a disagreement. Changing a default threshold requires a non-empty `thresholdDecision` in the manifest.

The validator resolves source and output paths inside the manifest directory, verifies file hashes, rejects duplicate cases, and does not upload images or contact providers. `report.json` is created exclusively; choose a new output path for each run.

## Two-rater review sheets

Once the rights-cleared images and actual tool outputs are listed in an unscored manifest, create one blank sheet per independent reviewer:

```bash
node scripts/quality-review.cjs export path/to/manifest.json reviewer-a path/to/reviewer-a.json
node scripts/quality-review.cjs export path/to/manifest.json reviewer-b path/to/reviewer-b.json
```

Each sheet records the source/output paths, task-specific rubric, blank scores and blank `severeFailure`. Reviewers inspect the real image pairs and fill every applicable score from 1 to 5 plus `severeFailure: true` or `false`. Keep sheets separate until both are finished. The run key binds each rating to the dataset revision, source hash, rubric version and criterion text, task, provider, model, configuration hash and output hash. Changing any of these invalidates stale ratings.

Merge the two sheets, then evaluate the resulting manifest:

```bash
node scripts/quality-review.cjs merge path/to/manifest.json path/to/reviewer-a.json path/to/reviewer-b.json path/to/scored-manifest.json
node scripts/quality-eval.cjs path/to/scored-manifest.json path/to/report.json
```

The merge rejects incomplete ratings, duplicate or stale run keys, repeated reviewer IDs, invalid source/output hashes, and unrecorded disagreements. For a disagreement, add `adjudication: { "decision": "pass" | "fail", "rationale": "..." }` to that run in the unscored manifest after human review, then merge again. The CLI creates new files only and never supplies scores on a reviewer's behalf.

## Current evidence and outstanding inputs

The checked-in `TC1_recolor_clothes_blue.png` and local-provider JSON files are runtime fixtures/smokes, not the 60-image licensed dataset and not a visual holdout. No human ratings or product-approved task rubric are checked in. Therefore T19 is **not accepted** until the team supplies rights-confirmed source images, task/provider/model outputs, the final rubric/threshold decision, and two independent raters. Synthetic evaluator fixtures under `test/` only verify the validator; they are not quality evidence.
