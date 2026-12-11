import {
  ArrayUnique,
  IsBoolean,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateIf,
} from 'class-validator';
import { IsYmdDate } from '../../../common/validators/is-ymd-date';

// PATCH /users/:id 요청 본문 (관리자 전용) — 회원 편집 시안의 필드들. 보낸 것만 반영한다.
// cellId/teamId는 "생략 = 유지, null = 소속 없음"으로 구분한다 (UpdateCellDto와 같은 규칙).
export class UpdateAdminMemberDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: '이름은 비울 수 없습니다.' })
  name?: string;

  @IsOptional()
  @IsYmdDate({ message: 'birthDate는 YYYY-MM-DD 형식이어야 합니다.' })
  birthDate?: string;

  @IsOptional()
  @IsIn(['MALE', 'FEMALE'])
  gender?: 'MALE' | 'FEMALE';

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  cellId?: string | null;

  @IsOptional()
  @IsString()
  teamId?: string | null;

  // 여러 팀 소속 — 있으면 teamId보다 우선한다 (빈 배열 = 소속 없음).
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  teamIds?: string[];

  // role이 TEAM_LEADER이고 팀이 여러 개일 때 팀장을 맡을 팀. 생략하면 첫 번째 팀.
  @IsOptional()
  @IsString()
  leaderTeamId?: string;

  // 관리자(isAdmin) 지정은 앱에서 제외 (2026-09-21 확정) — 선택지에 없다.
  @IsOptional()
  @IsIn(['GENERAL', 'TEAM_LEADER', 'CELL_LEADER'])
  role?: 'GENERAL' | 'TEAM_LEADER' | 'CELL_LEADER';

  // 청년부 1부·2부 직접 지정 (SCRUM-292) — 생략 = 유지, null = 자동 계산으로 되돌림.
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsIn(['PART_1', 'PART_2'])
  partOverride?: 'PART_1' | 'PART_2' | null;

  // 임원 지정·해제 (SCRUM-342) — 관리자만 보낼 수 있다 (서비스가 본다).
  @IsOptional()
  @IsBoolean()
  isExecutive?: boolean;
}
