// 등급별로 할 수 있는 일 (SCRUM-342) — 서버의 common/utils/permissions.ts와 같은 표다.
// 여기서는 메뉴·버튼을 보일지 말지만 정한다. 실제 권한은 서버가 다시 본다.
//
// 관리자(isAdmin)는 전부, 임원(isExecutive)은 아래 표에 있는 일만.
// 표에 없는 관리자 기능(신고 관리, 홈 배너, 팔로워 노트, 이용 정지·회원 삭제, 셀·팀 편성)은
// 화면이 지금처럼 isAdmin만 본다.
export type StaffCapability =
  | "postDevotion"
  | "manageNotices"
  | "manageHobbyGroups"
  | "manageMembers"
  | "manageAttendance";

const EXECUTIVE_CAPABILITIES: ReadonlySet<StaffCapability> = new Set([
  "postDevotion",
  "manageNotices",
  "manageHobbyGroups",
  "manageMembers",
  "manageAttendance",
]);

export function canStaff(
  me: { isAdmin?: boolean; isExecutive?: boolean } | null | undefined,
  capability: StaffCapability,
): boolean {
  if (!me) return false;
  if (me.isAdmin === true) return true;
  return me.isExecutive === true && EXECUTIVE_CAPABILITIES.has(capability);
}
