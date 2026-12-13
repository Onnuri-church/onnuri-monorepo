import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/modules/prisma/prisma.service';
import { DEV_LOGIN_HEADER } from './dev-login';

// 테스트 데이터 식별용 접두사/도메인 — 시작/종료 시 이 값들로 만든 행을 정리한다.
// 개발용 로그인은 test/setup-e2e.ts가 AUTH_DEV_LOGIN을 켜준다.
const EMAIL_DOMAIN = 'users-e2e.test';
const USER_EMAIL = `profile@${EMAIL_DOMAIN}`;
const FIXTURE_PREFIX = 'users-e2e-';

interface CellSummaryBody {
  id: string;
  name: string;
}

interface UserBody {
  id: string;
  birthDate: string | null;
  gender: string | null;
  phone: string | null;
  profileCompleted: boolean;
}

describe('Users (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  let userId: string;
  let accessToken: string;
  let cellAId: string;
  let cellBId: string;
  let teamAId: string;

  // 픽스처 셀의 createdById가 테스트 유저를 참조하므로(관계가 restrict) 셀부터 지운다.
  const cleanup = async () => {
    await prisma.cell.deleteMany({
      where: { name: { startsWith: FIXTURE_PREFIX } },
    });
    await prisma.team.deleteMany({
      where: { name: { startsWith: FIXTURE_PREFIX } },
    });
    await prisma.user.deleteMany({
      where: { email: { endsWith: `@${EMAIL_DOMAIN}` } },
    });
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();

    prisma = app.get(PrismaService);
    await cleanup();

    const login = await request(app.getHttpServer())
      .post('/auth/login/dev')
      .set(DEV_LOGIN_HEADER)
      .send({ email: USER_EMAIL })
      .expect(201);
    const loginBody = login.body as {
      accessToken: string;
      user: { id: string };
    };
    accessToken = loginBody.accessToken;
    userId = loginBody.user.id;

    // 소속 선택지 픽스처. 만료된 셀은 목록에서 빠져야 하므로 하나 섞어둔다.
    const future = new Date();
    future.setFullYear(future.getFullYear() + 1);
    const past = new Date('2020-01-01');
    const cellA = await prisma.cell.create({
      data: {
        name: `${FIXTURE_PREFIX}셀A`,
        startedAt: past,
        expiresAt: future,
        createdById: userId,
      },
    });
    const cellB = await prisma.cell.create({
      data: {
        name: `${FIXTURE_PREFIX}셀B`,
        startedAt: past,
        expiresAt: future,
        createdById: userId,
      },
    });
    await prisma.cell.create({
      data: {
        name: `${FIXTURE_PREFIX}만료셀`,
        startedAt: past,
        expiresAt: past,
        createdById: userId,
      },
    });
    const teamA = await prisma.team.create({
      data: { name: `${FIXTURE_PREFIX}팀A` },
    });
    cellAId = cellA.id;
    cellBId = cellB.id;
    teamAId = teamA.id;
  });

  afterAll(async () => {
    await cleanup();
    await app.close();
  });

  const validBody = () => ({
    birthDate: '2000-03-10',
    gender: 'MALE',
    phone: '01012345678',
    cellId: cellAId,
    teamIds: [teamAId],
  });

  describe('소속 선택지 목록', () => {
    // 셀 이름이 보통 셀장 이름이라 셀 목록은 로그인해야 받는다. 팀 목록은 게스트도 받는다 (OptionalJwtAuthGuard).
    it('GET /cells는 토큰 없이 401', () =>
      request(app.getHttpServer()).get('/cells').expect(401));

    it('GET /teams는 토큰 없이도 목록을 준다', async () => {
      const res = await request(app.getHttpServer()).get('/teams').expect(200);
      expect(Array.isArray(res.body)).toBe(true);
    });

    it('GET /cells는 삭제·만료되지 않은 셀만 준다', async () => {
      const res = await request(app.getHttpServer())
        .get('/cells')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      const names = (res.body as CellSummaryBody[]).map((cell) => cell.name);
      expect(names).toContain(`${FIXTURE_PREFIX}셀A`);
      expect(names).not.toContain(`${FIXTURE_PREFIX}만료셀`);
    });

    it('GET /teams는 팀 목록을 준다', async () => {
      const res = await request(app.getHttpServer())
        .get('/teams')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      const names = (res.body as CellSummaryBody[]).map((team) => team.name);
      expect(names).toContain(`${FIXTURE_PREFIX}팀A`);
    });
  });

  describe('개인정보 동의 (PATCH /users/me/consent)', () => {
    const consent = (body: Record<string, unknown>) =>
      request(app.getHttpServer())
        .patch('/users/me/consent')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(body);

    it('동의 전에는 privacyConsented·sensitiveConsented가 false다', async () => {
      const res = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      const body = res.body as UserBody & {
        privacyConsented: boolean;
        sensitiveConsented: boolean;
      };
      expect(body.privacyConsented).toBe(false);
      expect(body.sensitiveConsented).toBe(false);
    });

    it('토큰 없이 401', () =>
      request(app.getHttpServer())
        .patch('/users/me/consent')
        .send({ privacy: true })
        .expect(401));

    it('필수 동의를 false로 보내면 400 (철회는 회원탈퇴로)', () =>
      consent({ privacy: false }).expect(400));

    it('필수·민감정보 동의를 저장한다', async () => {
      const res = await consent({ privacy: true, sensitive: true }).expect(200);
      const body = res.body as {
        privacyConsented: boolean;
        sensitiveConsented: boolean;
      };
      expect(body.privacyConsented).toBe(true);
      expect(body.sensitiveConsented).toBe(true);
      const row = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
      });
      expect(row.privacyConsentAt).not.toBeNull();
      expect(row.privacyConsentVersion).not.toBeNull();
    });

    it('민감정보 동의만 철회할 수 있고 필수 동의는 남는다', async () => {
      const res = await consent({ sensitive: false }).expect(200);
      const body = res.body as {
        privacyConsented: boolean;
        sensitiveConsented: boolean;
      };
      expect(body.privacyConsented).toBe(true);
      expect(body.sensitiveConsented).toBe(false);
    });

    it('동의하지 않고 나가면 막 가입한 계정은 지워진다 (SCRUM-183)', async () => {
      const login = await request(app.getHttpServer())
        .post('/auth/login/dev')
        .set(DEV_LOGIN_HEADER)
        .send({ email: `decline@${EMAIL_DOMAIN}` })
        .expect(201);
      const body = login.body as { accessToken: string; user: { id: string } };
      const res = await request(app.getHttpServer())
        .post('/users/me/consent/decline')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .expect(200);
      expect((res.body as { deleted: boolean }).deleted).toBe(true);
      expect(
        await prisma.user.findUnique({ where: { id: body.user.id } }),
      ).toBeNull();
    });

    it('이미 동의한 회원은 나가기를 눌러도 지워지지 않는다', async () => {
      const res = await request(app.getHttpServer())
        .post('/users/me/consent/decline')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      expect((res.body as { deleted: boolean }).deleted).toBe(false);
      expect(
        await prisma.user.findUnique({ where: { id: userId } }),
      ).not.toBeNull();
    });
  });

  describe('프로필 등록 (PATCH /users/me)', () => {
    it('등록 전에는 profileCompleted가 false다 (온보딩 분기 기준)', async () => {
      const res = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect((res.body as UserBody).profileCompleted).toBe(false);
    });

    it('토큰 없이 401', () =>
      request(app.getHttpServer())
        .patch('/users/me')
        .send(validBody())
        .expect(401));

    it('전화번호 형식이 틀리면 400', () =>
      request(app.getHttpServer())
        .patch('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ ...validBody(), phone: '012-3456-7890' })
        .expect(400));

    it('존재하지 않는 날짜(2월 31일)면 400', () =>
      request(app.getHttpServer())
        .patch('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ ...validBody(), birthDate: '2000-02-31' })
        .expect(400));

    it('cellId 필드가 아예 빠지면 400 (없음은 null로 보내는 계약)', () =>
      request(app.getHttpServer())
        .patch('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ ...validBody(), cellId: undefined })
        .expect(400));

    it('만 14세 미만이면 400 (가입 불가)', () => {
      const tenYearsAgo = new Date();
      tenYearsAgo.setFullYear(tenYearsAgo.getFullYear() - 10);
      return request(app.getHttpServer())
        .patch('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          ...validBody(),
          birthDate: tenYearsAgo.toISOString().slice(0, 10),
        })
        .expect(400);
    });

    it('존재하지 않는 셀이면 400', () =>
      request(app.getHttpServer())
        .patch('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ ...validBody(), cellId: 'no-such-cell' })
        .expect(400));

    it('프로필을 저장하고 셀/팀 멤버십을 만든다', async () => {
      const res = await request(app.getHttpServer())
        .patch('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(validBody())
        .expect(200);

      const body = res.body as UserBody;
      expect(body.birthDate).toBe('2000-03-10');
      expect(body.gender).toBe('MALE');
      expect(body.phone).toBe('01012345678');
      expect(body.profileCompleted).toBe(true);

      const cellMemberships = await prisma.cellMembership.findMany({
        where: { userId },
      });
      expect(cellMemberships).toHaveLength(1);
      expect(cellMemberships[0]).toMatchObject({
        cellId: cellAId,
        endedAt: null,
      });

      const teamMemberships = await prisma.teamMembership.findMany({
        where: { userId },
      });
      expect(teamMemberships).toHaveLength(1);
      expect(teamMemberships[0]).toMatchObject({
        teamId: teamAId,
        endedAt: null,
      });
    });

    it('같은 소속으로 다시 저장하면 멤버십 행이 늘지 않는다', async () => {
      await request(app.getHttpServer())
        .patch('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(validBody())
        .expect(200);

      const cellMemberships = await prisma.cellMembership.findMany({
        where: { userId },
      });
      expect(cellMemberships).toHaveLength(1);
    });

    it('셀을 바꾸면 이전 멤버십은 종료 처리되고 새 행이 생긴다 (이력 보존)', async () => {
      await request(app.getHttpServer())
        .patch('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ ...validBody(), cellId: cellBId })
        .expect(200);

      const memberships = await prisma.cellMembership.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      });
      expect(memberships).toHaveLength(2);
      expect(memberships[0].cellId).toBe(cellAId);
      expect(memberships[0].endedAt).not.toBeNull();
      expect(memberships[1]).toMatchObject({ cellId: cellBId, endedAt: null });
    });

    it('없음(null)으로 바꾸면 현재 멤버십만 종료된다', async () => {
      await request(app.getHttpServer())
        .patch('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ ...validBody(), cellId: null, teamIds: [] })
        .expect(200);

      const activeCell = await prisma.cellMembership.findFirst({
        where: { userId, endedAt: null },
      });
      const activeTeam = await prisma.teamMembership.findFirst({
        where: { userId, endedAt: null },
      });
      expect(activeCell).toBeNull();
      expect(activeTeam).toBeNull();
    });
  });
  // 가입 코드 (SCRUM-263) — 운영처럼 코드가 설정된 서버를 흉내 낸다. 설정값은 앱이 뜰 때 읽히므로
  // 이 묶음에서만 ConfigService.get을 가로채 코드를 준다.
  describe('가입 코드 (PATCH /users/me)', () => {
    const JOIN_CODE = 'Onnuri-2026';
    let newcomerToken: string;
    let getSpy: jest.SpyInstance;

    beforeAll(async () => {
      const config = app.get(ConfigService);
      const original = config.get.bind(config) as (
        ...args: unknown[]
      ) => unknown;
      getSpy = jest
        .spyOn(config, 'get')
        .mockImplementation((...args: unknown[]) =>
          args[0] === 'auth.joinCode' ? JOIN_CODE : original(...args),
        );

      const login = await request(app.getHttpServer())
        .post('/auth/login/dev')
        .set(DEV_LOGIN_HEADER)
        .send({ email: `newcomer@${EMAIL_DOMAIN}` })
        .expect(201);
      newcomerToken = (login.body as { accessToken: string }).accessToken;
    });

    afterAll(() => getSpy.mockRestore());

    const patchMe = (body: object) =>
      request(app.getHttpServer())
        .patch('/users/me')
        .set('Authorization', `Bearer ${newcomerToken}`)
        .send(body);

    it('코드 없이 처음 등록하면 400이고 가입되지 않는다', async () => {
      await patchMe(validBody()).expect(400);
      await patchMe({ ...validBody(), joinCode: 'wrong-code' }).expect(400);

      const me = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${newcomerToken}`)
        .expect(200);
      expect((me.body as UserBody).profileCompleted).toBe(false);
      // 셀·팀에도 들어가지 않았다.
      expect((me.body as { cell: unknown }).cell).toBeNull();
    });

    it('코드가 맞으면 가입되고 이름도 저장된다 (대소문자·공백은 봐준다)', async () => {
      const res = await patchMe({
        ...validBody(),
        joinCode: '  onnuri-2026 ',
        name: ' 김새신 ',
      }).expect(200);
      const body = res.body as UserBody & { name: string };
      expect(body.profileCompleted).toBe(true);
      expect(body.name).toBe('김새신');
    });

    it('이미 가입한 사람의 수정에는 코드를 묻지 않고, 이름을 안 보내면 그대로 둔다', async () => {
      const res = await patchMe({
        ...validBody(),
        phone: '01099998888',
      }).expect(200);
      const body = res.body as UserBody & { name: string };
      expect(body.phone).toBe('01099998888');
      expect(body.name).toBe('김새신');
    });

    it('이름이 비어 있으면 400', () =>
      patchMe({ ...validBody(), name: '   ' }).expect(400));

    // 운영 조직(임원 등) 팀은 관리자가 배정한다 (SCRUM-343) — 프로필에서 스스로 들어갈 수 없다.
    it('운영 조직 팀은 본인이 프로필에서 들어갈 수 없고, 이미 속한 사람은 그대로 저장된다', async () => {
      const leadership = await prisma.team.create({
        data: { name: `${FIXTURE_PREFIX}임원`, kind: 'LEADERSHIP' },
      });
      const body = { ...validBody(), teamIds: [teamAId, leadership.id] };
      await patchMe(body).expect(403);

      const newcomer = await prisma.user.findUniqueOrThrow({
        where: { email: `newcomer@${EMAIL_DOMAIN}` },
        select: { id: true },
      });
      await prisma.teamMembership.create({
        data: {
          teamId: leadership.id,
          userId: newcomer.id,
          role: 'MEMBER',
          startedAt: new Date(),
        },
      });
      await patchMe(body).expect(200);

      const teams = await request(app.getHttpServer())
        .get('/teams')
        .expect(200);
      const listed = (teams.body as { id: string; kind?: string }[]).find(
        (team) => team.id === leadership.id,
      );
      expect(listed?.kind).toBe('LEADERSHIP');
    });
  });
});
