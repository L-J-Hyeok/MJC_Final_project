'use strict';

// 추천·업그레이드·PC-FIT 엔진 공용 순수 수치·객체·가중치 정규화 유틸리티

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeWeights(weights) {
  let sum = 0;
  for (const key of Object.keys(weights)) {
    weights[key] = Math.max(0, weights[key]);
    sum += weights[key];
  }
  if (sum > 0) {
    for (const key of Object.keys(weights)) {
      weights[key] = Number((weights[key] / sum).toFixed(6));
    }
  }
  return weights;
}

function computeWeightedScore(metricScores, weights, { coverageFloor = 0.75 } = {}) {
  let weightedSum = 0;
  let availableWeightSum = 0;
  let objectiveWeightSum = 0;

  for (const [metric, weight] of Object.entries(weights)) {
    if (!weight || weight <= 0) continue;
    const val = metricScores[metric];
    if (metric !== 'feature_preference') objectiveWeightSum += weight;
    if (val === null || val === undefined || !Number.isFinite(val)) continue;
    if (metric === 'feature_preference') objectiveWeightSum += weight;
    availableWeightSum += weight;
    weightedSum += weight * val;
  }

  if (availableWeightSum <= 0) return 0;
  const rawAvg = weightedSum / availableWeightSum;
  const coverageRatio = objectiveWeightSum > 0 ? Math.min(1, availableWeightSum / objectiveWeightSum) : 1;
  return Number((rawAvg * (coverageFloor + (1 - coverageFloor) * coverageRatio)).toFixed(6));
}

module.exports = {
  isPlainObject,
  clamp01,
  toFiniteNumber,
  normalizeWeights,
  computeWeightedScore
};
