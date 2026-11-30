import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { PostReactor } from '@onnuri/shared';
import request from 'supertest';
import { App } from 'supertest/types';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/modules/prisma/prisma.service';
import { DEV_LOGIN_HEADER } from './dev-login';

// 이모지를 누른 사람 목록 (SCRUM-319): 부서활동 글의 이모지를 꾹 누르면 누가 눌렀는지 보여 준다.
// 글은 비로그인도 보지만 이 목록은 성도 이름이 드러나서 로그인한 사람만 본다.
describe('Post reactors (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const DOMAIN = 'post-reactors-e2e.test';
  const TEAM_NAME = 'e2e-이모지목록-팀';
  const tokens = { first: '', second: '' };
  const ids = { first: '', second: '' };
  let postId: string;

  const server = () => app.getHttpServer();
  const auth = (who: keyof typeof tokens) => ({
    Authorization: `Bearer ${tokens[who]}`,
  });
  const react = (who: keyof typeof tokens, emoji: string) =>
    request(server())
      .put(`/posts/team-activities/${postId}/reactions`)
      .set(auth(who))
      .send({ emoji })
      .expect(200);
  const reactors = (who: keyof typeof tokens) =>
    request(server())
      .get(`/posts/team-activities/${postId}/reactions`)
      .set(auth(who));

  const cleanup = async () => {
    const users = await prisma.user.findMany({
      where: { email: { endsWith: `@${DOMAIN}` } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    await prisma.notification.deleteMany({
      where: { userId: { in: userIds } },
    });
    await prisma.post.deleteMany({ where: { authorId: { in: userIds } } });
    await prisma.team.deleteMany({ where: { name: TEAM_NAME } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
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

    for (const who of ['first', 'second'] as const) {
      const res = await request(server())
        .post('/auth/login/dev')
        .set(DEV_LOGIN_HEADER)
        .send({ email: `${who}@${DOMAIN}`, role: 'MEMBER' })
        .expect(201);
      const body = res.body as { accessToken: string; user: { id: string } };
      tokens[who] = body.accessToken;
      ids[who] = body.user.id;
    }

    const team = await prisma.team.create({ data: { name: TEAM_NAME } });
    const post = await prisma.post.create({
      data: {
        board: 'TEAM_ACTIVITY',
        teamId: team.id,
        authorId: ids.first,
        title: '이모지 목록 테스트',
        content: '본문',
        eventDate: new Date(),
      },
      select: { id: true },
    });
    postId = post.id;
  });

  afterAll(async () => {
    await cleanup();
    await app.close();
  });

  it('아무도 안 눌렀으면 빈 목록이다', async () => {
    const res = await reactors('first').expect(200);
    expect(res.body).toEqual([]);
  });

  it('누른 순서대로 사람·이모지가 나오고, 본인은 isMe로 표시된다', async () => {
    await react('first', '👍');
    await react('second', '👍');
    await react('second', '❤️');

    const res = await reactors('second').expect(200);
    const list = res.body as PostReactor[];
    expect(list.map((row) => [row.userId, row.emoji, row.isMe])).toEqual([
      [ids.first, '👍', false],
      [ids.second, '👍', true],
      [ids.second, '❤️', true],
    ]);
    expect(typeof list[0].name).toBe('string');
  });

  it('다시 눌러 취소하면 목록에서 빠진다', async () => {
    await react('second', '❤️');
    const res = await reactors('first').expect(200);
    const list = res.body as PostReactor[];
    expect(list.map((row) => row.emoji)).toEqual(['👍', '👍']);
  });

  it('비로그인은 볼 수 없다 (401)', () =>
    request(server())
      .get(`/posts/team-activities/${postId}/reactions`)
      .expect(401));

  it('없는 글은 404', () =>
    request(server())
      .get('/posts/team-activities/no-such-post/reactions')
      .set(auth('first'))
      .expect(404));
});
