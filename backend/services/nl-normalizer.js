'use strict';

// 사용자 자연어(구어체·은어·강조 부사·동의어·오타 변형)를
// 추천/파싱 엔진이 일관되게 해석할 수 있는 표준 표현과 구조화 신호로 변환하는 조합형(Compositional) 정규화 계층

const EMPHASIS_ADVERB_RE = /(?:대박|존나|졸라|개(?=\s*(?:싸|싼|저렴|가볍|무겁|빠르|좋|쩔|오래|작|큰))|핵(?=\s*(?:싸|싼|가볍|좋|오래))|완전|진짜|정말|엄청|겁나|미친\s*듯이|무지|엄청나게|최고로|극강으로|압도적으로|어마무시하게|젤|제일|가장|무조건)/gi;

const SYNONYM_RULES = [
  // 1. 극단적 최저가 구어체 -> "가장 저렴한"
  {
    rx: /(?:대박|존나|졸라|완전|진짜|정말|엄청|겁나|미친\s*듯이|무지|최고로|극강으로|어마무시하게)\s*(?:싸|싼|저렴한|저렴)\s*(?:거|걸로|것|폰|모델|기기|노트북|태블릿|워치|이어폰|스피커)?/gi,
    replace: (m) => {
      const nounMatch = m.match(/(폰|모델|기기|노트북|태블릿|워치|이어폰|스피커|걸로|거|것)\s*$/);
      const tail = nounMatch ? ` ${nounMatch[1]}` : ' 거';
      return `가장 저렴한${tail}`;
    },
    signal: (s) => { s.priceIntentHint = 'budget_saver'; }
  },
  {
    rx: /(?:개|핵)\s*(?:싸|싼|저렴한|저렴)\s*(?:거|걸로|것|폰|모델|기기|노트북|태블릿|워치|이어폰|스피커)?/gi,
    replace: (m) => {
      const nounMatch = m.match(/(폰|모델|기기|노트북|태블릿|워치|이어폰|스피커|걸로|거|것)\s*$/);
      const tail = nounMatch ? ` ${nounMatch[1]}` : ' 거';
      return `가장 저렴한${tail}`;
    },
    signal: (s) => { s.priceIntentHint = 'budget_saver'; }
  },
  {
    rx: /(?:가격|돈)\s*(?:젤|제일|가장|최고로)\s*(?:싼|낮은|적게\s*드는|안\s*나가는|부담\s*없는)\s*(?:거|걸로|것|모델|기기)?/gi,
    replace: '가장 저렴한 거',
    signal: (s) => { s.priceIntentHint = 'budget_saver'; }
  },
  {
    rx: /(?:가성비|가격\s*대비)\s*(?:갑|지리|미친|쩌는|최고|대박|킹|레전드|원탑)|갓성비|혜자(?:스러운)?|돈값\s*하는/gi,
    replace: '가성비 좋은',
    signal: (s) => { s.valueHint = true; }
  },
  {
    rx: /(?:창렬|바가지|거품)(?:은|는|이|가)?\s*(?:말고|빼고|싫|제외|안)/gi,
    replace: '가성비 좋은',
    signal: (s) => { s.valueHint = true; }
  },

  // 2. 최고급 / 플래그십 지향 구어체 -> "최고급 프리미엄"
  {
    rx: /(?:돈|가격)\s*(?:상관\s*없이|관계\s*없이|안\s*따지고|아끼지\s*말고)\s*(?:제일|가장|젤|최고|좋은|쩌는|잘\s*나가는)/gi,
    replace: '최고급 프리미엄',
    signal: (s) => { s.priceIntentHint = 'premium'; }
  },
  {
    rx: /플래그십|최상위\s*라인업|스펙\s*(?:괴물|끝판왕|깡패|원탑)|타협\s*없는|풀스펙/gi,
    replace: '최고급 프리미엄',
    signal: (s) => { s.priceIntentHint = 'premium'; }
  },

  // 3. 배터리 구어체 -> "배터리 오래가는"
  {
    rx: /배터리\s*(?:괴물|깡패|짐승|미친|대박|킹|최강|끝판왕|원탑|오래\s*버티는|안\s*닳는|덜\s*닳는)|하루\s*종일\s*(?:쓰는|버티는|가는)|충전\s*(?:자주\s*안|걱정\s*없이|오래)/gi,
    replace: '배터리 오래가는',
    signal: (s) => { s.priorityHints.add('battery'); }
  },

  // 4. 휴대성 / 무게 구어체 -> "가벼운 휴대성" / "무거운 건 싫어"
  {
    rx: /깃털(?:처럼)?\s*(?:가벼운|가볍)|(?:초)?경량|한\s*손에\s*쏙|주머니에\s*쏙|가방에\s*쏙|들고\s*다니기\s*편한|휴대하기\s*편한/gi,
    replace: '가벼운 휴대성',
    signal: (s) => { s.priorityHints.add('portability'); }
  },
  {
    rx: /(?:벽돌|아령|돌덩이)\s*(?:처럼\s*무거운|같은\s*(?:거|건|것|폰|기기)?|은|는|이)?\s*(?:말고|싫|제외|빼고|안)/gi,
    replace: '무거운 건 싫어',
    signal: (s) => { s.antiHeavy = true; s.priorityHints.add('portability'); }
  },

  // 5. 성능 / 반응속도 구어체 -> "고성능 빠른 속도"
  {
    rx: /(?:버벅|버벅임|버벅거림|렉|끊김|딜레이|발열|쓰로틀링)(?:이|은|는)?\s*(?:없는|없이|안\s*생기는|안\s*걸리는|적은|싫)|빠릿빠릿한?|쾌적한?\s*(?:속도|성능)|날아다니는/gi,
    replace: '고성능 빠른 속도',
    signal: (s) => { s.antiLag = true; s.priorityHints.add('performance'); }
  },

  // 6. 디스플레이 / 화질 구어체 -> "화면 디스플레이 화질"
  {
    rx: /화면\s*(?:쨍한|선명한|좋은|부드러운|깨끗한)|눈\s*(?:안\s*아픈|편한)|화질\s*(?:좋은|깡패|끝판왕|원탑)/gi,
    replace: '화면 디스플레이 화질',
    signal: (s) => { s.priorityHints.add('display'); }
  },

  // 7. 카메라 구어체 -> "카메라 사진"
  {
    rx: /사진\s*(?:잘\s*나오는|예쁘게\s*나오는|쨍한|깡패|원탑)|카메라\s*(?:괴물|깡패|최고|끝판왕|원탑)/gi,
    replace: '카메라 사진',
    signal: (s) => { s.priorityHints.add('camera'); }
  },

  // 8. 예산 상한/무제한 구어체 및 오타 정규화
  {
    rx: /안짝(?:으로)?|안쪽(?:으로)?/gi,
    replace: '이하'
  },
  {
    rx: /비싸도\s*(?:됨|돼|괜찮|상관\s*없|무관)/gi,
    replace: '비싸도 상관없어',
    signal: (s) => { s.priceIntentHint = 'premium'; }
  }
];

function normalizeNaturalLanguage(text) {
  const raw = String(text || '');
  let normalized = raw.replace(/\s+/g, ' ').trim();
  const signals = {
    priceIntentHint: null,
    valueHint: false,
    antiHeavy: false,
    antiLag: false,
    hasEmphasisAdverb: EMPHASIS_ADVERB_RE.test(raw),
    priorityHints: new Set()
  };
  EMPHASIS_ADVERB_RE.lastIndex = 0;

  for (const rule of SYNONYM_RULES) {
    if (rule.rx.test(normalized)) {
      rule.rx.lastIndex = 0;
      normalized = normalized.replace(rule.rx, rule.replace);
      if (typeof rule.signal === 'function') rule.signal(signals);
    }
    rule.rx.lastIndex = 0;
  }

  return {
    raw,
    normalizedText: normalized.replace(/\s+/g, ' ').trim(),
    signals: {
      priceIntentHint: signals.priceIntentHint,
      valueHint: signals.valueHint,
      antiHeavy: signals.antiHeavy,
      antiLag: signals.antiLag,
      hasEmphasisAdverb: signals.hasEmphasisAdverb,
      priorityHints: [...signals.priorityHints]
    }
  };
}

module.exports = {
  normalizeNaturalLanguage,
  EMPHASIS_ADVERB_RE
};
