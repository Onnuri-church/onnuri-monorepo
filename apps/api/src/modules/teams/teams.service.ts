import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TeamDetailResponse, TeamRole, TeamSummary } from '@onnuri/shared';

import type { Prisma } from '../../../generated/prisma';
import { groupScopeWhere } from '../../common/review/review-scope';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTeamDto } from './dto/create-team.dto';
import { UpdateTeamDto } from './dto/update-team.dto';

// 팀원 정렬: 팀장 → 팀원(이름순). 화면(상세 미리보기·팀원 리스트)이 이 순서를 그대로 그린다.
const ROLE_ORDER: Record<TeamRole, number> = { LEADER: 0, MEMBER: 1 };

@Injectable()
export class TeamsService {
  constructor(private readonly prisma: PrismaService) {}

  // 프로필 설정의 소속 팀 선택지 + 팀스토리 목록. 선택지 쪽은 id·name만 읽는다.
  async findAll(): Promise<TeamSummary[]> {
    const teams = await this.prisma.team.findMany({
      where: { deletedAt: null, ...groupScopeWhere() },
      select: {
        id: true,
        name: true,
        iconUrl: true,
        tagline: true,
        kind: true,
      },
      orderBy: { name: 'asc' },
    });

    // iconUrl에는 이미지 주소가 아니라 아이콘 이름이 들어간다 (TeamSummary 주석 참고).
    return teams.map((team) => ({
      id: team.id,
      name: team.name,
      iconName: team.iconUrl,
      tagline: team.tagline,
      kind: team.kind,
    }));
  }

  // 팀스토리 상세와 팀원 리스트가 같이 쓴다. 사진은 갤러리 조회가 따로 내려준다.
  async findOne(id: string): Promise<TeamDetailResponse | null> {
    const team = await this.prisma.team.findFirst({
      where: { id, deletedAt: null, ...groupScopeWhere() },
      select: {
        id: true,
        name: true,
        iconUrl: true,
        tagline: true,
        description: true,
        coverImageUrl: true,
        canUploadBulletin: true,
        canManageBanner: true,
        kind: true,
        memberships: {
          where: { endedAt: null },
          select: {
            role: true,
            user: { select: { id: true, name: true, avatarUrl: true } },
          },
        },
      },
    });
    if (!team) return null;

    const members = team.memberships
      .map((m) => ({
        id: m.user.id,
        name: m.user.name,
        avatarUrl: m.user.avatarUrl,
        role: m.role,
      }))
      .sort(
        (a, b) =>
          ROLE_ORDER[a.role] - ROLE_ORDER[b.role] ||
          a.name.localeCompare(b.name, 'ko'),
      );

    return {
      id: team.id,
      name: team.name,
      iconName: team.iconUrl,
      tagline: team.tagline,
      description: team.description,
      coverImageUrl: team.coverImageUrl,
      canUploadBulletin: team.canUploadBulletin,
      canManageBanner: team.canManageBanner,
      kind: team.kind,
      members,
    };
  }

  // 팀 생성 (관리자 전용) — 팀장 지정은 LEADER 멤버십 한 줄로 표현한다.
  async create(dto: CreateTeamDto): Promise<{ id: string }> {
    await this.assertUsersExist(dto.leaderIds);
    const team = await this.prisma.$transaction(async (tx) => {
      await this.claimName(tx, dto.name);
      const created = await tx.team.create({
        data: {
          name: dto.name,
          // iconUrl 컬럼에 아이콘 이름을 넣는다 (목록 조회의 매핑 주석 참고).
          iconUrl: dto.iconName ?? null,
          tagline: dto.tagline ?? null,
          description: dto.description ?? null,
          coverImageUrl: dto.coverImageUrl ?? null,
          canUploadBulletin: dto.canUploadBulletin ?? false,
          canManageBanner: dto.canManageBanner ?? false,
          kind: dto.kind ?? 'MINISTRY',
        },
        select: { id: true },
      });
      await this.setLeaders(tx, created.id, dto.leaderIds);
      return created;
    });
    return team;
  }

  // 보낸 필드만 반영한다. 팀장 목록(leaderIds)을 보내면 그 목록이 팀장 전체가 되고,
  // 목록에서 빠진 기존 팀장은 팀원으로 내려온다 (팀에서 빠지진 않는다).
  async update(id: string, dto: UpdateTeamDto): Promise<{ id: string }> {
    await this.assertTeamExists(id);
    if (dto.leaderIds) await this.assertUsersExist(dto.leaderIds);

    await this.prisma.$transaction(async (tx) => {
      if (dto.name !== undefined) await this.claimName(tx, dto.name, id);
      await tx.team.update({
        where: { id },
        data: {
          ...(dto.name !== undefined && { name: dto.name }),
          ...(dto.iconName !== undefined && { iconUrl: dto.iconName }),
          ...(dto.tagline !== undefined && { tagline: dto.tagline }),
          ...(dto.description !== undefined && {
            description: dto.description,
          }),
          ...(dto.coverImageUrl !== undefined && {
            coverImageUrl: dto.coverImageUrl,
          }),
          ...(dto.canUploadBulletin !== undefined && {
            canUploadBulletin: dto.canUploadBulletin,
          }),
          ...(dto.canManageBanner !== undefined && {
            canManageBanner: dto.canManageBanner,
          }),
          ...(dto.kind !== undefined && { kind: dto.kind }),
        },
      });
      if (dto.leaderIds) await this.setLeaders(tx, id, dto.leaderIds);
    });
    return { id };
  }

  // soft delete — 기록은 보존하고 목록에서만 감춘다 (2026-09-08 확정). 소속은 같이 종료한다.
  async softDelete(id: string): Promise<{ id: string }> {
    await this.assertTeamExists(id);
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.team.update({ where: { id }, data: { deletedAt: now } }),
      this.prisma.teamMembership.updateMany({
        where: { teamId: id, endedAt: null },
        data: { endedAt: now },
      }),
    ]);
    return { id };
  }

  // 팀장은 여러 명일 수 있다 — 목록에 없는 기존 팀장은 팀원으로 내리고, 목록의 사람은 팀장으로 올린다
  // (팀 소속이 없던 사람은 새로 넣는다).
  // 여러 팀에 소속될 수 있어 다른 팀 소속은 건드리지 않는다 — 이 팀 소속만 바꾼다.
  private async setLeaders(
    tx: Prisma.TransactionClient,
    teamId: string,
    leaderIds: string[],
  ) {
    await tx.teamMembership.updateMany({
      where: {
        teamId,
        endedAt: null,
        role: 'LEADER',
        userId: { notIn: leaderIds },
      },
      data: { role: 'MEMBER' },
    });

    for (const leaderId of leaderIds) {
      const mine = await tx.teamMembership.findFirst({
        where: { userId: leaderId, teamId, endedAt: null },
        select: { id: true },
      });
      if (mine) {
        await tx.teamMembership.update({
          where: { id: mine.id },
          data: { role: 'LEADER' },
        });
        continue;
      }
      await tx.teamMembership.create({
        data: {
          teamId,
          userId: leaderId,
          role: 'LEADER',
          startedAt: new Date(),
        },
      });
    }
  }

  // 팀 이름은 DB에서 유일해야 하는데(name @unique), 삭제한 팀도 기록 보존을 위해 줄이 남아
  // 이름을 계속 쥐고 있다. 그래서 삭제한 팀과 같은 이름으로 만들거나 바꾸면 DB가 거절해
  // 이유 없는 500이 났다 (SCRUM-324). 쓰려는 이름을 삭제된 팀이 쥐고 있으면 그 팀 이름 뒤에
  // 표시를 붙여 자리를 비우고, 살아 있는 다른 팀이 쓰고 있으면 이유를 알려 준다.
  // exceptId는 이름을 바꾸는 팀 자신 — 같은 이름으로 다시 저장하는 것은 중복이 아니다.
  private async claimName(
    tx: Prisma.TransactionClient,
    name: string,
    exceptId?: string,
  ) {
    const holder = await tx.team.findUnique({
      where: { name },
      select: { id: true, deletedAt: true },
    });
    if (!holder || holder.id === exceptId) return;
    if (holder.deletedAt === null) {
      throw new BadRequestException('같은 이름의 팀이 이미 있습니다.');
    }
    await tx.team.update({
      where: { id: holder.id },
      data: { name: `${name} (삭제됨·${holder.id.slice(-6)})` },
    });
  }

  private async assertTeamExists(id: string) {
    const team = await this.prisma.team.findFirst({
      where: { id, deletedAt: null, ...groupScopeWhere() },
      select: { id: true },
    });
    if (!team) throw new NotFoundException('존재하지 않는 팀입니다.');
  }

  private async assertUsersExist(userIds: string[]) {
    const count = await this.prisma.user.count({
      where: { id: { in: userIds } },
    });
    if (count !== new Set(userIds).size) {
      throw new BadRequestException('존재하지 않는 유저입니다.');
    }
  }
}
