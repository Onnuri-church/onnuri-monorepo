import { IsStorageUrl } from '../../../common/validators/is-storage-url';
import {
  ArrayMaxSize,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { POST_MAX_FILES, PostFileDto } from './post-file.dto';
import { IsYmdDate } from '../../../common/validators/is-ymd-date';

// POST /posts/team-activities 요청 본문 — 작성 시안(날짜/부서/사진 최대 10장/제목/내용).
// 계약은 @onnuri/shared의 CreateTeamActivityRequest.
export class CreateTeamActivityDto {
  @IsString()
  @IsNotEmpty({ message: '부서를 선택해주세요.' })
  teamId!: string;

  @IsString()
  @IsNotEmpty({ message: '제목을 입력해주세요.' })
  @MaxLength(100, { message: '제목은 100자까지 쓸 수 있어요.' })
  title!: string;

  @IsString()
  @IsNotEmpty({ message: '내용을 입력해주세요.' })
  @MaxLength(5000, { message: '내용은 5000자까지 쓸 수 있어요.' })
  content!: string;

  @IsYmdDate({ message: 'eventDate는 YYYY-MM-DD 형식이어야 합니다.' })
  eventDate!: string;

  // POST /uploads가 돌려준 주소들 — 사진 파일이 아니라 주소만 받는다.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10, { message: '사진은 최대 10장까지 올릴 수 있어요.' })
  @IsString({ each: true })
  @IsStorageUrl({ each: true })
  imageUrls?: string[];
  // 첨부 파일 (SCRUM-347) — POST /uploads가 돌려준 주소와 원본 이름·크기. 생략하면 파일 없는 글이다.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(POST_MAX_FILES, {
    message: '파일은 최대 3개까지 올릴 수 있어요.',
  })
  @ValidateNested({ each: true })
  @Type(() => PostFileDto)
  files?: PostFileDto[];
}
