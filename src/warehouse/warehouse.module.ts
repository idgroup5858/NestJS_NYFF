import { Module } from '@nestjs/common';
import { IngredientGroupsController } from './ingredient-groups.controller';
import { IngredientGroupsService } from './ingredient-groups.service';
import { LowStockEvents } from './low-stock-events';
import { PurchaseEvents } from './purchase-events';
import { StockService } from './stock.service';
import { WarehouseController } from './warehouse.controller';
import { WarehouseService } from './warehouse.service';

@Module({
  controllers: [WarehouseController, IngredientGroupsController],
  providers: [StockService, WarehouseService, IngredientGroupsService, LowStockEvents, PurchaseEvents],
  exports: [StockService, WarehouseService, LowStockEvents, PurchaseEvents],
})
export class WarehouseModule {}
