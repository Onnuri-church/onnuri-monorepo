import {
  decideSermonNotice,
  UPLOAD_NOTICE_DELAY_MS,
  type SermonState,
} from './sermon-sync.service';

const NOW = new Date('2026-12-13T05:30:00Z'); // 주일 오후 2:30 (KST)
const minutesAgo = (minutes: number) =>
  new Date(NOW.getTime() - minutes * 60 * 1000);

const sermon = (id: string, patch: Partial<SermonState> = {}): SermonState => ({
  id,
  title: `설교 ${id}`,
  isLive: false,
  startedAt: minutesAgo(30),
  liveEndedAt: null,
  deletedAt: null,
  ...patch,
});
const NOT_SENT = { liveStart: false, upload: false };

describe('decideSermonNotice — 설교 알림은 예배 1건에 종류별 한 번 (SCRUM-329·330)', () => {
  it('방송 중인 영상이 있고 아직 안 보냈으면 실시간 예배 알림', () => {
    expect(
      decideSermonNotice([sermon('a', { isLive: true })], NOT_SENT, NOW),
    ).toEqual({ type: 'LIVE_START', sermonId: 'a', title: '설교 a' });
  });

  it('실시간 예배 알림을 이미 보냈으면 주기가 다시 돌아도 보내지 않는다', () => {
    expect(
      decideSermonNotice(
        [sermon('a', { isLive: true })],
        { liveStart: true, upload: false },
        NOW,
      ),
    ).toBeNull();
  });

  it('방송이 끊긴 직후에는 말씀영상 알림을 보내지 않고 기다린다', () => {
    expect(
      decideSermonNotice(
        [sermon('a', { liveEndedAt: minutesAgo(3) })],
        { liveStart: true, upload: false },
        NOW,
      ),
    ).toBeNull();
  });

  it('방송이 끝나고 기다리는 시간이 지나면 말씀영상 알림을 보낸다', () => {
    const ended = new Date(NOW.getTime() - UPLOAD_NOTICE_DELAY_MS);
    expect(
      decideSermonNotice(
        [sermon('a', { liveEndedAt: ended })],
        { liveStart: true, upload: false },
        NOW,
      ),
    ).toEqual({ type: 'SERMON_UPLOAD', sermonId: 'a', title: '설교 a' });
  });

  it('방송이 여러 번 끊겨 다시 켜져도 실시간 예배 알림은 다시 보내지 않는다', () => {
    const sermons = [
      sermon('a', { startedAt: minutesAgo(40), liveEndedAt: minutesAgo(30) }),
      sermon('b', { startedAt: minutesAgo(28), liveEndedAt: minutesAgo(15) }),
      sermon('c', { startedAt: minutesAgo(12), isLive: true }),
    ];
    expect(
      decideSermonNotice(sermons, { liveStart: true, upload: false }, NOW),
    ).toBeNull();
  });

  it('끊긴 영상이 있어도 다른 영상이 방송 중이면 말씀영상 알림을 보내지 않는다', () => {
    const sermons = [
      sermon('a', { startedAt: minutesAgo(40), liveEndedAt: minutesAgo(30) }),
      sermon('b', { startedAt: minutesAgo(28), isLive: true }),
    ];
    // 실시간 예배 알림도 이미 나갔으므로 아무것도 보내지 않는다.
    expect(
      decideSermonNotice(sermons, { liveStart: true, upload: false }, NOW),
    ).toBeNull();
  });

  it('여러 번 끊긴 방송이 모두 끝나면 가장 나중 영상으로 말씀영상 알림을 한 번 보낸다', () => {
    const sermons = [
      sermon('a', { startedAt: minutesAgo(90), liveEndedAt: minutesAgo(80) }),
      sermon('b', { startedAt: minutesAgo(78), liveEndedAt: minutesAgo(60) }),
      sermon('c', { startedAt: minutesAgo(58), liveEndedAt: minutesAgo(11) }),
    ];
    expect(
      decideSermonNotice(sermons, { liveStart: true, upload: false }, NOW),
    ).toEqual({ type: 'SERMON_UPLOAD', sermonId: 'c', title: '설교 c' });
    expect(
      decideSermonNotice(sermons, { liveStart: true, upload: true }, NOW),
    ).toBeNull();
  });

  it('라이브 없이 올라온 영상은 기다리지 않고 말씀영상 알림을 보낸다', () => {
    expect(decideSermonNotice([sermon('a')], NOT_SENT, NOW)).toEqual({
      type: 'SERMON_UPLOAD',
      sermonId: 'a',
      title: '설교 a',
    });
  });

  it('관리자가 지운 영상은 없는 것으로 본다', () => {
    expect(
      decideSermonNotice(
        [sermon('a', { isLive: true, deletedAt: NOW })],
        NOT_SENT,
        NOW,
      ),
    ).toBeNull();
  });

  it('방송 시작 3일이 지난 영상은 알리지 않는다', () => {
    expect(
      decideSermonNotice(
        [sermon('a', { startedAt: minutesAgo(4 * 24 * 60) })],
        NOT_SENT,
        NOW,
      ),
    ).toBeNull();
  });
});
