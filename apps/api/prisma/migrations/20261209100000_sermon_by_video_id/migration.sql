-- SCRUM-330: 설교 영상을 예배 날짜(serviceId)가 아니라 유튜브 영상 ID 기준으로 저장한다.
-- 칸 추가와 제약 변경만 한다 — 기존 행은 지우지 않는다.

-- AlterTable
ALTER TABLE "Sermon"
  ADD COLUMN "youtubeVideoId" TEXT,
  ADD COLUMN "startedAt" TIMESTAMP(3),
  ADD COLUMN "liveEndedAt" TIMESTAMP(3);

-- 기존 행 채우기: 영상 ID는 저장된 주소(watch?v=...)에서, 시작 시각은 회차의 시작 시각에서.
UPDATE "Sermon"
SET "youtubeVideoId" = substring("videoUrl" from '[?&]v=([^&]+)')
WHERE "videoUrl" IS NOT NULL;

UPDATE "Sermon" AS s
SET "startedAt" = w."startsAt"
FROM "WorshipService" AS w
WHERE w."id" = s."serviceId";

-- 같은 영상이 두 행에 있으면(제목의 날짜를 고쳐 다른 회차로 다시 인입된 경우) 최근에 갱신된 행만
-- 남기고, 나머지는 영상 ID를 비우고 숨긴다(soft delete) — 아래 unique 인덱스가 실패하지 않게.
UPDATE "Sermon" AS s
SET "youtubeVideoId" = NULL,
    "deletedAt" = COALESCE(s."deletedAt", NOW())
WHERE s."youtubeVideoId" IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM "Sermon" AS o
    WHERE o."youtubeVideoId" = s."youtubeVideoId"
      AND (o."updatedAt" > s."updatedAt"
        OR (o."updatedAt" = s."updatedAt" AND o."id" > s."id"))
  );

-- DropIndex: 회차와 1:1 제약 해제
DROP INDEX "Sermon_serviceId_key";

-- CreateIndex
CREATE UNIQUE INDEX "Sermon_youtubeVideoId_key" ON "Sermon"("youtubeVideoId");
CREATE INDEX "Sermon_serviceId_idx" ON "Sermon"("serviceId");
