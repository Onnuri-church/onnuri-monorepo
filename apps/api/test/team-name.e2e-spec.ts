import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/modules/prisma/prisma.service';
import { DEV_LOGIN_HEADER } from './dev-login';

// 팀 이름 (SCRUM-324): 삭제한 팀은 기록 보존을 위해 DB에 남는데, 그 팀이 이름을 계속 쥐고 있어
// 같은 이름으로 만들거나 바꾸면 500이 났다. 삭제한 팀의 이름은 다시 쓸 수 있어야 하고,
// 살아 있는 팀과 겹칠 때는 이유를 알려 줘야 한다.
describe('Team name (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const DOMAIN = 'team-name-e2e.test';
  const TEAM_PREFIX = 'e2e팀이름';
  let adminToken = '';
  let leaderId = '';

  const server = () => app.getHttpServer();
  const auth = () => ({ Authorization: `Bearer ${adminToken}` });
  const create = async (name: string) => {
    const res = await request(server())
      .post('/teams')
      .set(auth())
      .send({ name, leaderIds: [leaderId], iconName: 'palette' })
      .expect(201);
    return (res.body as { id: string }).id;
  };
  const rename = (id: string, name: string) =>
    request(server()).patch(`/teams/${id}`).set(auth()).send({ name });
  const remove = (id: string) =>
    request(server()).delete(`/teams/${id}`).set(auth()).expect(200);
  const nameOf = async (id: string) =>
    (await prisma.team.findUnique({ where: { id } }))?.name;

  const cleanup = async () => {
    await prisma.team.deleteMany({
      where: { name: { startsWith: TEAM_PREFIX } },
    });
    await prisma.user.deleteMany({
      where: { email: { endsWith: `@${DOMAIN}` } },
    });
  };

  const login = async (who: string, role: 'ADMIN' | 'MEMBER') => {
    const res = await request(server())
      .post('/auth/login/dev')
      .set(DEV_LOGIN_HEADER)
      .send({ email: `${who}@${DOMAIN}`, role })
      .expect(201);
    return res.body as { accessToken: string; user: { id: string } };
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
    adminToken = (await login('admin', 'ADMIN')).accessToken;
    leaderId = (await login('leader', 'MEMBER')).user.id;
  });

  afterAll(async () => {
    await cleanup();
    await app.close();
  });

  it('삭제한 팀이 쓰던 이름으로 바꿀 수 있다', async () => {
    const deletedId = await create(`${TEAM_PREFIX}선교팀`);
    await remove(deletedId);
    const teamId = await create(`${TEAM_PREFIX}선교`);

    await rename(teamId, `${TEAM_PREFIX}선교팀`).expect(200);

    expect(await nameOf(teamId)).toBe(`${TEAM_PREFIX}선교팀`);
    // 삭제한 팀은 지워지지 않고, 이름 뒤에 표시만 붙어 자리를 비운다.
    const deleted = await prisma.team.findUnique({ where: { id: deletedId } });
    expect(deleted?.deletedAt).not.toBeNull();
    expect(deleted?.name).toContain('삭제됨');
  });

  it('삭제한 팀이 쓰던 이름으로 새 팀을 만들 수 있다', async () => {
    const deletedId = await create(`${TEAM_PREFIX}찬양팀`);
    await remove(deletedId);

    const teamId = await create(`${TEAM_PREFIX}찬양팀`);

    expect(await nameOf(teamId)).toBe(`${TEAM_PREFIX}찬양팀`);
  });

  it('같은 이름을 지웠다 만들기를 반복해도 된다', async () => {
    for (let i = 0; i < 3; i += 1) {
      await remove(await create(`${TEAM_PREFIX}반복`));
    }
    await create(`${TEAM_PREFIX}반복`);
  });

  it('살아 있는 다른 팀과 같은 이름으로는 바꿀 수 없고 이유를 알려 준다', async () => {
    await create(`${TEAM_PREFIX}미디어팀`);
    const teamId = await create(`${TEAM_PREFIX}영상팀`);

    const res = await rename(teamId, `${TEAM_PREFIX}미디어팀`).expect(400);

    expect((res.body as { message: string }).message).toBe(
      '같은 이름의 팀이 이미 있습니다.',
    );
    expect(await nameOf(teamId)).toBe(`${TEAM_PREFIX}영상팀`);
  });

  it('살아 있는 팀과 같은 이름으로는 새 팀을 만들 수 없다', async () => {
    await create(`${TEAM_PREFIX}새가족팀`);

    await request(server())
      .post('/teams')
      .set(auth())
      // 본문이 앞 요청과 완전히 같으면 서버가 "두 번 눌린 같은 요청"으로 보고 앞 응답을 그대로
      // 돌려준다 — 다른 사람이 같은 이름으로 만드는 상황이 되도록 아이콘을 다르게 보낸다.
      .send({
        name: `${TEAM_PREFIX}새가족팀`,
        leaderIds: [leaderId],
        iconName: 'pray',
      })
      .expect(400);
  });

  it('이름을 그대로 둔 채 다른 항목만 고쳐 저장할 수 있다', async () => {
    const teamId = await create(`${TEAM_PREFIX}그대로`);

    await request(server())
      .patch(`/teams/${teamId}`)
      .set(auth())
      .send({ name: `${TEAM_PREFIX}그대로`, tagline: '한 줄 소개' })
      .expect(200);

    const team = await prisma.team.findUnique({ where: { id: teamId } });
    expect(team).toMatchObject({
      name: `${TEAM_PREFIX}그대로`,
      tagline: '한 줄 소개',
    });
  });
});
