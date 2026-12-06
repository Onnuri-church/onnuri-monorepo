import { pickOnePerDate } from './sermon-sync.service';

const day = (d: number) => new Date(Date.UTC(2026, 11, d));
const video = (id: string, d: number, isLive: boolean) => ({
  id,
  date: day(d),
  isLive,
});

describe('pickOnePerDate', () => {
  it('날짜가 다른 영상은 모두 남긴다', () => {
    const picked = pickOnePerDate([
      video('a', 6, false),
      video('b', 13, false),
    ]);
    expect(picked.map((v) => v.id)).toEqual(['a', 'b']);
  });

  it('같은 날짜에 방송 중인 영상과 업로드 영상이 있으면 방송 중인 것만 남긴다', () => {
    const picked = pickOnePerDate([
      video('live', 6, true),
      video('vod', 6, false),
    ]);
    expect(picked.map((v) => v.id)).toEqual(['live']);
  });

  it('업로드 영상이 먼저 시작했어도 방송 중인 것이 남는다', () => {
    const picked = pickOnePerDate([
      video('vod', 6, false),
      video('live', 6, true),
    ]);
    expect(picked.map((v) => v.id)).toEqual(['live']);
  });

  it('둘 다 방송이 끝났으면 나중에 시작한 영상이 남는다', () => {
    const picked = pickOnePerDate([
      video('first', 6, false),
      video('second', 6, false),
    ]);
    expect(picked.map((v) => v.id)).toEqual(['second']);
  });
});
