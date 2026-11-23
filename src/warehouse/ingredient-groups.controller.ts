import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { Roles } from '../auth/decorators';
import { MoveDto } from '../menu/menu.dto';
import { IngredientGroupsService } from './ingredient-groups.service';
import { SaveIngredientGroupDto } from './warehouse.dto';

/** Ombor guruhlari (2026-11-23): o'qish — admin va ta'minotchi, boshqarish — faqat admin (foydalanuvchi tanladi). */
@Roles('admin')
@Controller('ingredient-groups')
export class IngredientGroupsController {
  constructor(private readonly groups: IngredientGroupsService) {}

  @Roles('admin', 'supplier')
  @Get()
  findAll() {
    return this.groups.list();
  }

  @Post()
  create(@Body() dto: SaveIngredientGroupDto) {
    return this.groups.save(dto);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: SaveIngredientGroupDto) {
    return this.groups.save({ ...dto, id });
  }

  /** Ichidagi mahsulotlar "Boshqa" ga o'tadi; "Boshqa" ning o'zi — `invalid_input`. */
  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string) {
    await this.groups.remove(id);
  }

  @Post(':id/move')
  @HttpCode(204)
  async move(@Param('id') id: string, @Body() dto: MoveDto) {
    await this.groups.move(id, dto.direction);
  }
}
