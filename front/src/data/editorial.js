export const boards = {
  community: {
    path: '/community',
    title: '휴대폰 이야기',
    categories: { buying: '구매 가이드', usage: '사용 팁', compare: '기기 비교' },
  },
  news: {
    path: '/news',
    title: 'IT 뉴스',
    categories: { release: '신제품·출시', software: '소프트웨어', industry: '업계 소식' },
  },
  notices: {
    path: '/notices',
    title: '공지사항',
    categories: { info: '안내', notice: '중요', maintenance: '점검' },
  },
}

const formatKst = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium' })

export function editorialDate(value) {
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? formatKst.format(timestamp) : '—'
}

export function countThreadComments(comments) {
  return comments.reduce((total, item) => total + 1 + item.replies.length, 0)
}
