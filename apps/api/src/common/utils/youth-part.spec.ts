import { resolveYouthPart, youthPartLabel } from './youth-part';

const born = (year: number) => new Date(Date.UTC(year, 5, 15));
const kst = (iso: string) => new Date(`${iso}+09:00`);

describe('resolveYouthPart — 청년부 1부·2부 (SCRUM-292)', () => {
  const now = kst('2026-12-09T12:00:00');

  it('연 나이 20~27은 1부', () => {
    expect(resolveYouthPart(born(2006), null, now)).toBe('PART_1'); // 20
    expect(resolveYouthPart(born(1999), null, now)).toBe('PART_1'); // 27
  });

  it('연 나이 28부터는 2부', () => {
    expect(resolveYouthPart(born(1998), null, now)).toBe('PART_2'); // 28
    expect(resolveYouthPart(born(1985), null, now)).toBe('PART_2');
  });

  it('20살 미만이거나 생년월일이 없으면 표시하지 않는다', () => {
    expect(resolveYouthPart(born(2007), null, now)).toBeNull(); // 19
    expect(resolveYouthPart(null, null, now)).toBeNull();
  });

  it('해가 바뀌는 1월 1일 0시(KST)에 같은 해 출생자가 한꺼번에 넘어간다', () => {
    const before = kst('2026-12-31T23:59:59');
    const after = kst('2027-01-01T00:00:00');
    // 1999년생: 27 → 28
    expect(resolveYouthPart(born(1999), null, before)).toBe('PART_1');
    expect(resolveYouthPart(born(1999), null, after)).toBe('PART_2');
    // 2007년생: 19 → 20
    expect(resolveYouthPart(born(2007), null, before)).toBeNull();
    expect(resolveYouthPart(born(2007), null, after)).toBe('PART_1');
  });

  it('생일이 지났는지는 보지 않는다 (연 나이)', () => {
    const january = new Date(Date.UTC(1999, 0, 1));
    const december = new Date(Date.UTC(1999, 11, 31));
    expect(resolveYouthPart(january, null, now)).toBe('PART_1');
    expect(resolveYouthPart(december, null, now)).toBe('PART_1');
  });

  it('관리자가 지정한 값이 있으면 나이와 상관없이 그 값이다', () => {
    expect(resolveYouthPart(born(1990), 'PART_1', now)).toBe('PART_1');
    expect(resolveYouthPart(born(2005), 'PART_2', now)).toBe('PART_2');
    expect(resolveYouthPart(null, 'PART_2', now)).toBe('PART_2');
  });

  it('라벨', () => {
    expect(youthPartLabel('PART_1')).toBe('1부');
    expect(youthPartLabel('PART_2')).toBe('2부');
    expect(youthPartLabel(null)).toBeNull();
  });
});
