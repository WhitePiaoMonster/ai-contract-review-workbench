/**
 * 合同审查评测指标（纯函数，无网络、无文件 IO）。
 *
 * 匹配规则：
 * - 以“原文引用”为主要依据，不要求模型标题措辞一致；
 * - 类别一致时相似度阈值 0.55，类别不一致时阈值 0.75；
 * - 相似度 = 归一化后字符二元组 Dice 系数与最长公共子串比例的较大值；
 * - 引用包含关系（短引用不少于 6 个归一化字符）直接视为相似度 1。
 */

const MIN_CONTAINMENT_LENGTH = 6;

export function normalizeForMatch(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[\s　]+/g, "")
    .replace(/[，。；：、！？,.!?;:'"“”‘’（）()《》【】\[\]—\-_/\\]/g, "");
}

function bigramSet(text) {
  const set = new Set();
  for (let i = 0; i < text.length - 1; i += 1) {
    set.add(text.slice(i, i + 2));
  }
  return set;
}

function diceCoefficient(a, b) {
  if (!a || !b) return 0;
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const left = bigramSet(a);
  const right = bigramSet(b);
  let overlap = 0;
  for (const gram of left) {
    if (right.has(gram)) overlap += 1;
  }
  return (2 * overlap) / (left.size + right.size);
}

function longestCommonSubstringLength(a, b) {
  if (!a || !b) return 0;
  let previous = new Array(b.length + 1).fill(0);
  let best = 0;
  for (let i = 1; i <= a.length; i += 1) {
    const current = new Array(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j += 1) {
      if (a[i - 1] === b[j - 1]) {
        current[j] = previous[j - 1] + 1;
        if (current[j] > best) best = current[j];
      }
    }
    previous = current;
  }
  return best;
}

export function quoteSimilarity(goldQuote, predictedQuote) {
  const a = normalizeForMatch(goldQuote);
  const b = normalizeForMatch(predictedQuote);
  if (!a || !b) return 0;
  if (
    b.length >= MIN_CONTAINMENT_LENGTH &&
    a.includes(b)
  ) {
    return 1;
  }
  if (
    a.length >= MIN_CONTAINMENT_LENGTH &&
    b.includes(a)
  ) {
    return 1;
  }
  const lcsRatio = longestCommonSubstringLength(a, b) / Math.min(a.length, b.length);
  return Math.max(diceCoefficient(a, b), lcsRatio);
}

/**
 * 贪心一对一匹配：先按相似度、再按类别是否一致排序。
 * 返回 matchedPairs、未命中的黄金问题下标、未匹配的预测问题下标。
 */
export function matchIssues(goldIssues, predictedIssues) {
  const gold = Array.isArray(goldIssues) ? goldIssues : [];
  const predicted = Array.isArray(predictedIssues) ? predictedIssues : [];
  const candidates = [];
  gold.forEach((goldIssue, goldIndex) => {
    predicted.forEach((predictedIssue, predictedIndex) => {
      const similarity = quoteSimilarity(goldIssue?.quote, predictedIssue?.quote);
      const categoryMatch = goldIssue?.category === predictedIssue?.category;
      const threshold = categoryMatch ? 0.55 : 0.75;
      if (similarity >= threshold) {
        candidates.push({ goldIndex, predictedIndex, similarity, categoryMatch });
      }
    });
  });
  candidates.sort(
    (left, right) =>
      right.similarity - left.similarity ||
      Number(right.categoryMatch) - Number(left.categoryMatch) ||
      left.goldIndex - right.goldIndex ||
      left.predictedIndex - right.predictedIndex,
  );
  const usedGold = new Set();
  const usedPredicted = new Set();
  const matchedPairs = [];
  for (const candidate of candidates) {
    if (usedGold.has(candidate.goldIndex) || usedPredicted.has(candidate.predictedIndex)) {
      continue;
    }
    usedGold.add(candidate.goldIndex);
    usedPredicted.add(candidate.predictedIndex);
    matchedPairs.push(candidate);
  }
  return {
    matchedPairs,
    unmatchedGoldIndexes: gold.map((_, index) => index).filter((index) => !usedGold.has(index)),
    unmatchedPredictedIndexes: predicted
      .map((_, index) => index)
      .filter((index) => !usedPredicted.has(index)),
  };
}

function safeRatio(numerator, denominator, emptyValue) {
  if (!denominator) return emptyValue;
  return numerator / denominator;
}

/**
 * 单份合同评测。contractText 用于独立重算引用是否逐字出现。
 */
export function evaluateContract({
  contractId = "",
  name = "",
  goldIssues = [],
  predictedIssues = [],
  contractText = "",
}) {
  const gold = Array.isArray(goldIssues) ? goldIssues : [];
  const predicted = Array.isArray(predictedIssues) ? predictedIssues : [];
  const { matchedPairs, unmatchedGoldIndexes, unmatchedPredictedIndexes } =
    matchIssues(gold, predicted);

  let citedCount = 0;
  for (const item of predicted) {
    const quote = typeof item?.quote === "string" ? item.quote : "";
    if (quote && contractText.includes(quote)) citedCount += 1;
  }

  const highGold = gold.filter((item) => item?.severity === "high");
  const highMatchedCount = matchedPairs.filter(
    (pair) => gold[pair.goldIndex]?.severity === "high",
  ).length;

  const severityAgreement = matchedPairs.filter(
    (pair) =>
      gold[pair.goldIndex]?.severity === predicted[pair.predictedIndex]?.severity,
  ).length;
  const categoryAgreement = matchedPairs.filter(
    (pair) =>
      gold[pair.goldIndex]?.category === predicted[pair.predictedIndex]?.category,
  ).length;

  const matched = matchedPairs.length;
  const goldTotal = gold.length;
  const predictedTotal = predicted.length;

  return {
    contractId,
    name,
    goldTotal,
    predictedTotal,
    matched,
    missed: goldTotal - matched,
    falsePositives: predictedTotal - matched,
    recall: safeRatio(matched, goldTotal, 1),
    precision: safeRatio(matched, predictedTotal, goldTotal ? 0 : 1),
    f1:
      matched === 0
        ? 0
        : (2 * matched) / (goldTotal + predictedTotal),
    highGold: highGold.length,
    highMatched: highMatchedCount,
    highRecall: safeRatio(highMatchedCount, highGold.length, 1),
    citedCount,
    citationAccuracy: safeRatio(citedCount, predictedTotal, 1),
    severityAgreement: safeRatio(severityAgreement, matched, 1),
    categoryAgreement: safeRatio(categoryAgreement, matched, 1),
    missedIssues: unmatchedGoldIndexes.map((index) => gold[index]),
    falsePositiveIssues: unmatchedPredictedIndexes.map((index) => predicted[index]),
  };
}

export function aggregateMetrics(results) {
  const list = Array.isArray(results) ? results : [];
  const sum = (key) => list.reduce((total, item) => total + (item?.[key] || 0), 0);
  const goldTotal = sum("goldTotal");
  const predictedTotal = sum("predictedTotal");
  const matched = sum("matched");
  const highGold = sum("highGold");
  const highMatched = sum("highMatched");
  const citedCount = sum("citedCount");
  const severityAgreed = list.reduce(
    (total, item) => total + (item?.severityAgreement || 0) * (item?.matched || 0),
    0,
  );
  const categoryAgreed = list.reduce(
    (total, item) => total + (item?.categoryAgreement || 0) * (item?.matched || 0),
    0,
  );
  const recall = safeRatio(matched, goldTotal, 1);
  const precision = safeRatio(matched, predictedTotal, goldTotal ? 0 : 1);
  return {
    contractCount: list.length,
    goldTotal,
    predictedTotal,
    matched,
    missed: goldTotal - matched,
    falsePositives: predictedTotal - matched,
    recall,
    precision,
    f1: matched === 0 ? 0 : (2 * matched) / (goldTotal + predictedTotal),
    highGold,
    highMatched,
    highRecall: safeRatio(highMatched, highGold, 1),
    citedCount,
    citationAccuracy: safeRatio(citedCount, predictedTotal, 1),
    severityAgreement: safeRatio(severityAgreed, matched, 1),
    categoryAgreement: safeRatio(categoryAgreed, matched, 1),
  };
}
