import { toDevotionExcerpt, toScheduledLabel } from './posts.service';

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

// 예약 공개 문구 (SCRUM-341)
describe('toScheduledLabel', () => {
  const now = new Date('2026-12-10T12:00:00Z');

  it('공개 시각이 없거나 지났으면 null', () => {
    expect(toScheduledLabel(null, now)).toBeNull();
    expect(toScheduledLabel(new Date('2026-12-10T11:59:00Z'), now)).toBeNull();
  });

  it('한국 시간으로 "공개 예정" 문구를 만든다', () => {
    // UTC 21:00 = 한국 다음 날 오전 6:00
    expect(toScheduledLabel(new Date('2026-12-10T21:00:00Z'), now)).toBe(
      '12월 11일 오전 6:00 공개 예정',
    );
    // UTC 03:05 = 한국 오후 12:05
    expect(toScheduledLabel(new Date('2026-12-11T03:05:00Z'), now)).toBe(
      '12월 11일 오후 12:05 공개 예정',
    );
  });
});
