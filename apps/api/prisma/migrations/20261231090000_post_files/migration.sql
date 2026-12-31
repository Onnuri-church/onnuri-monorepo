-- 게시글 첨부 파일 (SCRUM-347) — 온누리 소식(부서활동) 글에 PDF 등 파일을 붙인다. [{ url, name, size }]
-- 칸 추가만 한다 (기존 글은 전부 빈 배열).
ALTER TABLE "Post" ADD COLUMN "files" JSONB NOT NULL DEFAULT '[]';
