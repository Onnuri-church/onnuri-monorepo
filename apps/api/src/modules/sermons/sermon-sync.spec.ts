import { ConfigService } from '@nestjs/config';

import { type AppConfig } from '../../config/configuration';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { pickOnePerDate, SermonSyncService } from './sermon-sync.service';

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

// notifyIfNeeded는 private이라 테스트에서만 이 모양으로 꺼내 쓴다.
type NotifyIfNeeded = (
  sermon: { title: string; startsAt: Date; isLive: boolean },
  existing: { isLive: boolean; deletedAt: Date | null } | null,
  sermonId: string,
) => Promise<void>;

describe('설교 알림 중복 방지 (SCRUM-329)', () => {
  const findFirst = jest.fn();
  const findMany = jest.fn();
  const notify = jest.fn();

  const makeNotifyIfNeeded = (): NotifyIfNeeded => {
    const service = new SermonSyncService(
      {
        notification: { findFirst },
        user: { findMany },
      } as unknown as PrismaService,
      { notify } as unknown as NotificationsService,
      { get: () => ({ apiKey: null }) } as unknown as ConfigService<
        AppConfig,
        true
      >,
    );
    const target = service as unknown as { notifyIfNeeded: NotifyIfNeeded };
    return (sermon, existing, sermonId) =>
      target.notifyIfNeeded(sermon, existing, sermonId);
  };

  const live = {
    title: '우리의 마지막 말',
    startsAt: new Date(),
    isLive: true,
  };
  const vod = { ...live, isLive: false };

  beforeEach(() => {
    jest.resetAllMocks();
    findFirst.mockResolvedValue(null);
    findMany.mockResolvedValue([{ id: 'u1' }, { id: 'u2' }]);
  });

  it('방송이 처음 시작되면 실시간 예배 알림을 한 번 보낸다', async () => {
    await makeNotifyIfNeeded()(live, null, 's1');

    expect(findFirst).toHaveBeenCalledWith({
      where: { type: 'LIVE_START', linkUrl: 'sermon/s1' },
      select: { id: true },
    });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      ['u1', 'u2'],
      expect.objectContaining({ type: 'LIVE_START', linkUrl: 'sermon/s1' }),
    );
  });

  it('같은 예배에 실시간 예배 알림을 이미 보냈으면 다시 보내지 않는다', async () => {
    findFirst.mockResolvedValue({ id: 'n1' });

    await makeNotifyIfNeeded()(live, { isLive: false, deletedAt: null }, 's1');

    expect(notify).not.toHaveBeenCalled();
  });

  it('같은 예배에 말씀영상 알림을 이미 보냈으면 다시 보내지 않는다', async () => {
    findFirst.mockResolvedValue({ id: 'n2' });

    await makeNotifyIfNeeded()(vod, { isLive: true, deletedAt: null }, 's1');

    expect(findFirst).toHaveBeenCalledWith({
      where: { type: 'SERMON_UPLOAD', linkUrl: 'sermon/s1' },
      select: { id: true },
    });
    expect(notify).not.toHaveBeenCalled();
  });

  it('상태가 그대로면 확인도 발송도 하지 않는다', async () => {
    await makeNotifyIfNeeded()(live, { isLive: true, deletedAt: null }, 's1');

    expect(findFirst).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });
});
