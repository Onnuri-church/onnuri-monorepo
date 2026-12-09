-- SCRUM-292: 청년부 1부·2부. 기본은 생년월일로 계산하고, 관리자가 직접 지정한 값만 저장한다.

-- CreateEnum
CREATE TYPE "YouthPart" AS ENUM ('PART_1', 'PART_2');

-- AlterTable
ALTER TABLE "User" ADD COLUMN "partOverride" "YouthPart";
