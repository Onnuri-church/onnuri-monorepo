import {
  Body,
  Controller,
  Get,
  Param,
  Put,
  Query,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AdminGuard } from '../../common/guards/admin.guard';
import { RequireCapability, StaffGuard } from '../../common/guards/staff.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import type { JwtPayload } from '../auth/strategies/jwt.strategy';
import { AdminAttendanceService } from './admin-attendance.service';
import { AdminDownloadService } from './admin-download.service';
import { AdminFollowerNotesService } from './admin-follower-notes.service';
import { AdminOffDaysService } from './admin-off-days.service';
import { FindAdminAttendanceDto } from './dto/find-admin-attendance.dto';
import { UpdateAdminAttendanceDto } from './dto/update-admin-attendance.dto';
import { FindAdminDownloadDto } from './dto/find-admin-download.dto';
import { FindOffDaysDto } from './dto/find-off-days.dto';
import { SetOffDayDto } from './dto/set-off-day.dto';

// 관리자 화면 전용 집계 (마이페이지 관리자 메뉴에서만 진입). 출석부 보기·수정과 쉬는 날 보기는
// 임원도 쓴다 (SCRUM-342) — 그래서 가드를 경로마다 건다. 나머지는 관리자만.
@UseGuards(JwtAuthGuard)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly adminAttendanceService: AdminAttendanceService,
    private readonly adminDownloadService: AdminDownloadService,
    private readonly adminOffDaysService: AdminOffDaysService,
    private readonly adminFollowerNotesService: AdminFollowerNotesService,
  ) {}

  // 팔로워 노트 관리 (SCRUM-181) — 셀·팀 목록에 노트 수와 "새 노트" 수를 붙여 준다.
  @UseGuards(AdminGuard)
  @Get('follower-notes')
  followerNoteOverview(@CurrentUser() user: JwtPayload) {
    return this.adminFollowerNotesService.overview(user.sub);
  }

  @UseGuards(StaffGuard)
  @RequireCapability('manageAttendance')
  @Get('attendance')
  findAttendance(@Query() query: FindAdminAttendanceDto) {
    return this.adminAttendanceService.find(query);
  }

  // 출석부 칸 수정 — 관리자가 날짜 제한 없이 예배·셀모임 출석을 대신 고친다 (알림 없음).
  @UseGuards(StaffGuard)
  @RequireCapability('manageAttendance')
  @Put('attendance')
  updateAttendance(
    @CurrentUser() user: JwtPayload,
    @Body() dto: UpdateAdminAttendanceDto,
  ) {
    return this.adminAttendanceService.updateMark(user.sub, dto);
  }

  @UseGuards(StaffGuard)
  @RequireCapability('manageAttendance')
  @Get('off-days')
  findOffDays(@Query() query: FindOffDaysDto) {
    return this.adminOffDaysService.find(query.month);
  }

  // 기존 출석 기록이 있으면 409(삭제될 기록 수) — confirm: true로 다시 보내면 지우고 지정한다.
  @UseGuards(AdminGuard)
  @Put('off-days/:date')
  setOffDay(@Param('date') date: string, @Body() dto: SetOffDayDto) {
    return this.adminOffDaysService.set(date, dto);
  }

  // 다운로드 전 미리보기 — 같은 쿼리로 건수와 앞쪽 몇 줄만 JSON으로 준다.
  @UseGuards(AdminGuard)
  @Get('download/preview')
  previewDownload(@Query() query: FindAdminDownloadDto) {
    return this.adminDownloadService.preview(query);
  }

  // 엑셀 파일을 그대로 내려준다 — 앱이 파일로 저장한 뒤 공유 시트를 띄운다.
  @UseGuards(AdminGuard)
  @Get('download')
  async download(
    @Query() query: FindAdminDownloadDto,
  ): Promise<StreamableFile> {
    const buffer = await this.adminDownloadService.build(query);
    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: 'attachment; filename="onnuri-export.xlsx"',
    });
  }
}
