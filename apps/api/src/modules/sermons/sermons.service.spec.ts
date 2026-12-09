import { latestPerService } from './sermons.service';

const row = (id: string, serviceId: string, serviceName: string | null) => ({
  id,
  serviceId,
  serviceName,
});

describe('latestPerService — 말씀 목록은 같은 예배의 최신 영상만 (SCRUM-330)', () => {
  it('같은 날·같은 예배의 영상이 여럿이면 가장 나중에 시작한 것만 남긴다', () => {
    // 입력은 나중에 시작한 것부터다.
    const rows = [
      row('restart-2', 's1', '주일 4부 예배'),
      row('restart-1', 's1', '주일 4부 예배'),
      row('first', 's1', '주일 4부 예배'),
    ];
    expect(latestPerService(rows).map((r) => r.id)).toEqual(['restart-2']);
  });

  it('같은 날이라도 예배명이 다르면 각각 보인다', () => {
    const rows = [
      row('special', 's1', '특별 집회'),
      row('sunday', 's1', '주일 4부 예배'),
    ];
    expect(latestPerService(rows).map((r) => r.id)).toEqual([
      'special',
      'sunday',
    ]);
  });

  it('날짜(회차)가 다르면 예배명이 같아도 각각 보인다', () => {
    const rows = [
      row('dec13', 's2', '주일 4부 예배'),
      row('dec06', 's1', '주일 4부 예배'),
    ];
    expect(latestPerService(rows).map((r) => r.id)).toEqual(['dec13', 'dec06']);
  });

  it('예배명이 없는 예전 행끼리는 같은 예배로 본다', () => {
    const rows = [row('b', 's1', null), row('a', 's1', null)];
    expect(latestPerService(rows).map((r) => r.id)).toEqual(['b']);
  });
});
