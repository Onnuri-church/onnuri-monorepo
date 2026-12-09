// 청년부 1부·2부 계산 (SCRUM-292).
//
// 규칙 (2026-11-24 확정): 연 나이(올해 연도 - 태어난 연도) 20~27은 1부, 28부터는 2부.
// 연 나이라서 해가 바뀌는 1월 1일(KST)에 같은 해 출생자가 한꺼번에 넘어간다 — 값을 저장하지
// 않고 조회할 때마다 계산하므로 따로 돌릴 작업이 없다. 관리자가 직접 지정한 값이 있으면 그 값이
// 이긴다(나이가 바뀌어도 그대로다 — "자동"으로 되돌리면 다시 계산한다).
export type YouthPart = 'PART_1' | 'PART_2';

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const PART_1_MIN_AGE = 20;
const PART_2_MIN_AGE = 28;

export function resolveYouthPart(
  birthDate: Date | null,
  override: YouthPart | null,
  now: Date = new Date(),
): YouthPart | null {
  if (override) return override;
  // 생년월일을 안 넣었거나 아직 20살이 안 됐으면 표시하지 않는다.
  if (!birthDate) return null;

  // birthDate는 @db.Date라 UTC 자정으로 온다 — 연도는 UTC 기준으로 읽는다.
  const thisYear = new Date(now.getTime() + KST_OFFSET_MS).getUTCFullYear();
  const age = thisYear - birthDate.getUTCFullYear();
  if (age >= PART_2_MIN_AGE) return 'PART_2';
  if (age >= PART_1_MIN_AGE) return 'PART_1';
  return null;
}

export function youthPartLabel(part: YouthPart | null): string | null {
  if (part === 'PART_1') return '1부';
  if (part === 'PART_2') return '2부';
  return null;
}
