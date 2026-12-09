-- 오늘의 묵상 (SCRUM-336) — 큐티나눔 글 중 관리자가 "공식 묵상"으로 올린 글을 표시한다.
-- 칸 추가만 한다 (기존 글은 전부 false).
ALTER TABLE "QtShare" ADD COLUMN "isOfficial" BOOLEAN NOT NULL DEFAULT false;
