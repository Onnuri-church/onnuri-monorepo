import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  SermonListResponse,
  SermonMonth,
  SermonVideo,
} from '@onnuri/shared';

import {
  pad,
  toDateLabel,
  toMonthLabel,
  toMonthValue,
} from '../../common/utils/date';
import { PrismaService } from '../prisma/prisma.service';

const SERMON_SELECT = {
  id: true,
  title: true,
  passage: true,
  preacher: true,
  videoUrl: true,
  thumbnailUrl: true,
  isLive: true,
  viewCount: true,
  startedAt: true,
  serviceId: true,
  serviceName: true,
  service: { select: { date: true, name: true, startsAt: true } },
} as const;

// 예배일 최신순, 같은 날 영상이 여럿이면(SCRUM-330) 나중에 시작한 것부터.
const SERMON_ORDER = [
  { service: { date: 'desc' as const } },
  { startedAt: 'desc' as const },
];

type SermonRow = {
  id: string;
  title: string;
  passage: string | null;
  preacher: string | null;
  videoUrl: string | null;
  thumbnailUrl: string | null;
  isLive: boolean;
  viewCount: number;
  startedAt: Date | null;
  serviceId: string;
  serviceName: string | null;
  service: { date: Date; name: string; startsAt: Date | null };
};

// 같은 날·같은 예배의 영상이 여럿이면(방송이 끊겨 다시 켠 날) 목록에는 가장 나중에 시작한
// 영상만 보여 준다 (SCRUM-330) — 제목·썸네일이 같아 중복처럼 보이기 때문이다. 끊긴 앞부분도
// DB에는 남아 있어 상세(GET /sermons/:id, 예전 알림 링크)로는 열린다. 같은 날이라도 예배명이
// 다르면(주일 예배와 특별 집회) 각각 보인다. 입력은 SERMON_ORDER(나중에 시작한 것부터) 순이어야 한다.
export function latestPerService<
  T extends { serviceId: string; serviceName: string | null },
>(rowsLatestFirst: T[]): T[] {
  const seen = new Set<string>();
  return rowsLatestFirst.filter((row) => {
    const key = `${row.serviceId}|${row.serviceName ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const VIEW_COUNT_FORMAT = new Intl.NumberFormat('en', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

// "2026.08.30 (일) 오후 2:01" — 시각이 있는 값이라 KST로 옮겨 읽는다 (common/utils/date는 @db.Date 전용).
function toDateTimeLabel(at: Date): string {
  const kst = new Date(at.getTime() + 9 * 60 * 60 * 1000);
  const hour = kst.getUTCHours();
  const period = hour < 12 ? '오전' : '오후';
  return `${toDateLabel(kst)} (${WEEKDAYS[kst.getUTCDay()]}) ${period} ${hour % 12 || 12}:${pad(kst.getUTCMinutes())}`;
}

// 말씀 게시판 조회 — 게스트도 본다. 데이터는 SermonSyncService가 유튜브에서 채운다.
@Injectable()
export class SermonsService {
  constructor(private readonly prisma: PrismaService) {}

  private toVideo(row: SermonRow): SermonVideo {
    // 영상마다 자기 시작 시각을 쓴다 — 회차의 시각은 같은 날 마지막 영상 기준이라 다를 수 있다.
    const startedAt = row.startedAt ?? row.service.startsAt;
    return {
      id: row.id,
      // 인입이 항상 watch?v= 형태로 채운다.
      videoId: row.videoUrl
        ? (new URL(row.videoUrl).searchParams.get('v') ?? '')
        : '',
      title: row.passage ? `${row.passage}ㅣ${row.title}` : row.title,
      preacher: row.preacher ?? '',
      date: toDateLabel(row.service.date),
      serviceName: row.serviceName ?? row.service.name,
      dateTimeLabel: startedAt
        ? toDateTimeLabel(startedAt)
        : toDateLabel(row.service.date),
      thumbnailUrl: row.thumbnailUrl,
      viewCount: row.isLive ? VIEW_COUNT_FORMAT.format(row.viewCount) : null,
      isLive: row.isLive,
    };
  }

  async findSermons(month?: string): Promise<SermonListResponse> {
    const months = await this.findMonths();
    // 요청한 달에 영상이 없으면(또는 month 생략) 가장 최근 달을 보여준다.
    const selected =
      months.find((item) => item.value === month)?.value ?? months[0]?.value;
    if (!selected) return { months, selectedMonth: null, items: [] };

    const [year, monthOfYear] = selected.split('.').map(Number);
    const rows = await this.prisma.sermon.findMany({
      where: {
        deletedAt: null,
        service: {
          date: {
            gte: new Date(Date.UTC(year, monthOfYear - 1, 1)),
            lt: new Date(Date.UTC(year, monthOfYear, 1)),
          },
        },
      },
      select: SERMON_SELECT,
      orderBy: SERMON_ORDER,
    });

    return {
      months,
      selectedMonth: selected,
      items: latestPerService(rows).map((row) => this.toVideo(row)),
    };
  }

  async findSermon(id: string): Promise<SermonVideo> {
    const row = await this.prisma.sermon.findFirst({
      where: { id, deletedAt: null },
      select: SERMON_SELECT,
    });
    if (!row) throw new NotFoundException('영상을 찾을 수 없습니다.');
    return this.toVideo(row);
  }

  private async findMonths(): Promise<SermonMonth[]> {
    const rows = await this.prisma.sermon.findMany({
      where: { deletedAt: null },
      select: { service: { select: { date: true } } },
      orderBy: { service: { date: 'desc' } },
    });

    const values = [
      ...new Set(rows.map((row) => toMonthValue(row.service.date))),
    ];
    return values.map((value) => ({ value, label: toMonthLabel(value) }));
  }
}
