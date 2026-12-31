import { IsStorageUrl } from '../../../common/validators/is-storage-url';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import type { PrayerCategoryValue } from '@onnuri/shared';
import { IsYmdDate } from '../../../common/validators/is-ymd-date';

export const PRAYER_CATEGORIES: PrayerCategoryValue[] = [
  'PERSONAL_SPIRITUAL',
  'HEALTH_DAILY',
  'RELATIONSHIP_COMMUNITY',
  'INTERCESSION_SERVICE',
  'OTHER',
];

// POST /posts/prayers 요청 본문 — 작성 시안(익명 토글/제목/카테고리/공개기간/사진/내용).
export class CreatePrayerDto {
  @IsString()
  @IsNotEmpty({ message: '기도제목을 입력해주세요.' })
  @MaxLength(100, { message: '제목은 100자까지 쓸 수 있어요.' })
  title!: string;

  @IsString()
  @IsNotEmpty({ message: '내용을 입력해주세요.' })
  @MaxLength(5000, { message: '내용은 5000자까지 쓸 수 있어요.' })
  content!: string;

  @IsIn(PRAYER_CATEGORIES, { message: '카테고리를 선택해주세요.' })
  category!: PrayerCategoryValue;

  @IsBoolean()
  isAnonymous!: boolean;

  @IsYmdDate({ message: 'visibleUntil은 YYYY-MM-DD 형식이어야 합니다.' })
  visibleUntil!: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10, { message: '사진은 최대 10장까지 올릴 수 있어요.' })
  @IsString({ each: true })
  @IsStorageUrl({ each: true })
  imageUrls?: string[];
}
