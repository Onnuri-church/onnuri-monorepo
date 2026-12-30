// DB 스키마(apps/api/prisma/schema.prisma)의 Team·TeamMembership을 따른다 (docs/erd.md 참고).
// 팀 목록 요약(TeamSummary)은 프로필 설정과 같이 쓰는 계약이라 user.ts에 있다.

import type { FollowerNoteCommentInfo } from "./cell";
import type { TeamKind, TeamRole } from "./user";

/** GET /teams/:id 응답의 팀원 한 명 — 진행 중(endedAt 없음) 멤버십 기준 */
export interface TeamMemberInfo {
  /** userId */
  id: string;
  name: string;
  avatarUrl: string | null;
  role: TeamRole;
}

/**
 * GET /teams/:id 응답 — 팀스토리 상세와 팀원 리스트가 같이 쓴다.
 * 팀원은 팀장 → 팀원(이름순)으로 정렬돼 내려온다.
 * 상세 화면의 사진 미리보기·전체 장수는 GET /teams/:id/gallery를 따로 불러 쓴다.
 */
export interface TeamDetailResponse {
  id: string;
  name: string;
  /** 앱이 번들 SVG를 고르는 아이콘 이름 (Team.iconUrl에 저장 — TeamSummary 주석 참고) */
  iconName: string | null;
  /** 목록에 한 줄로 찍는 소개 */
  tagline: string | null;
  /** 상세의 팀 소개 본문 */
  description: string | null;
  coverImageUrl: string | null;
  /** 이 팀의 팀원(팀장 포함)이 주보를 등록할 수 있는지 — 관리자가 팀 편집에서 켠다 */
  canUploadBulletin: boolean;
  /** 이 팀의 팀원(팀장 포함)이 홈 배너를 관리할 수 있는지 */
  canManageBanner: boolean;
  /** 사역팀인지 운영 조직(임원 등)인지 — 이전 서버 응답에는 없을 수 있다 (SCRUM-343) */
  kind?: TeamKind;
  members: TeamMemberInfo[];
}

// ── 팀 갤러리 (Image 테이블 — 직접 업로드 + 부서활동 글 사진 자동 포함, 2026-09-04 확정) ──

export interface TeamGalleryPhotoInfo {
  /** Image id — 삭제 요청에 쓴다 */
  id: string;
  url: string;
  /** 직접 업로드(GALLERY)만 갤러리 편집에서 지울 수 있다 — 게시글 사진은 글에서 지운다 */
  deletable: boolean;
}

/** GET /teams/:id/gallery 응답 항목 — 최신 달부터 */
export interface TeamGalleryMonth {
  /** "2026년 7월" */
  month: string;
  photos: TeamGalleryPhotoInfo[];
}

// ── 팀 관리 (관리자 전용) ────────────────────────────────────────────────

/** POST /teams 요청 본문 — 팀 생성 폼(팀 이름/팀장/아이콘/배경사진/한 줄 소개/팀 소개). */
export interface CreateTeamRequest {
  name: string;
  /** 팀장으로 지정할 userId들 (한 명 이상) — LEADER 멤버십으로 반영된다 */
  leaderIds: string[];
  /** 목록 아이콘 이름 (앱 Icon 에셋 기준) — 없으면 회색 원으로 표시된다 */
  iconName?: string | null;
  tagline?: string | null;
  description?: string | null;
  coverImageUrl?: string | null;
  canUploadBulletin?: boolean;
  canManageBanner?: boolean;
  /** 팀 종류 — 생략하면 사역팀 (SCRUM-343) */
  kind?: TeamKind;
}

/** PATCH /teams/:id 요청 본문 — 보낸 필드만 반영된다. */
export type UpdateTeamRequest = Partial<CreateTeamRequest>;

// ── 팀원 관리 (팀장·관리자) ──────────────────────────────────────────────

/**
 * GET /teams/:id/members/candidates 응답 항목 — 팀원 추가 화면의 후보 명단.
 * 관리자 전용 회원 목록(GET /users) 대신 팀 단위로 열어, 팀장도 자기 팀에 넣을 사람만 본다.
 * 이미 이 팀에 있는 사람은 빠진 채로 내려온다.
 */
export interface TeamMemberCandidate {
  /** userId */
  id: string;
  name: string;
  avatarUrl: string | null;
  /** 지금 속한 팀 이름 — 없으면 null (화면은 "소속 팀 없음"으로 그린다) */
  teamName: string | null;
}

/** POST /teams/:id/members 요청 본문 — 추가 화면에서 여러 명을 한 번에 고른다. */
export interface AddTeamMembersRequest {
  userIds: string[];
}

// ── 팀 팔로워 노트 (SCRUM-180) ────────────────────────────────────────────

/**
 * GET /teams/:id/follower-notes 응답 항목 — 팀장들이 함께 쓰는 팀원 케어 기록.
 * 셀 노트와 달리 모임 날짜가 없어 작성일 기준으로 연·월을 거른다. 댓글 모양은 셀 노트와 같다.
 */
export interface TeamFollowerNoteInfo {
  id: string;
  /** 작성일 — "2026.11.10" (카드 제목) */
  dateLabel: string;
  /** 작성일 연·월 — 게시판 연·월 필터용 */
  year: number;
  month: number;
  authorName: string;
  authorAvatarUrl: string | null;
  /** 쓴 사람이 아닌 팀장이 마지막으로 고쳤으면 그 이름, 아니면 null */
  editedByName: string | null;
  createdAt: string;
  /** 마지막 수정 시각 — 수정 요청에 그대로 돌려보내 동시 편집을 막는다 */
  updatedAt: string;
  content: string;
  comments: FollowerNoteCommentInfo[];
}

/** POST /teams/:id/follower-notes 요청 본문 */
export interface CreateTeamFollowerNoteRequest {
  content: string;
}

/** PATCH /teams/:id/follower-notes/:noteId 요청 본문 — updatedAt이 서버 값과 다르면 409 */
export interface UpdateTeamFollowerNoteRequest {
  content: string;
  updatedAt: string;
}
