-- 팀 종류 (SCRUM-343) — 사역팀과 운영 조직(임원 등)을 구분한다. 칸 추가만 한다 (기존 팀은 전부 MINISTRY).
CREATE TYPE "TeamKind" AS ENUM ('MINISTRY', 'LEADERSHIP');
ALTER TABLE "Team" ADD COLUMN "kind" "TeamKind" NOT NULL DEFAULT 'MINISTRY';
