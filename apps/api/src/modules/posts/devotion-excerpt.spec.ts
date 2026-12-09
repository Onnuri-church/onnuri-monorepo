import { toDevotionExcerpt } from './posts.service';

// 홈 "오늘의 묵상" 카드의 본문 앞부분 (SCRUM-336)
describe('toDevotionExcerpt', () => {
  it('줄바꿈과 연속 공백을 한 칸으로 줄인다', () => {
    expect(toDevotionExcerpt('은혜받은 말씀\n\n  담대하라.\n기도')).toBe(
      '은혜받은 말씀 담대하라. 기도',
    );
  });

  it('짧은 글은 그대로 둔다', () => {
    expect(toDevotionExcerpt('짧은 글')).toBe('짧은 글');
  });

  it('160자를 넘으면 자르고 말줄임표를 붙인다', () => {
    const excerpt = toDevotionExcerpt('가'.repeat(200));
    expect(excerpt).toBe(`${'가'.repeat(160)}…`);
  });
});
