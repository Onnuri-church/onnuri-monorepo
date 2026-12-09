import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';

import { type AppConfig } from '../../config/configuration';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { parseSermonTitle } from './youtube-title';

const YOUTUBE_API = 'https://www.googleapis.com/youtube/v3';
// 부산온누리교회 청년부 채널(UCOZOLIcsjvKYIk3TrzHGgVA)의 업로드 재생목록 — 채널 ID의 UC를 UU로 바꾼 값.
// search.list(100유닛) 대신 이걸 읽으면 한 번에 1유닛이다 — videos.list 1유닛과 합쳐 주기당 2유닛,
// 1분 주기로 돌려도 하루 2,880유닛이라 일일 할당량(1만) 안이다.
const UPLOADS_PLAYLIST_ID = 'UUOZOLIcsjvKYIk3TrzHGgVA';
// 최근 업로드 한 페이지만 본다 — 매주 1~2개 올라오므로 1분 주기에서 놓칠 일이 없다.
const PAGE_SIZE = 50;

const DAY_MS = 24 * 60 * 60 * 1000;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

// 제목의 예배일은 사람이 적는 값이라 틀릴 때가 있다 — 2026년 1월 영상들이 [25.01.04]처럼
// 연도를 전년도로 적어 올렸다. 방송 시작일(KST)과 일주일 넘게 차이 나면 제목이 틀린 것으로
// 보고 방송일을 쓴다. 며칠 뒤 다시 올린 영상은 제목 날짜가 맞으므로 그대로 둔다.
function correctServiceDate(titleDate: Date, startsAt: Date): Date {
  const kst = new Date(startsAt.getTime() + KST_OFFSET_MS);
  const broadcastDate = new Date(
    Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate()),
  );
  const diff = Math.abs(broadcastDate.getTime() - titleDate.getTime());
  return diff > 7 * DAY_MS ? broadcastDate : titleDate;
}

// 방송이 끊긴 것과 예배가 끝난 것을 구분하려고, 라이브가 끝난 뒤 이만큼 기다렸다가 말씀영상
// 알림을 보낸다 — 그 사이에 방송이 다시 켜지면 보내지 않고 기다린다 (SCRUM-330).
export const UPLOAD_NOTICE_DELAY_MS = 10 * 60 * 1000;

export interface SermonState {
  id: string;
  title: string;
  isLive: boolean;
  startedAt: Date | null;
  liveEndedAt: Date | null;
  deletedAt: Date | null;
}

export interface SermonNotice {
  type: 'LIVE_START' | 'SERMON_UPLOAD';
  sermonId: string;
  title: string;
}

// 한 예배(회차)에 지금 보낼 설교 알림을 정한다. 알림은 예배 1건에 종류별로 한 번이다 —
// 같은 날 영상이 몇 개든(방송이 여러 번 끊겨 다시 켠 날) 실시간 예배 1번, 말씀영상 1번.
//  - 실시간 예배: 방송 중인 영상이 있고 아직 안 보냈을 때
//  - 말씀영상: 방송 중인 영상이 없고, 마지막 라이브가 끝난 지 UPLOAD_NOTICE_DELAY_MS가 지났을 때
//    (라이브 없이 올라온 영상은 바로)
// DB를 보지 않는 순수 함수라 주기가 몇 번 돌든 같은 입력이면 같은 답이다.
export function decideSermonNotice(
  sermons: SermonState[],
  sent: { liveStart: boolean; upload: boolean },
  now: Date,
): SermonNotice | null {
  // 관리자가 지운 영상은 없는 것으로 본다.
  const visible = sermons
    .filter((sermon) => !sermon.deletedAt)
    .sort(
      (a, b) => (a.startedAt?.getTime() ?? 0) - (b.startedAt?.getTime() ?? 0),
    );
  const latest = visible.at(-1);
  if (!latest) return null;

  // 첫 가동·빈 DB에 과거분이 쏟아질 때의 알림 폭탄을 막는다 — 3일 지난 영상은 새 소식이 아니다.
  const latestStart = latest.startedAt?.getTime() ?? 0;
  if (now.getTime() - latestStart > 3 * DAY_MS) return null;

  const live = visible.filter((sermon) => sermon.isLive).at(-1);
  if (live) {
    if (sent.liveStart) return null;
    return { type: 'LIVE_START', sermonId: live.id, title: live.title };
  }

  if (sent.upload) return null;
  const lastEnded = Math.max(
    ...visible.map((sermon) => sermon.liveEndedAt?.getTime() ?? 0),
  );
  if (now.getTime() - lastEnded < UPLOAD_NOTICE_DELAY_MS) return null;
  return { type: 'SERMON_UPLOAD', sermonId: latest.id, title: latest.title };
}

interface PlaylistItemsResponse {
  items: { contentDetails: { videoId: string } }[];
}

interface VideosResponse {
  items: {
    id: string;
    snippet: {
      title: string;
      publishedAt: string;
      liveBroadcastContent: 'live' | 'upcoming' | 'none';
      thumbnails: { medium?: { url: string } };
    };
    statistics?: { viewCount?: string };
    liveStreamingDetails?: {
      actualStartTime?: string;
      concurrentViewers?: string;
    };
  }[];
}

// 말씀 게시판 영상 인입 — 교회 유튜브 채널을 주기적으로 읽어 Sermon/WorshipService에 반영한다.
// 영상 하나가 Sermon 한 행이고 유튜브 영상 ID가 키다 (SCRUM-330).
// 앱에서 영상을 등록하는 기능은 없다. 라이브 여부·조회수도 매번 유튜브 값으로 덮어쓴다.
@Injectable()
export class SermonSyncService {
  private readonly logger = new Logger(SermonSyncService.name);
  private readonly apiKey: string | null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.apiKey = config.get('youtube', { infer: true }).apiKey;
  }

  // 서버 안에서 돈다 — Render 무료 인스턴스는 잠들어 있는 동안 건너뛰지만, 출시 때 상시 가동으로
  // 올리면 정상 주기가 된다 (ARCHITECTURE.md Deployment).
  // 방송 시작 시각이 일정하지 않아 시간표를 두지 않고 1분마다 본다 — 라이브 알림이 최대 1분 늦는다.
  // 주기가 짧아져도 알림은 notifyIfNeeded의 중복 확인으로 예배 1건에 종류별 한 번이다.
  @Cron(CronExpression.EVERY_MINUTE)
  async sync(): Promise<void> {
    if (!this.apiKey || this.running) return;
    this.running = true;
    try {
      await this.syncLatest(this.apiKey);
    } catch (error) {
      // 주기 작업이라 던져도 받을 곳이 없다 — 로그만 남기고 다음 주기에 다시 시도한다.
      this.logger.error('설교영상 동기화 실패', error);
    } finally {
      this.running = false;
    }
  }

  private async syncLatest(apiKey: string): Promise<void> {
    const playlist = await this.get<PlaylistItemsResponse>('playlistItems', {
      part: 'contentDetails',
      playlistId: UPLOADS_PLAYLIST_ID,
      maxResults: String(PAGE_SIZE),
      key: apiKey,
    });
    const ids = playlist.items.map((item) => item.contentDetails.videoId);
    if (ids.length === 0) return;

    const videos = await this.get<VideosResponse>('videos', {
      part: 'snippet,statistics,liveStreamingDetails',
      id: ids.join(','),
      key: apiKey,
    });

    const sermons = videos.items
      // 예약만 걸린 방송은 아직 영상이 없다 — 시작하면 live로 바뀌어 다음 주기에 들어온다.
      .filter((video) => video.snippet.liveBroadcastContent !== 'upcoming')
      .flatMap((video) => {
        const parsed = parseSermonTitle(video.snippet.title);
        if (!parsed) return [];
        const isLive = video.snippet.liveBroadcastContent === 'live';
        const live = video.liveStreamingDetails;
        const startsAt = new Date(
          live?.actualStartTime ?? video.snippet.publishedAt,
        );
        return [
          {
            ...parsed,
            date: correctServiceDate(parsed.date, startsAt),
            videoId: video.id,
            startsAt,
            isLive,
            viewCount: Number(
              (isLive
                ? live?.concurrentViewers
                : video.statistics?.viewCount) ?? 0,
            ),
            thumbnailUrl: video.snippet.thumbnails.medium?.url ?? null,
          },
        ];
      })
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());

    const now = new Date();
    // 이번 주기에 본 회차들 — 끝에서 알림을 판단한다 (3일 지난 영상의 회차는 볼 필요가 없다).
    const recentServiceIds = new Set<string>();

    for (const sermon of sermons) {
      // 회차 관리 기능 전이라 출석 쪽이 '주일예배'라는 임시 이름으로 만들어 둔 회차가 있다 —
      // 영상 제목의 예배명과 실제 방송 시작 시각으로 채운다. 같은 날 영상이 여럿이면 시작 순으로
      // 돌기 때문에 마지막(가장 나중) 영상의 값이 남는다.
      const service = await this.prisma.worshipService.upsert({
        where: { date: sermon.date },
        update: { name: sermon.serviceName, startsAt: sermon.startsAt },
        create: {
          date: sermon.date,
          name: sermon.serviceName,
          startsAt: sermon.startsAt,
        },
      });
      if (now.getTime() - sermon.startsAt.getTime() <= 3 * DAY_MS) {
        recentServiceIds.add(service.id);
      }

      // 영상 ID가 기준 키다 (SCRUM-330) — 같은 날짜 영상이 여럿이어도 서로 덮어쓰지 않는다.
      const existing = await this.prisma.sermon.findUnique({
        where: { youtubeVideoId: sermon.videoId },
        select: { isLive: true },
      });

      // deletedAt은 건드리지 않는다 — 관리자가 지운 영상이 다음 주기에 되살아나면 안 된다.
      // serviceId도 매번 쓴다 — 제목의 날짜를 고치면 영상이 맞는 회차로 옮겨 간다.
      const data = {
        serviceId: service.id,
        serviceName: sermon.serviceName,
        title: sermon.title,
        passage: sermon.passage,
        preacher: sermon.preacher,
        videoUrl: `https://www.youtube.com/watch?v=${sermon.videoId}`,
        thumbnailUrl: sermon.thumbnailUrl,
        isLive: sermon.isLive,
        viewCount: sermon.viewCount,
        startedAt: sermon.startsAt,
        // 라이브가 끝난 것을 처음 본 순간만 기록한다 (말씀영상 알림 지연의 기준).
        ...(existing?.isLive && !sermon.isLive ? { liveEndedAt: now } : {}),
      };
      await this.prisma.sermon.upsert({
        where: { youtubeVideoId: sermon.videoId },
        update: data,
        create: { youtubeVideoId: sermon.videoId, ...data },
      });
    }

    // 유튜브에서 사라진(삭제·비공개) 라이브 정리 — 목록에 없으면 위에서 갱신되지 않아
    // 앱에 LIVE 표시가 계속 남는다. 지금 방송 중이라고 확인된 영상만 남기고 끈다.
    const liveVideoIds = sermons
      .filter((sermon) => sermon.isLive)
      .map((sermon) => sermon.videoId);
    await this.prisma.sermon.updateMany({
      where: {
        isLive: true,
        OR: [
          { youtubeVideoId: null },
          { youtubeVideoId: { notIn: liveVideoIds } },
        ],
      },
      data: { isLive: false, liveEndedAt: now },
    });

    for (const serviceId of recentServiceIds) {
      await this.notifyIfNeeded(serviceId, now);
    }
  }

  // 설교 알림 — 설정 토글(실시간 예배 시작 / 말씀영상 업로드)과 1:1. 무엇을 보낼지는
  // decideSermonNotice가 정하고, 여기서는 회차의 영상들과 "이미 보냈는지"를 읽어 넘긴다.
  // 보낸 기록(Notification 행)이 곧 중복 방지 장치라, 주기가 반복돼도 한 번만 나간다.
  private async notifyIfNeeded(serviceId: string, now: Date): Promise<void> {
    const sermons = await this.prisma.sermon.findMany({
      where: { serviceId },
      select: {
        id: true,
        title: true,
        isLive: true,
        startedAt: true,
        liveEndedAt: true,
        deletedAt: true,
      },
    });
    if (sermons.length === 0) return;

    // 이 회차의 어느 영상으로든 이미 나간 알림 종류. 영상이 바뀌어도(재시작) 다시 보내지 않는다.
    const sentRows = await this.prisma.notification.findMany({
      where: {
        type: { in: ['LIVE_START', 'SERMON_UPLOAD'] },
        linkUrl: { in: sermons.map((sermon) => `sermon/${sermon.id}`) },
      },
      select: { type: true },
      distinct: ['type'],
    });
    const notice = decideSermonNotice(
      sermons,
      {
        liveStart: sentRows.some((row) => row.type === 'LIVE_START'),
        upload: sentRows.some((row) => row.type === 'SERMON_UPLOAD'),
      },
      now,
    );
    if (!notice) return;

    // 전 회원 대상 — 탈퇴자 제외 (공지와 같은 규칙). 토글을 끈 사람은
    // notifications.service가 푸시만 건너뛰고 알림센터에는 남긴다.
    const users = await this.prisma.user.findMany({
      where: { withdrawnAt: null },
      select: { id: true },
    });
    await this.notifications.notify(
      users.map((user) => user.id),
      notice.type === 'LIVE_START'
        ? {
            type: 'LIVE_START',
            title: '실시간 예배',
            body: `실시간 예배가 시작됐어요: ${notice.title}`,
            linkUrl: `sermon/${notice.sermonId}`,
          }
        : {
            type: 'SERMON_UPLOAD',
            title: '말씀영상',
            body: `새 말씀영상이 올라왔어요: ${notice.title}`,
            linkUrl: `sermon/${notice.sermonId}`,
          },
    );
  }

  private async get<T>(
    path: string,
    params: Record<string, string>,
  ): Promise<T> {
    const response = await fetch(
      `${YOUTUBE_API}/${path}?${new URLSearchParams(params).toString()}`,
    );
    if (!response.ok) {
      throw new Error(
        `YouTube API ${path} ${response.status}: ${await response.text()}`,
      );
    }
    return (await response.json()) as T;
  }
}
