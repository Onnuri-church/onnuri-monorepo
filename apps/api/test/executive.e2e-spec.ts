import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/modules/prisma/prisma.service';
import { DEV_LOGIN_HEADER } from './dev-login';

// 임원 등급 (SCRUM-342) — 임원이 할 수 있는 일과 관리자만 할 수 있는 일의 경계를 본다.
// 가드는 본문 검증보다 먼저 돈다 — 빈 본문으로 보내서 403이 아니라 400이 나오면 가드를 통과한 것이다.
const EMAIL_DOMAIN = 'executive-e2e.test';
const FIXTURE_PREFIX = 'executive-e2e-';

describe('Executive grade (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const tokens: Record<'executive' | 'member' | 'admin', string> = {
    executive: '',
    member: '',
    admin: '',
  };
  const ids: Record<'executive' | 'member' | 'admin', string> = {
    executive: '',
    member: '',
    admin: '',
  };

  const cleanup = async () => {
    await prisma.post.deleteMany({
      where: { title: { startsWith: FIXTURE_PREFIX } },
    });
    await prisma.user.deleteMany({
      where: { email: { endsWith: `@${EMAIL_DOMAIN}` } },
    });
  };

  const as = (who: keyof typeof tokens) => ({
    get: (url: string) =>
      request(app.getHttpServer())
        .get(url)
        .set('Authorization', `Bearer ${tokens[who]}`),
    post: (url: string, body: Record<string, unknown> = {}) =>
      request(app.getHttpServer())
        .post(url)
        .set('Authorization', `Bearer ${tokens[who]}`)
        .send(body),
    patch: (url: string, body: Record<string, unknown>) =>
      request(app.getHttpServer())
        .patch(url)
        .set('Authorization', `Bearer ${tokens[who]}`)
        .send(body),
    put: (url: string, body: Record<string, unknown>) =>
      request(app.getHttpServer())
        .put(url)
        .set('Authorization', `Bearer ${tokens[who]}`)
        .send(body),
    delete: (url: string) =>
      request(app.getHttpServer())
        .delete(url)
        .set('Authorization', `Bearer ${tokens[who]}`),
  });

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

    for (const who of ['executive', 'member', 'admin'] as const) {
      const login = await request(app.getHttpServer())
        .post('/auth/login/dev')
        .set(DEV_LOGIN_HEADER)
        .send({ email: `${who}@${EMAIL_DOMAIN}` })
        .expect(201);
      const body = login.body as { accessToken: string; user: { id: string } };
      tokens[who] = body.accessToken;
      ids[who] = body.user.id;
    }
    await prisma.user.update({
      where: { id: ids.admin },
      data: { isAdmin: true, sensitiveConsentAt: new Date() },
    });
    await prisma.user.update({
      where: { id: ids.executive },
      data: { isExecutive: true, sensitiveConsentAt: new Date() },
    });
  });

  afterAll(async () => {
    await cleanup();
    await app.close();
  });

  describe('임원이 할 수 있는 일', () => {
    it('내 정보에 임원 표시와 전체 리더 방 자격이 온다', async () => {
      const me = await as('executive').get('/users/me').expect(200);
      const body = me.body as {
        isExecutive: boolean;
        canUseLeaderRooms: boolean;
      };
      expect(body.isExecutive).toBe(true);
      expect(body.canUseLeaderRooms).toBe(true);
    });

    it('회원 목록·상세를 보고 기본 정보와 1부·2부를 고친다', async () => {
      const list = await as('executive').get('/users').expect(200);
      const mine = (list.body as { id: string; isExecutive?: boolean }[]).find(
        (row) => row.id === ids.executive,
      );
      expect(mine?.isExecutive).toBe(true);

      await as('executive').get(`/users/${ids.member}`).expect(200);
      const patched = await as('executive')
        .patch(`/users/${ids.member}`, { partOverride: 'PART_2' })
        .expect(200);
      expect((patched.body as { partOverride: string }).partOverride).toBe(
        'PART_2',
      );
    });

    it('공지·소그룹 작성 가드를 통과한다 (본문 검증에서 400)', async () => {
      await as('executive').post('/notices').expect(400);
      await as('executive').post('/group-meetings').expect(400);
    });

    it('전체 회원의 출석부를 보고 고친다', async () => {
      const attendance = await as('executive').get('/admin/attendance');
      expect(attendance.status).not.toBe(403);
      const offDays = await as('executive').get('/admin/off-days');
      expect(offDays.status).not.toBe(403);
      // 출석부 칸 수정도 가드를 통과한다 (빈 본문이라 검증에서 400)
      await as('executive').put('/admin/attendance', {}).expect(400);
      await as('member').put('/admin/attendance', {}).expect(403);
    });

    it('오늘의 묵상을 올린다', async () => {
      const created = await as('executive')
        .post('/posts/qt-shares', {
          eventDate: '2099-03-01',
          title: `${FIXTURE_PREFIX}임원묵상`,
          content: '임원이 올린 묵상',
          passage: null,
          coverImageUrl: null,
          imageUrls: [],
          isOfficial: true,
        })
        .expect(201);
      expect((created.body as { isOfficial: boolean }).isOfficial).toBe(true);
    });
  });

  describe('임원이 할 수 없는 일 (관리자만)', () => {
    it('소속·권한·등급은 못 바꾼다 (403)', async () => {
      await as('executive')
        .patch(`/users/${ids.member}`, { isExecutive: true })
        .expect(403);
      await as('executive')
        .patch(`/users/${ids.member}`, { cellId: null })
        .expect(403);
      await as('executive')
        .patch(`/users/${ids.member}`, { role: 'TEAM_LEADER' })
        .expect(403);
    });

    it('이용 정지·회원 삭제·임원 전체 해제는 못 한다 (403)', async () => {
      await as('executive')
        .put(`/users/${ids.member}/suspension`, { days: 1 })
        .expect(403);
      await as('executive').delete(`/users/${ids.member}`).expect(403);
      await as('executive').post('/users/executives/clear').expect(403);
    });

    it('팔로워 노트·쉬는 날 지정·자료 내려받기·신고 관리는 못 한다 (403)', async () => {
      await as('executive').get('/admin/follower-notes').expect(403);
      await as('executive')
        .put('/admin/off-days/2099-03-01', { kind: 'WORSHIP' })
        .expect(403);
      await as('executive').get('/admin/download/preview').expect(403);
      await as('executive').get('/admin/reports').expect(403);
    });
  });

  describe('일반 회원', () => {
    it('임원용 기능은 전부 403', async () => {
      await as('member').get('/users').expect(403);
      await as('member').post('/notices').expect(403);
      await as('member').post('/group-meetings').expect(403);
      await as('member').get('/admin/attendance').expect(403);
      await as('member')
        .post('/posts/qt-shares', {
          eventDate: '2099-03-01',
          title: `${FIXTURE_PREFIX}일반묵상`,
          content: '일반 회원이 공식 묵상을 올리려 함',
          passage: null,
          coverImageUrl: null,
          imageUrls: [],
          isOfficial: true,
        })
        .expect(403);
    });
  });

  describe('관리자의 임원 지정', () => {
    it('회원 수정으로 임원을 지정하고 푼다', async () => {
      const on = await as('admin')
        .patch(`/users/${ids.member}`, { isExecutive: true })
        .expect(200);
      expect((on.body as { isExecutive: boolean }).isExecutive).toBe(true);
      expect((on.body as { roleLabel: string }).roleLabel).toBe('임원');
      await as('member').get('/users').expect(200);

      const off = await as('admin')
        .patch(`/users/${ids.member}`, { isExecutive: false })
        .expect(200);
      expect((off.body as { isExecutive: boolean }).isExecutive).toBe(false);
      await as('member').get('/users').expect(403);
    });
  });
});
