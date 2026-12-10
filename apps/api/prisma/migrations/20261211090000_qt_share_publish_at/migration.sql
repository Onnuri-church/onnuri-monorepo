-- 오늘의 묵상 업로드 예약 (SCRUM-341) — 칸 추가만 한다 (기존 글은 전부 NULL = 즉시 공개된 글).
-- publishAt: 예약 공개 시각. publishNotifiedAt: 공개 알림을 보낸 시각 (같은 글에 알림이 두 번 가지 않게).
ALTER TABLE "QtShare" ADD COLUMN "publishAt" TIMESTAMP(3);
ALTER TABLE "QtShare" ADD COLUMN "publishNotifiedAt" TIMESTAMP(3);
