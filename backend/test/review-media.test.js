'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const rm = require('../services/review-media');

test('normalizePcPartToken strips distributor noise and keeps exact GPU/CPU tiers', () => {
  assert.equal(
    rm.normalizePcPartToken('갤럭시 GALAX 지포스 RTX 5060 Ti BLACK OC D7 16GB', 'gpu'),
    'RTX 5060 Ti 16GB'
  );
  assert.equal(
    rm.normalizePcPartToken('AMD Ryzen 7 9700X OEM/Tray', 'cpu'),
    'Ryzen 7 9700X'
  );
  assert.equal(
    rm.normalizePcPartToken('CPU 내장 그래픽 사용 (외장 GPU 제외)', 'gpu'),
    ''
  );
});

test('filterAndRankItems rejects spam/shorts and prevents RTX 5060 vs 5060 Ti mismatch', () => {
  const candidates = [
    { video_id: 'AAAAAAAAAAA', title: 'RTX 5060 Ti 16GB 실사용 리뷰 및 배그 QHD 프레임 테스트' },
    { video_id: 'BBBBBBBBBBB', title: 'RTX 5060 일반 모델 리뷰 (8GB 기본형)' },
    { video_id: 'CCCCCCCCCCC', title: 'RTX 5060 Ti 16GB 쿠팡파트너스 특가 #shorts' },
    { video_id: 'DDDDDDDDDDD', title: 'RTX 5060 Ti 16GB 소음 온도 벤치마크 비교' }
  ];
  const filtered = rm.filterAndRankItems(candidates, 'RTX 5060 Ti 16GB', { maxItems: 3 });
  assert.deepEqual(filtered.map(x => x.video_id), ['AAAAAAAAAAA', 'DDDDDDDDDDD']);
});

test('isValidYoutubeVideoId and safeExternalUrl block XSS/invalid values', () => {
  assert.equal(rm.isValidYoutubeVideoId('dQw4w9WgXcQ'), true);
  assert.equal(rm.isValidYoutubeVideoId('bad<script>'), false);
  assert.equal(rm.safeExternalUrl('https://blog.naver.com/test'), 'https://blog.naver.com/test');
  assert.equal(rm.safeExternalUrl('javascript:alert(1)'), null);
  assert.equal(rm.stripHtml('<b>갤럭시</b> S25 &amp; 리뷰'), '갤럭시 S25 & 리뷰');
});

test('getMediaReviews returns safe fallback when API keys are not configured', async () => {
  rm.clearReviewCache();
  const q = rm.buildPcMediaQuery({
    cpu: 'AMD Ryzen 7 9700X',
    gpu: '갤럭시 GALAX 지포스 RTX 5060 Ti BLACK OC D7 16GB',
    scope: 'combo',
    games: ['pubg-battlegrounds'],
    resolution: '1440p'
  });
  const res = await rm.getMediaReviews(q, { env: {}, useCache: false });
  assert.equal(res.status, 'fallback');
  assert.equal(res.fallback_reason, 'api_key_not_configured');
  assert.ok(res.search_links.youtube_search_url.includes('youtube.com/results'));
  assert.ok(res.search_links.naver_blog_search_url.includes('search.naver.com'));
  assert.ok(res.normalized_queries.youtube.includes('배그'));
  assert.ok(res.normalized_queries.youtube.includes('QHD'));
});

test('getMediaReviews parses mocked YouTube/Naver responses and serves 24h cache on 2nd call', async () => {
  rm.clearReviewCache();
  let fetchCalls = 0;
  const mockFetch = async (url) => {
    fetchCalls += 1;
    if (String(url).includes('googleapis.com/youtube')) {
      assert.ok(String(url).includes('videoEmbeddable=true'));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          items: [
            {
              id: { videoId: 'AbCdEf12345' },
              snippet: {
                title: 'Galaxy S25 Ultra 한달 실사용 리뷰',
                channelTitle: '테스트채널',
                publishedAt: '2026-11-20T00:00:00Z',
                thumbnails: { medium: { url: 'https://i.ytimg.com/vi/AbCdEf12345/mqdefault.jpg' } }
              }
            }
          ]
        })
      };
    }
    if (String(url).includes('m.blog.naver.com')) {
      return {
        ok: true,
        status: 200,
        text: async () => '<html><head><meta property="og:image" content="https://postfiles.pstatic.net/test-thumb.jpg"></head></html>'
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        items: [
          {
            title: '<b>Galaxy S25 Ultra</b> 2주 사용기',
            description: '카메라와 배터리가 매우 우수합니다.',
            bloggername: '테크블로거',
            postdate: '20261121',
            link: 'https://blog.naver.com/tech/123'
          }
        ]
      })
    };
  };

  const q = rm.buildDeviceMediaQuery({ category: 'smartphone', brand: 'Samsung', model: 'Galaxy S25 Ultra (256GB)' });
  const env = { YOUTUBE_API_KEY: 'test-yt', NAVER_CLIENT_ID: 'test-id', NAVER_CLIENT_SECRET: 'test-sec' };

  const first = await rm.getMediaReviews(q, { env, fetchImpl: mockFetch, persistCache: false });
  assert.equal(first.status, 'live');
  assert.equal(first.cached, false);
  assert.equal(first.videos.length, 1);
  assert.equal(first.videos[0].embed_url, 'https://www.youtube-nocookie.com/embed/AbCdEf12345');
  assert.equal(first.blogs.length, 1);
  assert.equal(first.blogs[0].title, 'Galaxy S25 Ultra 2주 사용기');
  assert.equal(first.blogs[0].published_at, '2026-11-21');
  assert.equal(first.blogs[0].thumbnail_url, 'https://postfiles.pstatic.net/test-thumb.jpg');
  assert.equal(fetchCalls, 3);

  // Second call hits cache without extra external fetch
  const second = await rm.getMediaReviews(q, { env, fetchImpl: mockFetch, persistCache: false });
  assert.equal(second.cached, true);
  assert.equal(fetchCalls, 3);
});
