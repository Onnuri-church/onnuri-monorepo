import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  BulletinDetail,
  BulletinListItem,
  BulletinListResponse,
  BulletinMonth,
} from '@onnuri/shared';

import {
  toDateLabel,
  toMonthLabel,
  toMonthValue,
} from '../../common/utils/date';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateBulletinDto } from './dto/create-bulletin.dto';
import { UpdateBulletinDto } from './dto/update-bulletin.dto';

const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'];

// 주보가 있는 회차 = BULLETIN 이미지가 붙은 회차. 나눔지만 있는 회차는 등록 API가 만들지 않는다.
const HAS_BULLETIN = { images: { some: { kind: 'BULLETIN' as const } } };

const SERVICE_SELECT = {
  id: true,
  date: true,
  // 나눔지가 있는 회차인지만 알면 돼서 한 장만 본다 — 목록 카드가 나눔지 링크를 그릴지 정한다.
  images: {
    where: { kind: 'HANDOUT' as const },
    select: { id: true, kind: true },
    take: 1,
  },
  // 카드 제목은 같은 날 설교 제목을 빌려 쓴다 — 주보 등록 화면에 제목 입력이 없어서다.
  // 같은 날 영상이 여럿이면(SCRUM-330) 지우지 않은 것 중 가장 나중에 시작한 영상의 제목을 쓴다.
  sermons: {
    where: { deletedAt: null },
    select: { title: true },
    orderBy: { startedAt: 'desc' as const },
    take: 1,
  },
} as const;

type ServiceRow = {
  id: string;
  date: Date;
  sermons: { title: string }[];
  images?: { id: string; kind: string }[];
};

// "2026.06.01 (일)" — date는 @db.Date라 UTC로 읽는다 (common/utils/date 주석).
function toDateWithWeekdayLabel(date: Date): string {
  return `${toDateLabel(date)} (${WEEKDAY_LABELS[date.getUTCDay()]})`;
}

// 주보·나눔지 — 별도 테이블 없이 그 주 예배 회차(WorshipService)에 붙은 Image(BULLETIN/HANDOUT)다.
@Injectable()
export class BulletinsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  private toListItem(row: ServiceRow): BulletinListItem {
    return {
      id: row.id,
      dateLabel: toDateWithWeekdayLabel(row.date),
      // 설교영상이 아직 안 올라왔거나 관리자가 지운 영상이면 제목이 없다.
      title: row.sermons[0]?.title ?? null,
      hasHandout: (row.images ?? []).some((image) => image.kind === 'HANDOUT'),
    };
  }

  async findBulletins(month?: string): Promise<BulletinListResponse> {
    const months = await this.findMonths();
    // 요청한 달에 주보가 없으면(또는 month 생략) 가장 최근 달을 보여준다.
    const selected =
      months.find((item) => item.value === month)?.value ?? months[0]?.value;
    if (!selected) return { months, selectedMonth: null, items: [] };

    const [year, monthOfYear] = selected.split('.').map(Number);
    const rows = await this.prisma.worshipService.findMany({
      where: {
        ...HAS_BULLETIN,
        date: {
          gte: new Date(Date.UTC(year, monthOfYear - 1, 1)),
          lt: new Date(Date.UTC(year, monthOfYear, 1)),
        },
      },
      select: SERVICE_SELECT,
      orderBy: { date: 'desc' },
    });

    return {
      months,
      selectedMonth: selected,
      items: rows.map((row) => this.toListItem(row)),
    };
  }

  async findBulletin(id: string): Promise<BulletinDetail> {
    const row = await this.prisma.worshipService.findFirst({
      where: { id, ...HAS_BULLETIN },
      select: {
        ...SERVICE_SELECT,
        images: {
          where: { kind: { in: ['BULLETIN', 'HANDOUT'] } },
          select: { id: true, url: true, kind: true },
          orderBy: { sortOrder: 'asc' },
        },
      },
    });
    if (!row) throw new NotFoundException('주보를 찾을 수 없습니다.');

    const pick = (kind: 'BULLETIN' | 'HANDOUT') =>
      row.images
        .filter((image) => image.kind === kind)
        .map(({ id: imageId, url }) => ({ id: imageId, url }));

    return {
      ...this.toListItem(row),
      // @db.Date라 UTC 자정으로 온다 — 앞 10자가 곧 예배일이다.
      date: row.date.toISOString().slice(0, 10),
      bulletinImages: pick('BULLETIN'),
      handoutImages: pick('HANDOUT'),
    };
  }

  // 한 날짜에 한 건 — 이미 있으면 거부한다 (교체는 받지 않는다. 수정·삭제는 별도 기능).
  async createBulletin(
    uploaderId: string,
    dto: CreateBulletinDto,
  ): Promise<BulletinDetail> {
    const date = new Date(dto.date);

    const serviceId = await this.prisma.$transaction(async (tx) => {
      // 예배 회차가 없으면 만든다 — 회차 관리 기능 전 임시 처리 (출석·팔로워 노트와 동일).
      const service = await tx.worshipService.upsert({
        where: { date },
        update: {},
        create: { date, name: '주일예배' },
      });

      const existing = await tx.image.count({
        where: { serviceId: service.id, kind: 'BULLETIN' },
      });
      if (existing > 0) {
        throw new BadRequestException('이 날짜에는 이미 주보가 등록돼 있어요.');
      }

      const toImages = (urls: string[], kind: 'BULLETIN' | 'HANDOUT') =>
        urls.map((url, index) => ({
          url,
          kind,
          serviceId: service.id,
          uploadedById: uploaderId,
          takenOn: date,
          sortOrder: index,
        }));
      await tx.image.createMany({
        data: [
          ...toImages(dto.bulletinImageUrls, 'BULLETIN'),
          ...toImages(dto.handoutImageUrls, 'HANDOUT'),
        ],
      });
      return service.id;
    });

    const detail = await this.findBulletin(serviceId);

    // 전 회원 알림 + 푸시 — 올린 사람 본인은 제외, 탈퇴자에게는 쌓지 않는다.
    const users = await this.prisma.user.findMany({
      where: { id: { not: uploaderId }, withdrawnAt: null },
      select: { id: true },
    });
    await this.notifications.notify(
      users.map((user) => user.id),
      {
        type: 'BULLETIN',
        title: '주보',
        body: `${detail.dateLabel} 주보가 올라왔어요.`,
        linkUrl: `bulletin/${serviceId}`,
      },
    );

    return detail;
  }

  // 주보 수정 — 주보·나눔지 이미지를 통째로 바꾼다 (등록자는 수정한 사람으로).
  // 날짜를 바꾸면(SCRUM-325) 이미지를 그 날짜의 예배 회차로 옮긴다. 주보의 id는 회차 id라
  // 응답의 id가 달라지고, 예전 id로는 더 이상 조회되지 않는다 (예전 주보 알림의 링크 포함).
  async updateBulletin(
    id: string,
    editorId: string,
    dto: UpdateBulletinDto,
  ): Promise<BulletinDetail> {
    const service = await this.prisma.worshipService.findFirst({
      where: { id, ...HAS_BULLETIN },
      select: { id: true, date: true },
    });
    if (!service) throw new NotFoundException('주보를 찾을 수 없습니다.');

    const date = dto.date ? new Date(dto.date) : service.date;
    const moving = date.getTime() !== service.date.getTime();

    const targetId = await this.prisma.$transaction(async (tx) => {
      let targetServiceId = service.id;
      if (moving) {
        // 옮겨 갈 날짜의 회차가 없으면 만든다 (등록과 같은 임시 처리). 한 날짜에 한 건이라
        // 그 날짜에 이미 주보가 있으면 거부한다 — 남의 주보를 덮어쓰지 않는다.
        const target = await tx.worshipService.upsert({
          where: { date },
          update: {},
          create: { date, name: '주일예배' },
          select: { id: true },
        });
        const existing = await tx.image.count({
          where: { serviceId: target.id, kind: 'BULLETIN' },
        });
        if (existing > 0) {
          throw new BadRequestException(
            '이 날짜에는 이미 주보가 등록돼 있어요.',
          );
        }
        targetServiceId = target.id;
      }

      const toImages = (urls: string[], kind: 'BULLETIN' | 'HANDOUT') =>
        urls.map((url, index) => ({
          url,
          kind,
          serviceId: targetServiceId,
          uploadedById: editorId,
          takenOn: date,
          sortOrder: index,
        }));
      // 원래 회차의 주보·나눔지를 지우고(회차·설교·출석 기록은 그대로) 대상 회차에 새로 넣는다.
      await tx.image.deleteMany({
        where: { serviceId: id, kind: { in: ['BULLETIN', 'HANDOUT'] } },
      });
      await tx.image.createMany({
        data: [
          ...toImages(dto.bulletinImageUrls, 'BULLETIN'),
          ...toImages(dto.handoutImageUrls, 'HANDOUT'),
        ],
      });
      return targetServiceId;
    });
    return this.findBulletin(targetId);
  }

  // 주보 삭제 — 그 회차의 주보·나눔지 이미지만 지운다 (회차·설교·출석 기록은 그대로).
  async removeBulletin(id: string): Promise<void> {
    const service = await this.prisma.worshipService.findFirst({
      where: { id, ...HAS_BULLETIN },
      select: { id: true },
    });
    if (!service) throw new NotFoundException('주보를 찾을 수 없습니다.');
    await this.prisma.image.deleteMany({
      where: { serviceId: id, kind: { in: ['BULLETIN', 'HANDOUT'] } },
    });
  }

  private async findMonths(): Promise<BulletinMonth[]> {
    const rows = await this.prisma.worshipService.findMany({
      where: HAS_BULLETIN,
      select: { date: true },
      orderBy: { date: 'desc' },
    });

    const values = [...new Set(rows.map((row) => toMonthValue(row.date)))];
    return values.map((value) => ({ value, label: toMonthLabel(value) }));
  }
}
