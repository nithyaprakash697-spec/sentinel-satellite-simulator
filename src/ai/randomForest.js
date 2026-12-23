/**
 * Random Forest inference over the exported scikit-learn model JSON.
 *
 * Tree encoding (compact JSON):
 *   split node: [featureIndex, threshold, leftChild, rightChild]
 *   leaf node:  [classIndex, p0, p1, ... pN]   // averaged leaf class probabilities
 * A leaf array has (nClasses + 1) entries; a split always has 4 entries.
 * Classes are never encoded by length alone: the decoder checks `length === 4`.
 */

function isLeaf(node) {
  return !(node.length === 4 && Array.isArray(node[2]) && Array.isArray(node[3]));
}

export function predictTree(tree, vector) {
  let node = tree;
  let depth = 0;
  const path = [];
  while (!isLeaf(node)) {
    const feature = node[0];
    path.push(feature);
    node = vector[feature] <= node[1] ? node[2] : node[3];
    depth += 1;
    if (depth > 128) throw new Error('Random Forest tree depth exceeded; model may be corrupt.');
  }
  return { leaf: node, path };
}

/**
 * Runs every tree in the exported ensemble. Returns averaged class
 * probabilities, per-class tree votes, confidence and the path features used.
 */
export function predictForest(model, vector) {
  if (!model || !Array.isArray(model.trees)) {
    throw new Error('Random Forest model JSON is missing or invalid.');
  }
  const nFeatures = model.nFeatures;
  if (!vector || vector.length !== nFeatures) {
    throw new Error(`Feature vector length ${vector?.length} does not match model nFeatures ${nFeatures}.`);
  }
  const classes = model.classes;
  const nClasses = classes.length;
  const sums = new Float64Array(nClasses);
  const votes = new Array(nClasses).fill(0);
  const pathUsage = new Map();
  const trees = model.trees;

  for (let t = 0; t < trees.length; t += 1) {
    const { leaf, path } = predictTree(trees[t], vector, nClasses);
    let best = 0;
    let bestP = -1;
    for (let c = 0; c < nClasses; c += 1) {
      const p = leaf[c + 1] || 0;
      sums[c] += p;
      if (p > bestP) {
        bestP = p;
        best = c;
      }
    }
    votes[best] += 1;
    for (const f of path) pathUsage.set(f, (pathUsage.get(f) || 0) + 1);
  }

  let winner = 0;
  let winnerSum = -1;
  const probabilities = classes.map((cls, idx) => {
    const p = sums[idx] / trees.length;
    if (p > winnerSum) {
      winnerSum = p;
      winner = idx;
    }
    return { class: cls, label: model.classLabels?.[cls] || cls, probability: p, votes: votes[idx] };
  });
  probabilities.sort((a, b) => b.probability - a.probability);
  const sortedVotes = classes
    .map((cls, idx) => ({ class: cls, label: model.classLabels?.[cls] || cls, votes: votes[idx] }))
    .sort((a, b) => b.votes - a.votes);
  const predictedClass = classes[winner];
  const confidence = winnerSum;
  const voteShare = votes[winner] / trees.length;

  return {
    predictedClass,
    predictedLabel: model.classLabels?.[predictedClass] || predictedClass,
    confidence,
    voteShare,
    winnerIndex: winner,
    votes: Object.fromEntries(sortedVotes.map((v) => [v.class, v.votes])),
    voteRanking: sortedVotes,
    probabilities,
    anomalyProbability: 1 - (probabilities.find((p) => p.class === 'nominal')?.probability ?? 0),
    pathFeatures: [...pathUsage.entries()]
      .map(([index, treesUsed]) => ({ index, treesUsed }))
      .sort((a, b) => b.treesUsed - a.treesUsed || a.index - b.index),
    nTrees: trees.length,
    nFeatures,
  };
}

/** Confidence margin between the winning class and runner-up. */
export function confidenceMargin(result) {
  if (!result?.probabilities || result.probabilities.length < 2) return 1;
  return result.probabilities[0].probability - result.probabilities[1].probability;
}

/** Softmax-free entropy of the averaged forest distribution (0 = certain). */
export function predictionEntropy(result) {
  let h = 0;
  for (const p of result.probabilities) {
    if (p.probability > 1e-12) h -= p.probability * Math.log(p.probability);
  }
  return h;
}
