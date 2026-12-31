import {
  IsInt,
  IsNotEmpty,
  IsString,
  IsUrl,
  MaxLength,
  Min,
} from 'class-validator';
import { IsStorageUrl } from '../../../common/validators/is-storage-url';

// 글 하나에 붙일 수 있는 파일 수 — 팀 게시판(BOARD_MAX_FILES)과 같은 값. 파일당 용량(10MB)은 POST /uploads가 거른다.
export const POST_MAX_FILES = 3;

// 게시글 첨부 파일 한 개 (SCRUM-347) — 파일 자체가 아니라 POST /uploads가 돌려준 주소와 원본 이름·크기만 받는다.
export class PostFileDto {
  @IsUrl()
  @IsStorageUrl()
  url!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @IsInt()
  @Min(0)
  size!: number;
}
