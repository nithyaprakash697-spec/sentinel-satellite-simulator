#!/usr/bin/env python
"""Train SENTINEL's synthetic-telemetry Random Forest classifiers and export compact JSON.

Usage:
    python tools/train_random_forest.py [dataset_dir] [output_dir]

Reads <dataset_dir>/<missionId>-dataset.json produced by tools/generate_dataset.mjs.
Writes public/ml/fault-random-forest.json with both mission models, honest
held-out metrics, and a synthetic-data caveat. Run this whenever features or
the simulator change so the exported model stays aligned with runtime inputs.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score
from sklearn.model_selection import train_test_split

HERE = Path(__file__).resolve().parent
WEBSITE = HERE.parent
DATASET_DIR = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / ".generated"
OUTPUT_DIR = Path(sys.argv[2]) if len(sys.argv) > 2 else WEBSITE / "public" / "ml"

MISSION_IDS = ["earth-orbit", "deep-space"]
N_ESTIMATORS = 90
MAX_DEPTH = 14
MIN_SAMPLES_LEAF = 2
RANDOM_STATE = 42

CLASS_LABELS = {
    "nominal": "Nominal operations",
    "power_loss": "Power loss / generation or storage degradation",
    "actuator_stuck": "Actuator or mechanism stuck",
    "sensor_drift": "Sensor drift / bias",
    "computer_fault": "Computer / avionics fault",
    "comm_degradation": "Communications degradation",
    "bus_fault": "Power bus fault",
    "overheat": "Thermal overload / overheating",
    "payload_fault": "Science payload fault",
    "structural_fault": "Structural fault / vibration",
    "mechanism_jam": "Mechanism jam",
    "thruster_stuck": "Thruster stuck on",
    "propellant_leak": "Propellant leak",
}


def export_tree(tree, n_classes: int):
    """Compact node encoding shared with src/ai/randomForest.js.

    Split: [featureIndex, threshold, left, right]
    Leaf:  [argmaxClass, prob0, prob1, ... probN]  (nClasses + 1 entries)
    """
    children_left = tree.children_left
    children_right = tree.children_right
    feature = tree.feature
    threshold = tree.threshold
    value = tree.value

    def build(index: int):
        left = int(children_left[index])
        right = int(children_right[index])
        if left == -1 and right == -1:
            probs = np.asarray(value[index][0], dtype=float)
            total = probs.sum()
            if total <= 0:
                probs = np.full(n_classes, 1.0 / n_classes)
            else:
                probs = probs / total
            leaf = [int(np.argmax(probs))]
            leaf.extend(float(f"{p:.4f}") for p in probs)
            return leaf
        return [
            int(feature[index]),
            float(f"{threshold[index]:.6g}"),
            build(left),
            build(right),
        ]

    return build(0)


def train_mission(mission_id: str):
    data_path = DATASET_DIR / f"{mission_id}-dataset.json"
    if not data_path.exists():
        raise FileNotFoundError(f"Missing dataset {data_path}. Run npm run generate:dataset first.")
    with data_path.open("r", encoding="utf-8") as fh:
        dataset = json.load(fh)

    X = np.asarray(dataset["X"], dtype=np.float64)
    y = np.asarray(dataset["y"])
    feature_names = dataset["featureNames"]
    # Keep scikit-learn's sorted class order so tree leaf indices line up directly.
    classes = sorted(set(y.tolist()))
    n_classes = len(classes)

    stratify = y if min(np.unique(y, return_counts=True)[1]) >= 2 else None
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.25, random_state=RANDOM_STATE, stratify=stratify
    )

    clf = RandomForestClassifier(
        n_estimators=N_ESTIMATORS,
        max_depth=MAX_DEPTH,
        min_samples_leaf=MIN_SAMPLES_LEAF,
        random_state=RANDOM_STATE,
        n_jobs=-1,
    )
    t0 = time.time()
    clf.fit(X_train, y_train)
    fit_seconds = time.time() - t0
    assert list(clf.classes_) == classes, (clf.classes_, classes)

    pred = clf.predict(X_test)
    proba = clf.predict_proba(X_test)
    accuracy = float(accuracy_score(y_test, pred))
    macro_f1 = float(f1_score(y_test, pred, average="macro", zero_division=0))
    report = classification_report(y_test, pred, output_dict=True, zero_division=0)
    labels_present = [c for c in classes if c in set(y_test.tolist()) or True]
    cm = confusion_matrix(y_test, pred, labels=classes)

    # Export trees with a defensive mapping in case classes order ever changes.
    exported_trees = [export_tree(est.tree_, len(clf.classes_)) for est in clf.estimators_]
    importances = clf.feature_importances_
    top_idx = np.argsort(importances)[::-1][:24]
    top_features = [
        {
            "featureIndex": int(i),
            "name": feature_names[int(i)],
            "importance": round(float(importances[i]), 5),
        }
        for i in top_idx
    ]

    # Self-check rows let JS tests verify that exported rounding preserves predictions.
    rng = np.random.RandomState(RANDOM_STATE)
    check_count = min(24, len(X_test))
    check_idx = rng.choice(len(X_test), size=check_count, replace=False)
    self_check = []
    for i in check_idx:
        expected_probs = proba[i]
        winner = int(np.argmax(expected_probs))
        self_check.append(
            {
                "vector": [float(f"{v:.8g}") for v in X_test[i]],
                "expectedClass": str(classes[winner]),
                "expectedConfidence": round(float(expected_probs[winner]), 4),
                "expectedProbabilities": {
                    str(classes[j]): round(float(expected_probs[j]), 4) for j in range(len(classes))
                },
            }
        )

    model = {
        "schema": "sentinel.random-forest.v1",
        "modelType": "RandomForestClassifier",
        "missionId": mission_id,
        "syntheticTrainingData": True,
        "trainedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "training": {
            "library": "scikit-learn",
            "nEstimators": N_ESTIMATORS,
            "maxDepth": MAX_DEPTH,
            "minSamplesLeaf": MIN_SAMPLES_LEAF,
            "randomState": RANDOM_STATE,
            "windowSize": dataset["windowSize"],
            "statNames": dataset["statNames"],
            "totalRows": int(len(y)),
            "trainRows": int(len(y_train)),
            "testRows": int(len(y_test)),
            "featureCount": int(X.shape[1]),
            "scenarioCount": dataset.get("scenarioCount"),
            "generatedAt": dataset.get("generatedAt"),
            "fitSeconds": round(fit_seconds, 2),
            "classCountsAllRows": dataset["classCounts"],
        },
        "evaluation": {
            "splitMethod": "stratified 75/25 train/test hold-out on synthetic rows",
            "accuracy": round(accuracy, 5),
            "macroF1": round(macro_f1, 5),
            "perClass": {
                cls: {
                    "precision": round(float(report[cls]["precision"]), 4) if cls in report else 0,
                    "recall": round(float(report[cls]["recall"]), 4) if cls in report else 0,
                    "f1": round(float(report[cls]["f1-score"]), 4) if cls in report else 0,
                    "support": int(report[cls]["support"]) if cls in report else 0,
                }
                for cls in classes
            },
            "confusionMatrix": {
                "labels": classes,
                "matrix": cm.astype(int).tolist(),
            },
            "caveat": (
                "Metrics are measured on a held-out split of rows generated by SENTINEL's "
                "own simplified simulator. This is synthetic demonstration data, not real "
                "Hubble or Voyager telemetry; accuracy is NOT evidence of flight performance."
            ),
        },
        "nFeatures": int(X.shape[1]),
        "classes": classes,
        "classLabels": {c: CLASS_LABELS.get(c, c) for c in classes},
        "topFeatureImportance": top_features,
        "selfCheck": self_check,
        "trees": exported_trees,
    }
    return model


def main():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    models = {}
    combined_trees = []
    for mission_id in MISSION_IDS:
        model = train_mission(mission_id)
        # Strip self-check vectors from embedded models: tests use the separate export below.
        models[mission_id] = {k: v for k, v in model.items() if k != "selfCheck"}
        combined_trees.append(model)
        ev = model["evaluation"]
        print(
            f"[train] {mission_id}: accuracy={ev['accuracy']:.4f} macroF1={ev['macroF1']:.4f} "
            f"rows={model['training']['totalRows']} features={model['nFeatures']} "
            f"trees={len(model['trees'])}"
        )
        worst = sorted(ev["perClass"].items(), key=lambda kv: kv[1]["recall"])[:3]
        print("        lowest recall:", ", ".join(f"{k}={v['recall']:.3f}" for k, v in worst))

    bundle = {
        "schema": "sentinel.random-forest-bundle.v1",
        "syntheticTrainingData": True,
        "disclaimer": (
            "Both forests were trained offline with scikit-learn on synthetic telemetry rows "
            "generated from SENTINEL's simplified simulator, then exported to JSON and evaluated "
            "in the browser with a small JavaScript tree-walker. No real flight data, no flight "
            "heritage, and no claim of real-world diagnostic accuracy are made."
        ),
        "models": models,
    }
    out_path = OUTPUT_DIR / "fault-random-forest.json"
    with out_path.open("w", encoding="utf-8") as fh:
        json.dump(bundle, fh, separators=(",", ":"))
    size_kb = out_path.stat().st_size / 1024
    print(f"[train] wrote {out_path} ({size_kb:.1f} KB)")

    # Tests compare JS inference with exported scikit-learn self-check rows.
    test_fixture = {
        "schema": "sentinel.random-forest-selfcheck.v1",
        "note": "Held-out synthetic vectors with scikit-learn probabilities for JS parity tests.",
        "missions": {
            m["missionId"]: {
                "classes": m["classes"],
                "checks": m["selfCheck"],
            }
            for m in combined_trees
        },
    }
    fixture_path = HERE / ".generated" / "random-forest-selfcheck.json"
    with fixture_path.open("w", encoding="utf-8") as fh:
        json.dump(test_fixture, fh, separators=(",", ":"))
    print(f"[train] wrote parity fixture {fixture_path}")


if __name__ == "__main__":
    main()
