import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser, Public, Roles } from '../auth/decorators';
import { HrBranchId, HrGuard } from '../faceid/hr.guard';
import { HrManageService } from './hr-manage.service';
import { HrSyncService } from './hr-sync.service';
import {
  CreateHrEventDto,
  CreateHrLeaveDto,
  CreateHrPaymentDto,
  HrAttendanceQuery,
  HrBranchQuery,
  HrEventsQuery,
  HrImportDto,
  HrListQuery,
  HrMonthQuery,
  HrPaymentsQuery,
  HrPenaltyDto,
  HrPlanDto,
  HrStaffMonthQuery,
  HrStaffQuery,
  HrSyncDto,
  HrTermsDto,
  HrTodayQuery,
  UpdateHrEventDto,
  UpdateHrLeaveDto,
  UpdateHrPaymentDto,
  UpdateHrPenaltyDto,
  UpdateHrPlanDto,
} from './hr.dto';
import { HrService } from './hr.service';

/** Admin "HR davomat": hamma filial xodimlarining davomati, oyligi, ish rejasi, jarima, ruxsat va to'lovlari. */
@Roles('admin')
@Controller('hr-admin')
export class HrAdminController {
  constructor(
    private readonly hr: HrService,
    private readonly manage: HrManageService,
    private readonly syncService: HrSyncService,
  ) {}

  @Get('branches')
  branches() {
    return this.hr.branches();
  }

  /** Filial ma'lumotini tozalab, uning HR dasturidan boshidan olish (noto'g'ri kalit bilan boshqa dastur ulangan bo'lsa). */
  @Post('branches/:id/reset')
  @HttpCode(204)
  reset(@Param('id') id: string) {
    return this.syncService.reset(id);
  }

  @Get('today')
  today(@Query() query: HrTodayQuery) {
    return this.hr.today(query.branchId, query.date);
  }

  @Get('month')
  month(@Query() query: HrMonthQuery) {
    return this.hr.month(query.month, query.branchId);
  }

  @Get('events')
  events(@Query() query: HrEventsQuery) {
    return this.hr.events(query);
  }

  @Get('staff')
  staff(@Query() query: HrStaffQuery) {
    return this.hr.staffList(query);
  }

  @Get('staff/:id/attendance')
  attendance(@Param('id') id: string, @Query() query: HrAttendanceQuery) {
    return this.hr.attendance(id, query.from, query.to, query.includeLeave ?? false);
  }

  @Get('staff/:id/month')
  staffMonth(@Param('id') id: string, @Query() query: HrStaffMonthQuery) {
    return this.hr.staffMonth(id, query.month);
  }

  /** «Kirish» / «Chiqish» bosilmay qolgan — vaqtini qo'lda yozish. */
  @Post('staff/:id/events')
  createEvent(@Param('id') id: string, @Body() dto: CreateHrEventDto, @CurrentUser() user: AuthUser) {
    return this.manage.createEvent(id, dto, user.id);
  }

  /** Adashib bosilgan o'tishni hisobdan chiqarish yoki qaytarish (`:at` — `occurredAt`). */
  @Patch('staff/:id/events/:at')
  updateEvent(
    @Param('id') id: string,
    @Param('at') at: string,
    @Body() dto: UpdateHrEventDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.manage.updateEvent(id, at, dto.ignored, user.id);
  }

  /** Faqat qo'lda yozilgani o'chiriladi. */
  @Delete('staff/:id/events/:at')
  @HttpCode(204)
  removeEvent(@Param('id') id: string, @Param('at') at: string) {
    return this.manage.removeEvent(id, at);
  }

  /** Oylik belgilash: summa, qo'shimcha ish haqi, ish rejasi, jarima va qaysi kundan. */
  @Patch('staff/:id')
  setTerms(@Param('id') id: string, @Body() dto: HrTermsDto) {
    return this.manage.setTerms(id, dto);
  }

  @Get('plans')
  plans() {
    return this.manage.plans();
  }

  @Post('plans')
  createPlan(@Body() dto: HrPlanDto) {
    return this.manage.createPlan(dto);
  }

  @Patch('plans/:id')
  updatePlan(@Param('id') id: string, @Body() dto: UpdateHrPlanDto) {
    return this.manage.updatePlan(id, dto);
  }

  @Delete('plans/:id')
  @HttpCode(204)
  removePlan(@Param('id') id: string) {
    return this.manage.removePlan(id);
  }

  @Get('penalties')
  penalties() {
    return this.manage.penalties();
  }

  @Post('penalties')
  createPenalty(@Body() dto: HrPenaltyDto) {
    return this.manage.createPenalty(dto);
  }

  @Patch('penalties/:id')
  updatePenalty(@Param('id') id: string, @Body() dto: UpdateHrPenaltyDto) {
    return this.manage.updatePenalty(id, dto);
  }

  @Delete('penalties/:id')
  @HttpCode(204)
  removePenalty(@Param('id') id: string) {
    return this.manage.removePenalty(id);
  }

  @Get('leaves')
  leaves(@Query() query: HrListQuery) {
    return this.manage.leaves(query);
  }

  @Post('leaves')
  createLeave(@Body() dto: CreateHrLeaveDto) {
    return this.manage.createLeave(dto);
  }

  @Patch('leaves/:id')
  updateLeave(@Param('id') id: string, @Body() dto: UpdateHrLeaveDto) {
    return this.manage.updateLeave(id, dto);
  }

  @Delete('leaves/:id')
  @HttpCode(204)
  removeLeave(@Param('id') id: string) {
    return this.manage.removeLeave(id);
  }

  @Get('payments')
  payments(@Query() query: HrPaymentsQuery) {
    return this.hr.payments(query);
  }

  @Post('payments')
  createPayment(@Body() dto: CreateHrPaymentDto, @CurrentUser() user: AuthUser) {
    return this.manage.createPayment(dto, user.id);
  }

  @Patch('payments/:id')
  updatePayment(@Param('id') id: string, @Body() dto: UpdateHrPaymentDto) {
    return this.manage.updatePayment(id, dto);
  }

  @Delete('payments/:id')
  @HttpCode(204)
  removePayment(@Param('id') id: string) {
    return this.manage.removePayment(id);
  }
}

/** Filial HR dasturi (`X-Hr-Key`): xodimlar ro'yxati va o'tishlar keladi, ish rejasi va ruxsatlar qaytadi. */
@Public()
@UseGuards(HrGuard)
@Controller('hr')
export class HrSyncController {
  constructor(private readonly syncService: HrSyncService) {}

  @Post('sync')
  @HttpCode(200)
  sync(@HrBranchId() branchId: string, @Body() dto: HrSyncDto) {
    return this.syncService.sync(branchId, dto);
  }

  @Post('import')
  @HttpCode(200)
  import(@HrBranchId() branchId: string, @Body() dto: HrImportDto) {
    return this.syncService.import(branchId, dto);
  }
}
