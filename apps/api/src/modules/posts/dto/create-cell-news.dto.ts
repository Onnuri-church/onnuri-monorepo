import { IsStorageUrl } from '../../../common/validators/is-storage-url';
import {
  ArrayMaxSize,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { IsYmdDate } from '../../../common/validators/is-ymd-date';

// POST /posts/cell-news 요청 본문 — 글쓰기 시안(날짜/사진 최대 10장/제목/내용).
export class CreateCellNewsDto {
  @IsString()
  @IsNotEmpty({ message: 'cellId는 필수입니다.' })
  cellId!: string;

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

  // POST /uploads가 돌려준 주소들 — Image(POST_CONTENT) 행으로 쌓여 갤러리에 자동 포함된다.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10, { message: '사진은 최대 10장까지 올릴 수 있어요.' })
  @IsString({ each: true })
  @IsStorageUrl({ each: true })
  imageUrls?: string[];
}
