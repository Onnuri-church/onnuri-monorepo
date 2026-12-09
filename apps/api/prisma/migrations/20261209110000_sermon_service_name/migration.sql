-- SCRUM-330: 영상별 예배명. 목록에서 같은 날·같은 예배의 영상은 최신 것만 보여 주는 기준이다.

-- AlterTable
ALTER TABLE "Sermon" ADD COLUMN "serviceName" TEXT;

-- 기존 행은 회차의 예배명으로 채운다 (지금까지는 하루에 영상 하나였다).
UPDATE "Sermon" AS s
SET "serviceName" = w."name"
FROM "WorshipService" AS w
WHERE w."id" = s."serviceId";
