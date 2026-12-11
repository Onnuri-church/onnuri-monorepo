import { can } from './permissions';

// 임원 등급의 권한표 (SCRUM-342)
describe('can', () => {
  const admin = { isAdmin: true, isExecutive: false };
  const executive = { isAdmin: false, isExecutive: true };
  const member = { isAdmin: false, isExecutive: false };

  it('관리자는 전부 할 수 있다', () => {
    expect(can(admin, 'postDevotion')).toBe(true);
    expect(can(admin, 'manageMembers')).toBe(true);
  });

  it('임원은 표에 있는 일을 할 수 있다', () => {
    for (const capability of [
      'postDevotion',
      'manageNotices',
      'manageHobbyGroups',
      'manageMembers',
      'manageAttendance',
    ] as const) {
      expect(can(executive, capability)).toBe(true);
    }
  });

  it('일반 회원과 비로그인은 못 한다', () => {
    expect(can(member, 'manageNotices')).toBe(false);
    expect(can(null, 'manageNotices')).toBe(false);
    expect(can(undefined, 'postDevotion')).toBe(false);
  });
});
