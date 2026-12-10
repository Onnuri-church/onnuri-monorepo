import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';

// GET /posts/qt-shares 쿼리. year·month는 함께 보내는 값이다 — 둘 중 하나라도 없으면
// 글이 있는 가장 최근 달을 서버가 고른다. mine=true면 내 글만(로그인 필요).
// official=true면 오늘의 묵상만 — 이것만 비로그인 방문자도 볼 수 있다 (SCRUM-336).
export class FindQtSharesDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  month?: number;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  mine?: boolean;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  official?: boolean;
}
