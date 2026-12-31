import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import type {
  CellNewsDetail,
  CellNewsListItem,
  HomePostsResponse,
  PostComment,
  PostReactionSummary,
  PostReactor,
  QtShareDetail,
  QtShareListItem,
  QtShareListResponse,
  TeamActivityDetail,
  TeamActivityListItem,
  TeamActivityListResponse,
} from '@onnuri/shared';

import type { BoardType } from '../../../generated/prisma';
import {
  toDateLabel,
  toDayLabel,
  toKstDate,
  toKstDateTimeLabel,
} from '../../common/utils/date';
import { CellAccessService } from '../cells/cell-access.service';
import { NotificationsService } from '../notifications/notifications.service';
import { assertSensitiveConsent } from '../../common/utils/consent';
import { can } from '../../common/utils/permissions';
import {
  visibleGroupWhere,
  visibleAuthorWhere,
  visibleUserWhere,
} from '../../common/review/review-scope';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCellNewsDto } from './dto/create-cell-news.dto';
import { CreateQtShareDto } from './dto/create-qt-share.dto';
import { CreateTeamActivityDto } from './dto/create-team-activity.dto';
import { UpdateCellNewsDto } from './dto/update-cell-news.dto';
import { UpdateTeamActivityDto } from './dto/update-team-activity.dto';
import { UpdateQtShareDto } from './dto/update-qt-share.dto';

// "내 좋아요"를 고르는 조건. 게스트(userId 없음)는 좋아요가 있을 수 없는데, Prisma는
// where의 undefined를 "조건 없음"으로 보기 때문에 그냥 넘기면 남의 좋아요까지 딸려와
// likedByMe가 조용히 true가 된다. 빈 문자열은 어떤 cuid와도 안 맞아 0건이 된다.
function myLikeFilter(userId?: string) {
  return { userId: userId ?? '' };
}

// 댓글 알림의 탭 이동 경로 — 게시판별 상세 화면 (shared NotificationInfo.linkUrl 형식).
function toPostLinkUrl(
  board: BoardType,
  postId: string,
  cellId: string | null,
): string | undefined {
  switch (board) {
    case 'QT_SHARE':
      return `qt/${postId}`;
    case 'PRAYER':
      return `prayer/${postId}`;
    case 'HOBBY_GROUP':
      return `group-meeting/${postId}`;
    case 'TEAM_ACTIVITY':
      return `department-activity/${postId}`;
    case 'CELL_NEWS':
      return cellId ? `cell-news/${cellId}/${postId}` : undefined;
  }
}

// "2026-05-07" → UTC 자정. @db.Date 컬럼은 UTC로 읽고 쓴다(common/utils/date 주석) —
// 로컬 타임존으로 만들면 KST에서 하루 전 날짜로 저장돼 목록의 월 필터까지 밀린다.
function toEventDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

// 위의 역방향 — 수정 화면 프리필용 "2026-05-07". UTC 자정이라 ISO 앞 10자가 곧 저장된 날짜다.
function toDateValue(date: Date): string {
  return date.toISOString().slice(0, 10);
}

// 활동 날짜(eventDate)가 없는 글은 작성 시각의 한국 날짜로 대신한다 — createdAt을 그대로 읽으면
// 자정~오전 9시(KST)에 쓴 글이 전날로 찍힌다. eventDate는 UTC 자정 DATE 값이라 그대로 쓴다.
function toActivityDate(post: {
  eventDate: Date | null;
  createdAt: Date;
}): Date {
  return post.eventDate ?? toKstDate(post.createdAt);
}

// 본문사진 행. 보낸 순서가 곧 표시 순서다 — 상세가 sortOrder 오름차순으로 읽는다.
function toImageRows(imageUrls: string[], uploadedById: string) {
  return imageUrls.map((url, index) => ({
    url,
    kind: 'POST_CONTENT' as const,
    sortOrder: index + 1,
    uploadedById,
  }));
}

// 팀 이름 → 부서 키. 앱의 departmentColor.ts가 이 키로 칩 색을 고른다. 팀 이름은 관리자가
// 바꿀 수 있는 값이라 색을 이름에 직접 걸지 않고 안정적인 키를 서버가 만들어 내려준다.
// 여기 없는 팀은 키가 빈 문자열이고, 앱이 폴백 색으로 그린다.
const DEPARTMENT_KEY_BY_TEAM_NAME: Record<string, string> = {
  SNS팀: 'sns',
  찬양팀: 'praise',
  방송팀: 'broadcast',
  풋살팀: 'futsal',
  디자인팀: 'design',
  중보기도팀: 'intercession',
  영상팀: 'video',
};

// 홈 섹션별 장수 — 큐티나눔은 시안대로 3건, 부서활동은 가로 스크롤이라 5건.
const HOME_QT_SHARE_COUNT = 3;

// 탈퇴한 사람의 익명 글은 관리자에게도 실명을 보여주지 않는다 (SCRUM-274). 글은 남아서 함께
// 읽고 기도할 수 있지만, 떠난 사람이 익명으로 남긴 나눔이 실명과 함께 보관되면 안 된다.
// (기도제목도 같은 규칙 — prayers.service)
export function canRevealAnonymous(
  viewerMaySee: boolean,
  author: { withdrawnAt: Date | null },
): boolean {
  return viewerMaySee && author.withdrawnAt === null;
}

// 큐티나눔 익명 글의 작성자 표기 — 일반 회원에겐 "익명", 관리자·작성자 본인에겐 "익명(실명)"
// (기도제목과 같은 규칙: 본인은 자기 글을 알아볼 수 있어야 한다).
function qtAuthorName(
  realName: string,
  isAnonymous: boolean,
  canSeeRealName: boolean,
): string {
  if (!isAnonymous) return realName;
  return canSeeRealName ? `익명(${realName})` : '익명';
}
const HOME_TEAM_ACTIVITY_COUNT = 5;

// 업로드 예약 (SCRUM-341) — 예약은 최대 60일 뒤까지. 실수로 연도를 잘못 고른 글이 영영 숨어 있지 않게.
const MAX_SCHEDULE_AHEAD_MS = 60 * 24 * 60 * 60 * 1000;

// 아직 공개 전인 예약 글을 가리는 조건. "NOT (publishAt > 지금)"으로 쓰면 안 된다 — publishAt이
// NULL인 글(대부분)은 SQL에서 비교 결과가 NULL이라 NOT을 붙여도 참이 되지 않아 전부 사라진다.
// 그래서 통과하는 경우를 하나씩 적는다. QtShare 행이 없는 옛 글도 통과시킨다.
function notScheduledWhere(now: Date) {
  return {
    OR: [
      { qtShare: { is: null } },
      { qtShare: { publishAt: null } },
      { qtShare: { publishAt: { lte: now } } },
    ],
  };
}

/** 예약 공개 전이면 "12월 11일 오전 6:00 공개 예정", 아니면 null. */
export function toScheduledLabel(
  publishAt: Date | null | undefined,
  now: Date,
): string | null {
  if (!publishAt || publishAt <= now) return null;
  return `${toKstDateTimeLabel(publishAt)} 공개 예정`;
}

// 홈 "오늘의 묵상" 카드에 싣는 본문 앞부분 (SCRUM-336). 카드는 3줄만 보여 주므로 넉넉히 자른다.
// 줄바꿈·연속 공백은 한 칸으로 줄인다 — 빈 줄이 많은 글도 카드에서 글이 이어져 보이게.
const DEVOTION_EXCERPT_LENGTH = 160;
export function toDevotionExcerpt(content: string): string {
  const flat = content.replace(/\s+/g, ' ').trim();
  return flat.length <= DEVOTION_EXCERPT_LENGTH
    ? flat
    : `${flat.slice(0, DEVOTION_EXCERPT_LENGTH)}…`;
}

// 목록 카드의 본문 미리보기. 카드가 한 줄만 보여주므로 줄바꿈 이후는 버린다.
function toDescription(content: string): string {
  return content.split('\n')[0];
}

// 댓글 한 건을 앱 계약 모양으로 바꾼다. replies는 부르는 쪽이 채운다 — 대댓글은 깊이가
// 1단계까지라 항상 빈 배열이다.
function toPostComment(
  comment: {
    id: string;
    content: string;
    createdAt: Date;
    authorId: string;
    author: { name: string; avatarUrl: string | null };
  },
  userId?: string,
  isAdmin = false,
): PostComment {
  return {
    id: comment.id,
    authorId: comment.authorId,
    authorName: comment.author.name,
    authorAvatarUrl: comment.author.avatarUrl,
    createdAt: comment.createdAt.toISOString(),
    content: comment.content,
    isMine: comment.authorId === userId,
    // 관리자는 남의 댓글도 지울 수 있다 (removeComment와 같은 규칙).
    canEdit: comment.authorId === userId || isAdmin,
    canDelete: comment.authorId === userId || isAdmin,
    replies: [],
  };
}

@Injectable()
export class PostsService {
  private readonly logger = new Logger(PostsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly cellAccess: CellAccessService,
  ) {}

  // 홈의 큐티나눔·부서활동 섹션 — 각 게시판 최신 글을 홈 카드에 필요한 필드만 담아 준다.
  // 게시판 목록과 달리 월·팀 필터 없이 전체에서 고르고, 좋아요 같은 내 상태도 없다.
  async findHomePosts(userId?: string): Promise<HomePostsResponse> {
    // 큐티나눔은 회원 전용 — 게스트(토큰 없음)에게는 목록을 비운다.
    const admin = userId ? await this.isAdminUser(userId) : false;
    const [qtShares, teamActivities, devotion] = await Promise.all([
      !userId
        ? undefined
        : this.prisma.post.findMany({
            where: {
              board: 'QT_SHARE',
              deletedAt: null,
              author: visibleAuthorWhere(),
              // 오늘의 묵상은 홈 맨 위 카드로 따로 보여서 이 목록에서는 뺀다 (SCRUM-336).
              qtShare: { isOfficial: false },
            },
            select: {
              id: true,
              title: true,
              authorId: true,
              author: {
                select: { name: true, avatarUrl: true, withdrawnAt: true },
              },
              qtShare: { select: { passage: true, isAnonymous: true } },
            },
            // 큐티나눔 게시판과 같은 순서 — 큐티 날짜가 먼저, 같은 날이면 나중에 쓴 글.
            orderBy: [{ eventDate: 'desc' }, { createdAt: 'desc' }],
            take: HOME_QT_SHARE_COUNT,
          }),
      this.prisma.post.findMany({
        where: {
          board: 'TEAM_ACTIVITY',
          deletedAt: null,
          author: visibleAuthorWhere(),
        },
        select: {
          id: true,
          title: true,
          coverImageUrl: true,
          team: { select: { name: true } },
          // 썸네일은 첫 장만 있으면 된다 — 상세 캐러셀과 같은 순서의 첫 장.
          images: {
            where: { kind: 'POST_CONTENT' },
            select: { url: true },
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
            take: 1,
          },
        },
        orderBy: [{ createdAt: 'desc' }],
        take: HOME_TEAM_ACTIVITY_COUNT,
      }),
      // 오늘의 묵상 — 가장 최근 공식 묵상 1건. 비로그인 방문자에게도 준다 (SCRUM-336).
      // 예약 공개 전인 글은 관리자에게도 홈 카드로는 보여주지 않는다 (SCRUM-341).
      this.prisma.post.findFirst({
        where: {
          board: 'QT_SHARE',
          deletedAt: null,
          author: visibleAuthorWhere(),
          qtShare: { isOfficial: true },
          ...notScheduledWhere(new Date()),
        },
        select: {
          id: true,
          title: true,
          content: true,
          eventDate: true,
          author: { select: { name: true } },
          qtShare: { select: { passage: true } },
        },
        orderBy: [{ eventDate: 'desc' }, { createdAt: 'desc' }],
      }),
    ]);

    return {
      devotion: devotion
        ? {
            id: devotion.id,
            authorName: devotion.author.name,
            dateLabel: devotion.eventDate ? toDayLabel(devotion.eventDate) : '',
            passage: devotion.qtShare?.passage ?? null,
            title: devotion.title ?? '',
            excerpt: toDevotionExcerpt(devotion.content),
          }
        : null,
      qtShares: (qtShares ?? []).map((post) => ({
        id: post.id,
        authorName: qtAuthorName(
          post.author.name,
          post.qtShare?.isAnonymous === true,
          canRevealAnonymous(admin || post.authorId === userId, post.author),
        ),
        // 상세와 같은 규칙 — 익명 글은 사진도 숨긴다 (SCRUM-270: 홈이 늘 기본 이미지만 그렸다).
        authorAvatarUrl:
          post.qtShare?.isAnonymous === true ? null : post.author.avatarUrl,
        passage: post.qtShare?.passage ?? null,
        title: post.title ?? '',
      })),
      teamActivities: teamActivities.map((post) => ({
        id: post.id,
        teamName: post.team?.name ?? '',
        department: DEPARTMENT_KEY_BY_TEAM_NAME[post.team?.name ?? ''] ?? '',
        title: post.title ?? '',
        // 상세와 같은 우선순위 — 작성 화면에서 올린 사진이 있으면 그걸, 없으면 시드의 상단 이미지.
        thumbnailUrl: post.images[0]?.url ?? post.coverImageUrl,
      })),
    };
  }

  // 큐티나눔 목록 — 연도·월 선택 버튼 + "내 글" 전환 (2026-10-07 확정). 월은 항상 1~12 전부
  // 고를 수 있어 서버가 "글 있는 달"만 골라 줄 필요가 없고, 연도만 첫 글이 있는 해부터
  // 올해까지 내려준다 (해가 바뀌면 앱 수정 없이 자동으로 늘어난다).
  async findQtShares(
    userId: string | undefined,
    query: {
      year?: number;
      month?: number;
      mine?: boolean;
      official?: boolean;
    },
  ): Promise<QtShareListResponse> {
    if (query.mine && !userId) {
      throw new UnauthorizedException('내 글은 로그인 후 볼 수 있어요.');
    }
    // 비로그인 방문자는 오늘의 묵상만 본다 — 성도들의 나눔은 회원 전용이다 (SCRUM-336).
    if (!userId && !query.official) {
      throw new UnauthorizedException('큐티나눔은 로그인 후 볼 수 있어요.');
    }
    const now = new Date();
    const admin = userId ? await this.isAdminUser(userId) : false;
    // 예약 공개 전인 글은 묵상을 올릴 수 있는 사람(관리자·임원)과 작성자 본인에게만 보인다 (SCRUM-341·342).
    const devotionStaff = userId ? await this.canPostDevotion(userId) : false;
    const officialOnly = {
      ...(query.official && { qtShare: { isOfficial: true } }),
      ...(!devotionStaff && {
        OR: [notScheduledWhere(now), ...(userId ? [{ authorId: userId }] : [])],
      }),
    };
    const scope = {
      board: 'QT_SHARE' as const,
      deletedAt: null,
      eventDate: { not: null },
      author: visibleAuthorWhere(),
      ...(query.mine && { authorId: userId }),
      ...officialOnly,
    };

    // 연도 선택지의 시작점은 "전체" 기준 첫 글 — 전체/내 글을 오가도 선택지가 흔들리지 않게.
    const hasPick = query.year !== undefined && query.month !== undefined;
    const [first, latest] = await Promise.all([
      this.prisma.post.findFirst({
        where: {
          board: 'QT_SHARE',
          deletedAt: null,
          eventDate: { not: null },
          author: visibleAuthorWhere(),
          ...officialOnly,
        },
        orderBy: { eventDate: 'asc' },
        select: { eventDate: true },
      }),
      hasPick
        ? null
        : this.prisma.post.findFirst({
            where: scope,
            orderBy: { eventDate: 'desc' },
            select: { eventDate: true },
          }),
    ]);

    // "오늘"은 KST 기준 — 서버(UTC)의 자정 무렵에 해가 밀리지 않게 9시간을 더한다.
    const kstNow = new Date(Date.now() + 9 * 60 * 60 * 1000);
    const thisYear = kstNow.getUTCFullYear();
    const thisMonth = kstNow.getUTCMonth() + 1;

    // 연·월을 안 정했으면 글이 있는 가장 최근 달, 글이 하나도 없으면 이번 달.
    const year = hasPick
      ? query.year!
      : (latest?.eventDate?.getUTCFullYear() ?? thisYear);
    const month = hasPick
      ? query.month!
      : latest?.eventDate
        ? latest.eventDate.getUTCMonth() + 1
        : thisMonth;

    const firstYear = first?.eventDate?.getUTCFullYear() ?? thisYear;
    const years: number[] = [];
    for (let y = Math.max(thisYear, year); y >= Math.min(firstYear, year); y--)
      years.push(y);

    const posts = await this.prisma.post.findMany({
      where: {
        ...scope,
        eventDate: {
          gte: new Date(Date.UTC(year, month - 1, 1)),
          lt: new Date(Date.UTC(year, month, 1)),
        },
      },
      select: {
        id: true,
        title: true,
        content: true,
        eventDate: true,
        authorId: true,
        author: { select: { name: true, avatarUrl: true, withdrawnAt: true } },
        qtShare: {
          select: { isAnonymous: true, isOfficial: true, publishAt: true },
        },
        _count: { select: { likes: true } },
        // 내 좋아요만 한 건 집어온다 — 행이 있으면 내가 누른 것 (전체를 받아서 세지 않는다).
        likes: { where: myLikeFilter(userId), select: { id: true } },
      },
      orderBy: [{ eventDate: 'desc' }, { createdAt: 'desc' }],
    });

    const items: QtShareListItem[] = posts.map((post) => ({
      id: post.id,
      authorName: qtAuthorName(
        post.author.name,
        post.qtShare?.isAnonymous === true,
        canRevealAnonymous(admin || post.authorId === userId, post.author),
      ),
      // 상세와 같은 규칙 — 익명 글은 사진도 숨긴다 (SCRUM-270).
      authorAvatarUrl:
        post.qtShare?.isAnonymous === true ? null : post.author.avatarUrl,
      // eventDate는 큐티나눔 작성 시 항상 채운다(글쓰기 API도 같은 계약).
      dateLabel: post.eventDate ? toDateLabel(post.eventDate) : '',
      title: post.title ?? '',
      description: post.content,
      likeCount: post._count.likes,
      likedByMe: post.likes.length > 0,
      isOfficial: post.qtShare?.isOfficial === true,
      scheduledLabel: toScheduledLabel(post.qtShare?.publishAt, now),
    }));

    return { years, selectedYear: year, selectedMonth: month, items };
  }

  // 큐티나눔 상세. board까지 조건에 넣는다 — 다른 게시판 글 id로 이 경로를 부르면
  // 큐티 전용 필드(passage)가 빈 채로 조용히 200이 나가므로 없는 글로 취급한다.
  async findQtShare(
    id: string,
    userId: string | undefined,
  ): Promise<QtShareDetail> {
    const post = await this.prisma.post.findFirst({
      where: { id, board: 'QT_SHARE', deletedAt: null },
      select: {
        id: true,
        title: true,
        content: true,
        eventDate: true,
        coverImageUrl: true,
        createdAt: true,
        authorId: true,
        author: { select: { name: true, avatarUrl: true, withdrawnAt: true } },
        qtShare: {
          select: {
            passage: true,
            isAnonymous: true,
            isOfficial: true,
            publishAt: true,
          },
        },
        // 본문사진. 배경사진(coverImageUrl)과 달리 Image 테이블에 쌓이고 순서가 있다.
        images: {
          where: { kind: 'POST_CONTENT' },
          select: { url: true },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        },
        _count: { select: { likes: true } },
        // 목록과 같은 방식 — 내 좋아요 행이 있는지만 본다.
        likes: { where: myLikeFilter(userId), select: { id: true } },
      },
    });
    if (!post) throw new NotFoundException('게시글을 찾을 수 없습니다.');
    const isOfficial = post.qtShare?.isOfficial === true;
    // 비로그인 방문자는 오늘의 묵상만 읽는다 (SCRUM-336).
    if (!userId && !isOfficial) {
      throw new UnauthorizedException('큐티나눔은 로그인 후 볼 수 있어요.');
    }
    const isAdmin = userId ? await this.isAdminUser(userId) : false;
    // 예약 공개 전인 글은 관리자와 작성자에게만 있다 — 나머지에게는 없는 글이다 (SCRUM-341).
    const now = new Date();
    const scheduledLabel = toScheduledLabel(post.qtShare?.publishAt, now);
    const devotionStaff = userId ? await this.canPostDevotion(userId) : false;
    if (scheduledLabel !== null && !devotionStaff && post.authorId !== userId) {
      throw new NotFoundException('게시글을 찾을 수 없습니다.');
    }

    const isAnonymous = post.qtShare?.isAnonymous === true;
    const canSeeRealName = canRevealAnonymous(
      isAdmin || post.authorId === userId,
      post.author,
    );
    return {
      id: post.id,
      authorId: isAnonymous ? null : post.authorId,
      authorName: qtAuthorName(post.author.name, isAnonymous, canSeeRealName),
      // 익명 글은 프로필 사진도 숨긴다 — 이름보다 식별력이 세다 (관리자에게도 숨김, 기도제목과 같음).
      authorAvatarUrl: isAnonymous ? null : post.author.avatarUrl,
      isAnonymous,
      isOfficial,
      publishAt:
        scheduledLabel !== null
          ? (post.qtShare?.publishAt?.toISOString() ?? null)
          : null,
      scheduledLabel,
      dateLabel: post.eventDate ? toDayLabel(post.eventDate) : '',
      // 수정 화면 프리필용 원본 날짜 (YYYY-MM-DD)
      eventDate: post.eventDate ? toDateValue(post.eventDate) : null,
      createdAt: post.createdAt.toISOString(),
      title: post.title ?? '',
      passage: post.qtShare?.passage ?? null,
      content: post.content,
      coverImageUrl: post.coverImageUrl,
      imageUrls: post.images.map((image) => image.url),
      likeCount: post._count.likes,
      likedByMe: post.likes.length > 0,
      isMine: post.authorId === userId,
      // 관리자는 남의 글도 수정·삭제할 수 있다 — 메뉴 노출 기준이고, 실제 권한 판단은 서버가 한다.
      canManage: post.authorId === userId || isAdmin,
    };
  }

  private async isAdminUser(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isAdmin: true },
    });
    return user?.isAdmin === true;
  }

  // 큐티나눔 작성. 저장한 글을 상세 모양 그대로 돌려준다 — 앱이 등록 직후 상세로 갈 때
  // 같은 데이터를 다시 받지 않아도 되고, 저장이 실제로 어떻게 들어갔는지도 바로 확인된다.
  async createQtShare(
    userId: string,
    dto: CreateQtShareDto,
  ): Promise<QtShareDetail> {
    await assertSensitiveConsent(this.prisma, userId);
    const isOfficial = dto.isOfficial === true;
    if (isOfficial) await this.assertCanPostOfficial(userId);
    // 업로드 예약 (SCRUM-341) — 예약한 글은 지금 알리지 않고, 공개 시각에 1분 주기 작업이 알린다.
    const publishAt = dto.publishAt
      ? this.parsePublishAt(dto.publishAt, isOfficial, new Date())
      : null;
    const post = await this.prisma.post.create({
      data: {
        board: 'QT_SHARE',
        authorId: userId,
        title: dto.title,
        content: dto.content,
        eventDate: toEventDate(dto.eventDate),
        coverImageUrl: dto.coverImageUrl,
        qtShare: {
          create: {
            passage: dto.passage,
            // 오늘의 묵상은 누가 썼는지가 곧 내용이라 익명으로 올리지 않는다.
            isAnonymous: !isOfficial && dto.isAnonymous === true,
            isOfficial,
            publishAt,
          },
        },
        images: { create: toImageRows(dto.imageUrls, userId) },
      },
      select: { id: true },
    });

    if (publishAt === null) {
      await this.notifyNewQtShare(post.id, userId, dto.title, isOfficial);
    }

    return this.findQtShare(post.id, userId);
  }

  // 전 회원 알림 — 작성자 본인·탈퇴자 제외 (공지와 같은 규칙). 토글(큐티나눔 새글)을
  // 끈 사람은 notifications.service가 푸시만 건너뛰고 알림센터에는 남긴다.
  private async notifyNewQtShare(
    postId: string,
    authorId: string,
    title: string,
    isOfficial: boolean,
  ): Promise<void> {
    const users = await this.prisma.user.findMany({
      where: { id: { not: authorId }, withdrawnAt: null },
      select: { id: true },
    });
    await this.notifications.notify(
      users.map((user) => user.id),
      {
        type: 'QT_NEW',
        title: isOfficial ? '오늘의 묵상' : '큐티나눔',
        body: isOfficial
          ? `오늘의 묵상이 올라왔어요: ${title}`
          : `새 큐티나눔이 올라왔어요: ${title}`, // 제목만 — 작성자 이름은 싣지 않아 익명 글도 안전하다
        linkUrl: `qt/${postId}`,
      },
    );
  }

  // 예약 시각 검사 (SCRUM-341) — 오늘의 묵상에만, 지금보다 뒤로, 60일 안으로.
  private parsePublishAt(value: string, isOfficial: boolean, now: Date): Date {
    if (!isOfficial) {
      throw new BadRequestException('예약은 오늘의 묵상에만 쓸 수 있어요.');
    }
    const publishAt = new Date(value);
    if (publishAt <= now) {
      throw new BadRequestException('예약 시각은 지금보다 뒤여야 해요.');
    }
    if (publishAt.getTime() - now.getTime() > MAX_SCHEDULE_AHEAD_MS) {
      throw new BadRequestException('예약은 60일 뒤까지만 할 수 있어요.');
    }
    return publishAt;
  }

  // 예약 공개 (SCRUM-341) — 1분마다 공개 시각이 된 글을 찾아 알림을 보낸다. 글은 조회 조건
  // (publishAt <= 지금)만으로 이미 보이기 시작하므로, 이 작업이 하는 일은 알림뿐이다.
  // 알림을 보내기 "전에" publishNotifiedAt을 찍어 그 글을 차지한다 — 찍힌 행 수가 1일 때만 보낸다.
  // 그래서 작업이 겹쳐 돌거나 보내다 실패해도 같은 글에 알림이 두 번 가지 않는다
  // (설교 알림 반복 사고(SCRUM-329)와 같은 종류의 실수를 막는 자리). 실패한 알림은 다시 보내지 않는다.
  @Cron(CronExpression.EVERY_MINUTE)
  async publishScheduledQtShares(now: Date = new Date()): Promise<number> {
    const due = await this.prisma.qtShare.findMany({
      where: {
        publishAt: { lte: now },
        publishNotifiedAt: null,
        post: { deletedAt: null },
      },
      select: {
        postId: true,
        isOfficial: true,
        post: { select: { title: true, authorId: true } },
      },
    });
    let sent = 0;
    for (const row of due) {
      const claimed = await this.prisma.qtShare.updateMany({
        where: { postId: row.postId, publishNotifiedAt: null },
        data: { publishNotifiedAt: now },
      });
      if (claimed.count !== 1) continue;
      try {
        await this.notifyNewQtShare(
          row.postId,
          row.post.authorId,
          row.post.title ?? '',
          row.isOfficial,
        );
        sent += 1;
      } catch (error) {
        this.logger.error(
          `예약 공개 알림 실패 (post ${row.postId}): ${(error as Error).message}`,
        );
      }
    }
    return sent;
  }

  // 큐티나눔 수정. 보낸 항목만 바꾼다 (undefined는 Prisma가 "건드리지 않음"으로 본다).
  async updateQtShare(
    id: string,
    userId: string,
    dto: UpdateQtShareDto,
  ): Promise<QtShareDetail> {
    await this.assertMyQtShare(id, userId, 'edit');
    // 오늘의 묵상 여부는 관리자만 바꾼다 — 끄는 것도 포함 (SCRUM-336).
    if (dto.isOfficial !== undefined) await this.assertCanPostOfficial(userId);
    // 오늘의 묵상으로 바꾸면 익명을 끈다 (작성과 같은 규칙).
    const isAnonymous = dto.isOfficial === true ? false : dto.isAnonymous;

    // 업로드 예약 바꾸기 (SCRUM-341). 공개 전인 글만 시각을 바꾸거나 풀 수 있다.
    const now = new Date();
    const current = await this.prisma.qtShare.findUnique({
      where: { postId: id },
      select: { isOfficial: true, publishAt: true },
    });
    const stillScheduled =
      current?.publishAt != null && current.publishAt > now;
    const willBeOfficial = dto.isOfficial ?? current?.isOfficial === true;
    let publishAt: Date | null | undefined; // undefined = 그대로
    let publishNow = false;
    if (dto.publishAt !== undefined) {
      await this.assertCanPostOfficial(userId);
      if (dto.publishAt === null) {
        // 예약 풀기 = 지금 올리기. 이미 공개된 글이면 할 일이 없다.
        if (stillScheduled) {
          publishAt = null;
          publishNow = true;
        }
      } else {
        const next = this.parsePublishAt(dto.publishAt, willBeOfficial, now);
        if (!stillScheduled) {
          throw new BadRequestException('이미 공개된 글은 예약할 수 없어요.');
        }
        publishAt = next;
      }
    } else if (stillScheduled && !willBeOfficial) {
      throw new BadRequestException('예약된 글은 먼저 예약을 풀어 주세요.');
    }

    await this.prisma.post.update({
      where: { id },
      data: {
        title: dto.title,
        content: dto.content,
        eventDate: dto.eventDate ? toEventDate(dto.eventDate) : undefined,
        coverImageUrl: dto.coverImageUrl,
        // 큐티 글에는 QtShare 행이 항상 있지만, 없더라도 말씀만 조용히 사라지지 않게 upsert한다.
        qtShare:
          dto.passage === undefined &&
          isAnonymous === undefined &&
          dto.isOfficial === undefined &&
          publishAt === undefined
            ? undefined
            : {
                upsert: {
                  create: {
                    passage: dto.passage ?? null,
                    isAnonymous: isAnonymous === true,
                    isOfficial: dto.isOfficial === true,
                  },
                  update: {
                    passage: dto.passage,
                    isAnonymous,
                    isOfficial: dto.isOfficial,
                    publishAt,
                    // 지금 올리는 글은 여기서 알림을 보내므로 1분 주기 작업이 또 보내지 않게 찍어 둔다.
                    ...(publishNow && { publishNotifiedAt: now }),
                  },
                },
              },
        // 사진은 통째로 교체한다 — 앱이 남은 목록 전체를 보내므로 어떤 장이 빠졌는지
        // 서버가 맞춰볼 필요가 없다. 같은 update 안이라 지우기와 넣기가 함께 커밋된다.
        images:
          dto.imageUrls === undefined
            ? undefined
            : {
                deleteMany: { kind: 'POST_CONTENT' },
                create: toImageRows(dto.imageUrls, userId),
              },
      },
    });

    if (publishNow) {
      const saved = await this.prisma.post.findUnique({
        where: { id },
        select: { title: true },
      });
      await this.notifyNewQtShare(
        id,
        userId,
        saved?.title ?? '',
        willBeOfficial,
      );
    }

    return this.findQtShare(id, userId);
  }

  // 오늘의 묵상(공식 묵상)은 관리자와 임원만 올리고 바꾼다 (SCRUM-336·342).
  private async assertCanPostOfficial(userId: string): Promise<void> {
    if (!(await this.canPostDevotion(userId))) {
      throw new ForbiddenException(
        '오늘의 묵상은 관리자·임원만 올릴 수 있어요.',
      );
    }
  }

  private async canPostDevotion(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isAdmin: true, isExecutive: true },
    });
    return can(user, 'postDevotion');
  }

  // 삭제는 soft delete — 목록·상세가 deletedAt으로 거른다.
  async removeQtShare(id: string, userId: string): Promise<void> {
    await this.assertMyQtShare(id, userId, 'delete');
    await this.prisma.post.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  // 수정·삭제 권한 검사 — 수정은 작성자만, 삭제는 작성자와 관리자 (기도제목과 같은 규칙, SCRUM-203).
  // 관리자는 남의 글을 고치지 않고 내리기만 한다. 없는 글과 남의 글을 구분한다 — 남의 글에
  // 404를 주면 앱에서 "글이 사라졌다"로 보여 잘못된 안내가 나간다.
  private async assertMyQtShare(
    id: string,
    userId: string,
    action: 'edit' | 'delete',
  ): Promise<void> {
    const post = await this.prisma.post.findFirst({
      where: { id, board: 'QT_SHARE', deletedAt: null },
      select: { authorId: true },
    });
    if (!post) throw new NotFoundException('게시글을 찾을 수 없습니다.');
    if (post.authorId === userId) return;
    if (action === 'edit') {
      throw new ForbiddenException('본인 글만 수정할 수 있습니다.');
    }
    if (!(await this.isAdminUser(userId))) {
      throw new ForbiddenException('내가 쓴 글만 수정·삭제할 수 있습니다.');
    }
  }

  // 셀 소식 목록 — 소식 날짜(eventDate) 최신순. 열람은 그 셀 셀원·관리자만 (2026-10-18 확정).
  async findCellNews(
    userId: string,
    cellId: string,
  ): Promise<CellNewsListItem[]> {
    await this.cellAccess.assertCanView(userId, cellId);
    const posts = await this.prisma.post.findMany({
      where: { board: 'CELL_NEWS', cellId, deletedAt: null },
      select: { id: true, title: true, eventDate: true, createdAt: true },
      orderBy: [{ eventDate: 'desc' }, { createdAt: 'desc' }],
    });

    return posts.map((post) => ({
      id: post.id,
      title: post.title ?? '',
      dateLabel: post.eventDate ? toDayLabel(post.eventDate) : '',
      createdAt: post.createdAt.toISOString(),
    }));
  }

  // 셀 소식 상세 — 댓글까지 같이 내려준다 (상세 화면이 한 번에 그린다).
  // board 조건을 넣는 이유는 큐티 상세와 같다 (다른 게시판 글 id로 부르면 없는 글 취급).
  async findCellNewsDetail(
    id: string,
    userId: string,
  ): Promise<CellNewsDetail> {
    const post = await this.prisma.post.findFirst({
      where: { id, board: 'CELL_NEWS', deletedAt: null },
      select: {
        id: true,
        cellId: true,
        title: true,
        content: true,
        eventDate: true,
        createdAt: true,
        authorId: true,
        author: { select: { name: true, avatarUrl: true } },
        images: {
          where: { kind: 'POST_CONTENT' },
          select: { url: true },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        },
        _count: { select: { likes: true } },
        likes: { where: myLikeFilter(userId), select: { id: true } },
        // 최상위 댓글만 받고 답글은 그 아래에 묶는다 (SCRUM-216 — 부서활동과 같은 1단계 답글).
        comments: {
          where: {
            deletedAt: null,
            parentId: null,
            author: visibleAuthorWhere(),
          },
          select: {
            id: true,
            content: true,
            createdAt: true,
            authorId: true,
            author: { select: { name: true, avatarUrl: true } },
            replies: {
              where: { deletedAt: null, author: visibleAuthorWhere() },
              select: {
                id: true,
                content: true,
                createdAt: true,
                authorId: true,
                author: { select: { name: true, avatarUrl: true } },
              },
              orderBy: { createdAt: 'asc' },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!post) throw new NotFoundException('게시글을 찾을 수 없습니다.');
    // 소식은 항상 셀에 속한다 — cellId가 비어 있는 비정상 글은 셀원 확인을 할 수 없어 없는 글 취급한다.
    if (!post.cellId) throw new NotFoundException('게시글을 찾을 수 없습니다.');
    await this.cellAccess.assertCanView(userId, post.cellId);

    const isAdmin = await this.isAdminUser(userId);

    return {
      id: post.id,
      // 소식은 항상 셀에 속한다 (작성 시 cellId 필수) — 스키마상 nullable이라 방어만 해둔다.
      cellId: post.cellId ?? '',
      title: post.title ?? '',
      content: post.content,
      dateLabel: post.eventDate ? toDayLabel(post.eventDate) : '',
      // 소식은 작성 시 eventDate가 필수라 실데이터에선 항상 있다 — 방어만 해둔다.
      eventDate: post.eventDate?.toISOString().slice(0, 10) ?? '',
      createdAt: post.createdAt.toISOString(),
      authorName: post.author.name,
      authorAvatarUrl: post.author.avatarUrl,
      imageUrls: post.images.map((image) => image.url),
      likeCount: post._count.likes,
      likedByMe: post.likes.length > 0,
      isMine: post.authorId === userId,
      comments: post.comments.map((comment) => ({
        ...toPostComment(comment, userId, isAdmin),
        replies: comment.replies.map((reply) =>
          toPostComment(reply, userId, isAdmin),
        ),
      })),
    };
  }

  // 부서활동 목록. 필터 칩에 쓸 팀 목록을 같이 내려준다 — 이 게시판은 게스트도 열람하는데
  // GET /teams는 로그인이 필요해서 앱이 팀 목록을 따로 받을 수 없다 (큐티나눔 월 목록과 같은 방식).
  async findTeamActivities(teamId?: string): Promise<TeamActivityListResponse> {
    // 필터 칩은 id·name만 쓰지만 계약 타입이 GET /teams와 같은 TeamSummary라
    // 아이콘·한 줄 소개도 같은 모양으로 채운다 (TeamsService.findAll과 동일).
    const rows = await this.prisma.team.findMany({
      where: { deletedAt: null, ...visibleGroupWhere() },
      select: { id: true, name: true, iconUrl: true, tagline: true },
      orderBy: { name: 'asc' },
    });
    // iconUrl에는 이미지 주소가 아니라 아이콘 이름이 들어간다 (TeamSummary 주석 참고).
    const teams = rows.map((team) => ({
      id: team.id,
      name: team.name,
      iconName: team.iconUrl,
      tagline: team.tagline,
    }));
    // 없는 팀(또는 지워진 팀)으로 걸러달라는 요청은 전체로 되돌린다 — 빈 화면이 나오면
    // 글이 없는 건지 팀이 잘못된 건지 앱에서 구분되지 않는다.
    const selectedTeamId = teams.some((team) => team.id === teamId)
      ? (teamId as string)
      : null;

    const posts = await this.prisma.post.findMany({
      where: {
        board: 'TEAM_ACTIVITY',
        deletedAt: null,
        author: visibleAuthorWhere(),
        ...(selectedTeamId ? { teamId: selectedTeamId } : {}),
      },
      select: {
        id: true,
        teamId: true,
        title: true,
        content: true,
        eventDate: true,
        createdAt: true,
        viewCount: true,
        team: { select: { name: true } },
        _count: {
          select: {
            reactions: true,
            // 카드의 댓글 수는 최상위 댓글만 센다 (시안: 댓글 3줄에 "댓글 2").
            comments: {
              where: {
                deletedAt: null,
                parentId: null,
                author: visibleAuthorWhere(),
              },
            },
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }],
    });

    const items: TeamActivityListItem[] = posts.map((post) => ({
      id: post.id,
      // 부서활동 글은 항상 팀에 속한다 — 스키마상 nullable이라 방어만 해둔다.
      teamId: post.teamId ?? '',
      teamName: post.team?.name ?? '',
      department: DEPARTMENT_KEY_BY_TEAM_NAME[post.team?.name ?? ''] ?? '',
      // 활동 날짜가 없는 글은 작성 시각으로 대신한다 (eventDate는 스키마상 선택값).
      dateLabel: toDateLabel(toActivityDate(post)),
      title: post.title ?? '',
      description: toDescription(post.content),
      createdAt: post.createdAt.toISOString(),
      viewCount: post.viewCount,
      commentCount: post._count.comments,
      likeCount: post._count.reactions,
    }));

    return { teams, selectedTeamId, items };
  }

  // 부서활동 상세 — 댓글·대댓글까지 같이 내려준다 (셀 소식 상세와 같은 방식).
  // 여는 순간 조회수가 1 오른다.
  async findTeamActivity(
    id: string,
    userId: string | undefined,
  ): Promise<TeamActivityDetail> {
    const post = await this.prisma.post.findFirst({
      where: { id, board: 'TEAM_ACTIVITY', deletedAt: null },
      select: {
        id: true,
        teamId: true,
        title: true,
        content: true,
        eventDate: true,
        coverImageUrl: true,
        createdAt: true,
        authorId: true,
        author: { select: { name: true, avatarUrl: true } },
        team: { select: { name: true } },
        files: true,
        // 작성 화면에서 올린 사진. 보낸 순서가 곧 캐러셀 순서다.
        images: {
          where: { kind: 'POST_CONTENT' },
          select: { url: true },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        },
        reactions: { select: { userId: true, emoji: true } },
        // 최상위 댓글만 받고 대댓글은 그 안에 담는다 — 깊이가 1단계뿐이라 평탄화해서
        // 앱이 다시 묶는 것보다 이 모양이 화면과 그대로 맞는다.
        comments: {
          where: {
            deletedAt: null,
            parentId: null,
            author: visibleAuthorWhere(),
          },
          select: {
            id: true,
            content: true,
            createdAt: true,
            authorId: true,
            author: { select: { name: true, avatarUrl: true } },
            replies: {
              where: { deletedAt: null, author: visibleAuthorWhere() },
              select: {
                id: true,
                content: true,
                createdAt: true,
                authorId: true,
                author: { select: { name: true, avatarUrl: true } },
              },
              orderBy: { createdAt: 'asc' },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!post) throw new NotFoundException('게시글을 찾을 수 없습니다.');

    // 조회수는 응답을 만든 뒤에 올린다 — 이 요청으로 본 1은 화면에 안 쓰이고(상세에
    // 조회수 표시가 없다) 목록으로 돌아갔을 때 반영된다.
    await this.prisma.post.update({
      where: { id },
      data: { viewCount: { increment: 1 } },
    });

    // ⋮(수정·삭제) 노출 기준 — findEditableTeamActivity와 같은 규칙을 미리 계산해 내린다.
    const canManage =
      userId !== undefined &&
      (post.authorId === userId ||
        (await this.isTeamManager(userId, post.teamId)));

    const isAdmin = userId ? await this.isAdminUser(userId) : false;

    return {
      id: post.id,
      teamId: post.teamId ?? '',
      teamName: post.team?.name ?? '',
      department: DEPARTMENT_KEY_BY_TEAM_NAME[post.team?.name ?? ''] ?? '',
      title: post.title ?? '',
      content: post.content,
      dateLabel: toDayLabel(toActivityDate(post)),
      eventDate: toDateValue(toActivityDate(post)),
      createdAt: post.createdAt.toISOString(),
      authorId: post.authorId,
      authorName: post.author.name,
      authorAvatarUrl: post.author.avatarUrl,
      coverImageUrl: post.coverImageUrl,
      imageUrls: post.images.map((image) => image.url),
      files: this.toPostFiles(post.files),
      likeCount: post.reactions.length,
      reactions: this.summarizeReactions(post.reactions, userId),
      isMine: post.authorId === userId,
      canManage,
      comments: post.comments.map((comment) => ({
        ...toPostComment(comment, userId, isAdmin),
        replies: comment.replies.map((reply) =>
          toPostComment(reply, userId, isAdmin),
        ),
      })),
    };
  }

  // DB의 files(Json)를 응답 모양으로 — 모양이 어긋난 항목은 버린다 (팀 게시판 toFiles와 같은 규칙).
  private toPostFiles(value: unknown): TeamActivityDetail['files'] {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => {
      const file = item as Partial<TeamActivityDetail['files'][number]> | null;
      return file &&
        typeof file.url === 'string' &&
        typeof file.name === 'string'
        ? [{ url: file.url, name: file.name, size: Number(file.size) || 0 }]
        : [];
    });
  }

  // 요청의 files를 DB에 넣을 모양으로 — DTO 인스턴스가 아니라 값만 담은 객체로 저장한다.
  private toPostFileRows(files: { url: string; name: string; size: number }[]) {
    return files.map((file) => ({
      url: file.url,
      name: file.name,
      size: file.size,
    }));
  }

  // 이모지별 집계 — 먼저 달린 이모지 순서를 유지한다.
  private summarizeReactions(
    rows: { userId: string; emoji: string }[],
    userId: string | undefined,
  ): PostReactionSummary[] {
    const counts = new Map<string, { count: number; reactedByMe: boolean }>();
    for (const row of rows) {
      const current = counts.get(row.emoji) ?? { count: 0, reactedByMe: false };
      counts.set(row.emoji, {
        count: current.count + 1,
        reactedByMe: current.reactedByMe || row.userId === userId,
      });
    }
    return [...counts.entries()].map(([emoji, value]) => ({ emoji, ...value }));
  }

  // 부서활동 글 이모지 반응 토글 — 이미 눌렀으면 취소, 아니면 추가. 로그인한 누구나 달 수 있다
  // (댓글·좋아요와 같은 기준). 바뀐 집계를 돌려줘서 앱이 다시 받지 않아도 된다.
  async toggleTeamActivityReaction(
    postId: string,
    userId: string,
    emoji: string,
  ): Promise<{ reactions: PostReactionSummary[] }> {
    const post = await this.prisma.post.findFirst({
      where: { id: postId, board: 'TEAM_ACTIVITY', deletedAt: null },
      select: { id: true },
    });
    if (!post) throw new NotFoundException('게시글을 찾을 수 없습니다.');

    const existing = await this.prisma.postReaction.findUnique({
      where: { postId_userId_emoji: { postId, userId, emoji } },
      select: { id: true },
    });
    if (existing) {
      await this.prisma.postReaction.delete({ where: { id: existing.id } });
    } else {
      await this.prisma.postReaction.create({
        data: { postId, userId, emoji },
      });
    }
    const rows = await this.prisma.postReaction.findMany({
      where: { postId },
      select: { userId: true, emoji: true },
      orderBy: { createdAt: 'asc' },
    });
    return { reactions: this.summarizeReactions(rows, userId) };
  }

  // 부서활동 글에 이모지를 누른 사람 목록 — 이모지를 꾹 누르면 뜨는 창이 쓴다 (SCRUM-319).
  // 글은 비로그인도 보지만 누가 눌렀는지는 성도 이름이 드러나서 로그인한 사람만 본다 (컨트롤러 가드).
  // 먼저 누른 순서. 심사 계정은 실제 성도에게 보이지 않는다.
  async findTeamActivityReactors(
    postId: string,
    viewerId: string,
  ): Promise<PostReactor[]> {
    const post = await this.prisma.post.findFirst({
      where: { id: postId, board: 'TEAM_ACTIVITY', deletedAt: null },
      select: { id: true },
    });
    if (!post) throw new NotFoundException('게시글을 찾을 수 없습니다.');

    const rows = await this.prisma.postReaction.findMany({
      where: { postId, user: visibleUserWhere() },
      select: {
        emoji: true,
        user: { select: { id: true, name: true, avatarUrl: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => ({
      userId: row.user.id,
      name: row.user.name,
      avatarUrl: row.user.avatarUrl,
      emoji: row.emoji,
      isMe: row.user.id === viewerId,
    }));
  }

  // 댓글 수정 — 작성자와 관리자만. 다른 글의 댓글 id를 보내도 안 걸리도록 postId를 같이 본다.
  async updateComment(
    postId: string,
    commentId: string,
    userId: string,
    content: string,
  ): Promise<PostComment> {
    const comment = await this.prisma.comment.findFirst({
      where: { id: commentId, postId, deletedAt: null },
      select: { authorId: true },
    });
    if (!comment) throw new NotFoundException('댓글을 찾을 수 없습니다.');
    const isAdmin = await this.isAdminUser(userId);
    if (comment.authorId !== userId && !isAdmin) {
      throw new ForbiddenException('내가 쓴 댓글만 수정할 수 있습니다.');
    }
    const updated = await this.prisma.comment.update({
      where: { id: commentId },
      data: { content: content.trim() },
      select: {
        id: true,
        content: true,
        createdAt: true,
        authorId: true,
        author: { select: { name: true, avatarUrl: true } },
      },
    });
    return toPostComment(updated, userId, isAdmin);
  }

  // 그 팀의 팀장이거나 관리자인지 — 상세의 canManage와 수정·삭제 권한 검증이 같이 쓴다.
  private async isTeamManager(
    userId: string,
    teamId: string | null,
  ): Promise<boolean> {
    const requester = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        isAdmin: true,
        teamMemberships: {
          where: { teamId: teamId ?? '', endedAt: null, role: 'LEADER' },
          select: { id: true },
        },
      },
    });
    return (
      requester?.isAdmin === true ||
      (requester?.teamMemberships.length ?? 0) > 0
    );
  }

  // 부서활동 작성 — 그 팀의 팀원 또는 관리자만 (셀 소식이 "그 셀 셀원만"인 것과 같은 기준,
  // README의 "부서 전용 게시판 권한 관리"). 사진은 파일이 아니라 POST /uploads가 돌려준
  // 주소로 받는다. 저장한 글을 상세 모양 그대로 돌려줘서 앱이 등록 직후 다시 받지 않아도 된다.
  async createTeamActivity(
    userId: string,
    dto: CreateTeamActivityDto,
  ): Promise<TeamActivityDetail> {
    const team = await this.prisma.team.findFirst({
      where: { id: dto.teamId, deletedAt: null },
      select: { id: true },
    });
    if (!team) throw new NotFoundException('존재하지 않는 부서입니다.');

    await this.assertCanPostToTeam(userId, dto.teamId);

    const post = await this.prisma.post.create({
      data: {
        board: 'TEAM_ACTIVITY',
        teamId: dto.teamId,
        authorId: userId,
        title: dto.title,
        content: dto.content,
        eventDate: new Date(dto.eventDate),
        files: this.toPostFileRows(dto.files ?? []),
        // 보낸 순서가 곧 상세 캐러셀 순서다.
        images: {
          create: (dto.imageUrls ?? []).map((url, index) => ({
            url,
            kind: 'POST_CONTENT' as const,
            uploadedById: userId,
            takenOn: new Date(dto.eventDate),
            sortOrder: index,
          })),
        },
      },
      select: { id: true },
    });

    return this.findTeamActivity(post.id, userId);
  }

  // 작성 권한: 관리자거나 그 팀의 진행 중 멤버십이 있어야 한다 (assertCanPostToCell과 같은 모양).
  private async assertCanPostToTeam(userId: string, teamId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        isAdmin: true,
        teamMemberships: {
          where: { teamId, endedAt: null },
          select: { id: true },
        },
      },
    });
    const isTeamMember = (user?.teamMemberships.length ?? 0) > 0;
    if (!user?.isAdmin && !isTeamMember) {
      throw new ForbiddenException('이 부서의 팀원만 글을 쓸 수 있습니다.');
    }
  }

  // 부서활동 수정 — 작성자·그 팀 팀장·관리자 (삭제와 같은 기준). imageUrls를 보내면
  // 사진 전체 교체 (updateCellNews와 같은 방식 — 글쓰기 화면이 최종 목록을 통째로 보낸다).
  async updateTeamActivity(
    id: string,
    userId: string,
    dto: UpdateTeamActivityDto,
  ): Promise<TeamActivityDetail> {
    const post = await this.findEditableTeamActivity(id, userId);

    await this.prisma.$transaction(async (tx) => {
      await tx.post.update({
        where: { id },
        data: {
          ...(dto.title !== undefined && { title: dto.title }),
          ...(dto.content !== undefined && { content: dto.content }),
          ...(dto.eventDate !== undefined && {
            eventDate: new Date(dto.eventDate),
          }),
          ...(dto.files !== undefined && {
            files: this.toPostFileRows(dto.files),
          }),
        },
      });
      if (dto.imageUrls !== undefined) {
        await tx.image.deleteMany({
          where: { postId: id, kind: 'POST_CONTENT' },
        });
        const takenOn = new Date(dto.eventDate ?? post.eventDate ?? new Date());
        await tx.image.createMany({
          data: dto.imageUrls.map((url, index) => ({
            url,
            kind: 'POST_CONTENT' as const,
            postId: id,
            uploadedById: userId,
            takenOn,
            sortOrder: index,
          })),
        });
      }
    });

    return this.findTeamActivity(id, userId);
  }

  // 부서활동 삭제 (soft) — 작성자 본인, 그 팀의 팀장, 관리자만 (2026-10-02 확정,
  // 셀 소식의 "작성자·셀장·관리자"와 같은 기준 — 팀장 "게시판 관리" 메뉴가 이 권한을 쓴다).
  async removeTeamActivity(id: string, userId: string): Promise<void> {
    await this.findEditableTeamActivity(id, userId);
    await this.prisma.post.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  // 수정·삭제 공통 권한: 작성자 본인, 그 팀의 팀장, 관리자 (findEditableCellNews와 같은 모양).
  private async findEditableTeamActivity(id: string, userId: string) {
    const post = await this.prisma.post.findFirst({
      where: { id, board: 'TEAM_ACTIVITY', deletedAt: null },
      select: { id: true, teamId: true, authorId: true, eventDate: true },
    });
    if (!post) throw new NotFoundException('게시글을 찾을 수 없습니다.');

    if (
      post.authorId !== userId &&
      !(await this.isTeamManager(userId, post.teamId))
    ) {
      throw new ForbiddenException('수정·삭제 권한이 없습니다.');
    }
    return post;
  }

  // 셀 소식 작성 — 그 셀의 셀원(셀장 포함) 또는 관리자만 (2026-08-26 확정, cellDetail.ts
  // canPostToCell과 같은 규칙을 서버가 강제한다).
  async createCellNews(
    userId: string,
    dto: CreateCellNewsDto,
  ): Promise<CellNewsDetail> {
    const cell = await this.prisma.cell.findFirst({
      where: { id: dto.cellId, deletedAt: null },
      select: { id: true },
    });
    if (!cell) throw new NotFoundException('존재하지 않는 셀입니다.');

    await this.assertCanPostToCell(userId, dto.cellId);

    const post = await this.prisma.post.create({
      data: {
        board: 'CELL_NEWS',
        cellId: dto.cellId,
        authorId: userId,
        title: dto.title,
        content: dto.content,
        eventDate: new Date(dto.eventDate),
        // 본문 사진 — takenOn을 소식 날짜로 둬서 갤러리 월 그룹이 소식 날짜를 따라간다
        images: {
          create: (dto.imageUrls ?? []).map((url, index) => ({
            url,
            kind: 'POST_CONTENT' as const,
            uploadedById: userId,
            takenOn: new Date(dto.eventDate),
            sortOrder: index,
          })),
        },
      },
      select: { id: true },
    });
    return this.findCellNewsDetail(post.id, userId);
  }

  // 셀 소식 수정 — 권한은 삭제와 동일(작성자·셀장/부셀장·관리자). imageUrls를 보내면
  // 본문 사진을 통째로 교체한다 (남길 사진도 목록에 포함해서 보내는 계약).
  async updateCellNews(
    id: string,
    userId: string,
    dto: UpdateCellNewsDto,
  ): Promise<CellNewsDetail> {
    const post = await this.findEditableCellNews(id, userId);

    await this.prisma.$transaction(async (tx) => {
      await tx.post.update({
        where: { id },
        data: {
          ...(dto.title !== undefined && { title: dto.title }),
          ...(dto.content !== undefined && { content: dto.content }),
          ...(dto.eventDate !== undefined && {
            eventDate: new Date(dto.eventDate),
          }),
        },
      });
      if (dto.imageUrls !== undefined) {
        await tx.image.deleteMany({
          where: { postId: id, kind: 'POST_CONTENT' },
        });
        const takenOn = new Date(dto.eventDate ?? post.eventDate ?? new Date());
        await tx.image.createMany({
          data: dto.imageUrls.map((url, index) => ({
            url,
            kind: 'POST_CONTENT' as const,
            postId: id,
            uploadedById: userId,
            takenOn,
            sortOrder: index,
          })),
        });
      }
    });

    return this.findCellNewsDetail(id, userId);
  }

  // 셀 소식 삭제 (soft) — 작성자 본인, 그 셀의 셀장/부셀장, 관리자만.
  async deleteCellNews(id: string, userId: string): Promise<{ id: string }> {
    await this.findEditableCellNews(id, userId);
    await this.prisma.post.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    return { id };
  }

  // 수정·삭제 공통 권한: 작성자 본인, 그 셀의 셀장/부셀장, 관리자.
  private async findEditableCellNews(id: string, userId: string) {
    const post = await this.prisma.post.findFirst({
      where: { id, board: 'CELL_NEWS', deletedAt: null },
      select: { id: true, cellId: true, authorId: true, eventDate: true },
    });
    if (!post) throw new NotFoundException('게시글을 찾을 수 없습니다.');

    if (post.authorId !== userId) {
      const requester = await this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          isAdmin: true,
          cellMemberships: {
            where: {
              cellId: post.cellId ?? '',
              endedAt: null,
              role: { in: ['LEADER', 'SUB_LEADER'] },
            },
            select: { id: true },
          },
        },
      });
      const isCellLeader = (requester?.cellMemberships.length ?? 0) > 0;
      if (!requester?.isAdmin && !isCellLeader) {
        throw new ForbiddenException('수정·삭제 권한이 없습니다.');
      }
    }
    return post;
  }

  // 댓글 작성 — 게시판 공용 (Comment 테이블). 로그인한 사용자면 누구나 달 수 있다.
  // parentId를 주면 그 댓글의 대댓글이 된다.
  async addComment(
    postId: string,
    userId: string,
    content: string,
    parentId?: string,
  ): Promise<PostComment> {
    // 알림에 쓸 글 정보까지 같이 확인한다 (assertPostExists와 같은 존재 검증).
    const post = await this.prisma.post.findFirst({
      where: { id: postId, deletedAt: null },
      select: { authorId: true, board: true, title: true, cellId: true },
    });
    if (!post) throw new NotFoundException('게시글을 찾을 수 없습니다.');
    if (parentId) await this.assertCanReplyTo(parentId, postId);

    const comment = await this.prisma.comment.create({
      data: { postId, authorId: userId, content, parentId },
      select: {
        id: true,
        content: true,
        createdAt: true,
        authorId: true,
        author: { select: { name: true, avatarUrl: true } },
      },
    });

    // 알림을 누르면 그 댓글을 짚어 보여준다 (SCRUM-215) — 앱이 commentId로 스크롤·강조한다.
    const linkUrl = toPostLinkUrl(post.board, postId, post.cellId);
    // 글 작성자 알림 — 내 글에 내가 단 댓글은 제외.
    if (post.authorId !== userId) {
      await this.notifications.notify([post.authorId], {
        type: 'COMMENT',
        title: '댓글',
        body: post.title
          ? `${comment.author.name}님이 "${post.title}"에 댓글을 남겼어요.`
          : `${comment.author.name}님이 회원님의 글에 댓글을 남겼어요.`,
        linkUrl,
        commentId: comment.id,
      });
    }
    // 답글이면 원댓글 작성자에게도 알린다 (SCRUM-216) — 나 자신·위에서 이미 알린 글 작성자는 빼고.
    if (parentId) {
      const parent = await this.prisma.comment.findUnique({
        where: { id: parentId },
        select: { authorId: true },
      });
      if (
        parent &&
        parent.authorId !== userId &&
        parent.authorId !== post.authorId
      ) {
        await this.notifications.notify([parent.authorId], {
          type: 'COMMENT',
          title: '답글',
          body: `${comment.author.name}님이 회원님의 댓글에 답글을 남겼어요.`,
          linkUrl,
          commentId: comment.id,
        });
      }
    }

    return toPostComment(comment, userId);
  }

  // 댓글 삭제 — 내 댓글만. 글처럼 soft delete다 (대댓글이 달려 있으면 행을 지울 수 없다).
  async removeComment(commentId: string, userId: string): Promise<void> {
    const comment = await this.prisma.comment.findFirst({
      where: { id: commentId, deletedAt: null },
      select: { authorId: true },
    });
    if (!comment) throw new NotFoundException('댓글을 찾을 수 없습니다.');
    // 관리자는 운영을 위해 남의 댓글도 지울 수 있다.
    if (comment.authorId !== userId && !(await this.isAdminUser(userId))) {
      throw new ForbiddenException('내가 쓴 댓글만 삭제할 수 있습니다.');
    }
    await this.prisma.comment.update({
      where: { id: commentId },
      data: { deletedAt: new Date() },
    });
  }

  // 대댓글은 1단계까지만 (스키마 주석의 "1단계 깊이만 (앱 검증)"을 서버가 강제한다).
  // 부모가 다른 글의 댓글이면 남의 글 댓글에 답글이 붙으므로 같이 막는다.
  private async assertCanReplyTo(
    parentId: string,
    postId: string,
  ): Promise<void> {
    const parent = await this.prisma.comment.findFirst({
      where: { id: parentId, deletedAt: null },
      select: { postId: true, parentId: true },
    });
    if (!parent || parent.postId !== postId) {
      throw new NotFoundException('댓글을 찾을 수 없습니다.');
    }
    if (parent.parentId) {
      throw new BadRequestException('대댓글에는 답글을 달 수 없습니다.');
    }
  }

  // 소식 작성 권한: 관리자거나 그 셀의 진행 중 멤버십이 있어야 한다.
  private async assertCanPostToCell(userId: string, cellId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        isAdmin: true,
        cellMemberships: {
          where: { cellId, endedAt: null },
          select: { id: true },
        },
      },
    });
    const isCellMember = (user?.cellMemberships.length ?? 0) > 0;
    if (!user?.isAdmin && !isCellMember) {
      throw new ForbiddenException('이 셀의 셀원만 소식을 작성할 수 있습니다.');
    }
  }

  // 좋아요는 게시판과 무관하게 Post에 붙으므로 큐티 전용이 아니다 — 기도제목·부서활동도 이걸 쓴다.
  // 같은 요청이 두 번 와도 결과가 같게 만든다(네트워크 재시도 대비): 이미 누른 상태면 그대로 둔다.
  async like(postId: string, userId: string): Promise<void> {
    await this.assertPostExists(postId);
    await this.prisma.postLike.upsert({
      where: { postId_userId: { postId, userId } },
      update: {},
      create: { postId, userId },
    });
  }

  // 누르지 않은 글의 좋아요를 취소해도 에러로 보지 않는다(위와 같은 이유).
  async unlike(postId: string, userId: string): Promise<void> {
    await this.assertPostExists(postId);
    await this.prisma.postLike.deleteMany({ where: { postId, userId } });
  }

  // 삭제된 글은 없는 것으로 취급한다 — 목록에서 빠진 글에 좋아요가 붙지 않게.
  private async assertPostExists(postId: string): Promise<void> {
    const post = await this.prisma.post.findFirst({
      where: { id: postId, deletedAt: null },
      select: { id: true },
    });
    if (!post) throw new NotFoundException('게시글을 찾을 수 없습니다.');
  }

  // 월 목록은 전체 글의 날짜에서 뽑아야 해서 본문 없이 날짜만 따로 조회한다.
}
