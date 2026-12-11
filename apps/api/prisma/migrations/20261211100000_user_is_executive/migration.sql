-- 임원 등급 (SCRUM-342) — 관리자가 회원 관리에서 지정한다. 칸 추가만 한다 (기존 회원은 전부 false).
ALTER TABLE "User" ADD COLUMN "isExecutive" BOOLEAN NOT NULL DEFAULT false;
