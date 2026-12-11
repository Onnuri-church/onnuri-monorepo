// 등급별로 할 수 있는 일을 한곳에서 정한다 (SCRUM-342).
//
// 관리자(isAdmin)는 전부 할 수 있다. 임원(isExecutive)은 아래 표에 적힌 일만 할 수 있다 —
// 표에 없는 관리자 기능(신고 관리, 홈 배너, 팔로워 노트, 익명 글의 실명, 이용 정지·강제 탈퇴,
// 셀·팀 편성, 남의 글 삭제, 통계)은 화면·서비스가 지금처럼 isAdmin만 본다.
// 임원에게 일을 더 열어 주려면 여기에 한 줄을 더하고, 그 기능의 검사를 can()으로 바꾼다.
export type StaffCapability =
  | 'postDevotion' // 오늘의 묵상 올리기·예약
  | 'manageNotices' // 공지 올리기·수정·삭제
  | 'manageHobbyGroups' // 취향 소그룹 생성·수정·삭제
  | 'manageMembers' // 회원 목록·상세 보기, 기본 정보와 1부·2부 수정
  | 'manageAttendance'; // 모든 셀의 출석 보기·수정

const EXECUTIVE_CAPABILITIES: ReadonlySet<StaffCapability> = new Set([
  'postDevotion',
  'manageNotices',
  'manageHobbyGroups',
  'manageMembers',
  'manageAttendance',
]);

export interface StaffFlags {
  isAdmin: boolean;
  isExecutive: boolean;
}

export function can(
  user: StaffFlags | null | undefined,
  capability: StaffCapability,
): boolean {
  if (!user) return false;
  if (user.isAdmin) return true;
  return user.isExecutive && EXECUTIVE_CAPABILITIES.has(capability);
}
