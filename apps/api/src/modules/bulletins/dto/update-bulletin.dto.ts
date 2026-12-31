import { IsStorageUrl } from '../../../common/validators/is-storage-url';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { IsYmdDate } from '../../../common/validators/is-ymd-date';

// PATCH /bulletins/:id 요청 본문 — 이미지를 통째로 교체하고, date를 주면 날짜도 옮긴다 (SCRUM-325).
// 계약은 @onnuri/shared의 UpdateBulletinRequest.
export class UpdateBulletinDto {
  // 생략하면 날짜는 그대로 — 날짜 칸이 없던 이전 앱 버전의 요청도 그대로 받는다.
  // 검증은 등록(CreateBulletinDto)과 같다: 형식 + 실제로 있는 날짜인지.
  @IsOptional()
  @IsYmdDate({ message: 'date는 YYYY-MM-DD 형식이어야 합니다.' })
  @IsDateString({ strict: true }, { message: '없는 날짜예요.' })
  date?: string;

  @IsArray()
  @ArrayMinSize(2, { message: '주보는 2장을 올려주세요.' })
  @ArrayMaxSize(2, { message: '주보는 2장을 올려주세요.' })
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @IsStorageUrl({ each: true })
  bulletinImageUrls!: string[];

  // 나눔지는 없어도 된다 (빈 배열이면 나눔지를 모두 지운다).
  @IsArray()
  @ArrayMaxSize(10, { message: '나눔지는 최대 10장까지 올릴 수 있어요.' })
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @IsStorageUrl({ each: true })
  handoutImageUrls!: string[];
}
