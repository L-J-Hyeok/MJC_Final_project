'use strict';

// Persist the original usage keys; new purposes are additive for saved profiles.
const USAGE_LABELS = Object.freeze({
  communication: '연락·소통', video: '영상 시청', coding: '코딩',
  gaming: '게임', camera: '사진·영상 촬영', work: '업무',
  music: '음악 감상', study: '학습·필기', fitness: '운동·건강 관리',
  creative: '디자인·콘텐츠 제작'
});
const USAGES = Object.freeze(Object.keys(USAGE_LABELS));
const ADDITIONAL_USAGE_PATTERNS = Object.freeze({
  music: '음악(?:\\s*감상)?|노래|오디오|청취',
  study: '학습|공부|강의|인강|필기|과제',
  fitness: '운동|건강(?:\\s*관리)?|러닝|헬스|달리기',
  creative: '디자인|콘텐츠\\s*제작|영상\\s*편집|드로잉|일러스트'
});

// Study and creation reuse existing productivity criteria. Keep persisted/request
// values unchanged and avoid counting the same work signal twice.
function rankingUsages(usages) {
  return [...new Set(usages.flatMap(usage =>
    usage === 'study' || usage === 'creative' ? [usage, 'work'] : [usage]
  ))];
}

module.exports = { USAGES, USAGE_LABELS, ADDITIONAL_USAGE_PATTERNS, rankingUsages };
