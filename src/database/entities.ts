import { AiMessage } from '../ai/ai-message.entity';
import { Branch } from '../branches/branch.entity';
import { Warehouse } from '../branches/warehouse.entity';
import { Expense } from '../expenses/expense.entity';
import { FaceIdEvent } from '../faceid/faceid-event.entity';
import { FaceIdRequest } from '../faceid/faceid-request.entity';
import {
  HrEvent,
  HrLeave,
  HrLink,
  HrPastTerms,
  HrPayment,
  HrPenalty,
  HrPlan,
  HrStaff,
} from '../hr/hr.entities';
import { HrBotManager, HrBotRequest } from '../hr-bot/hr-bot.entities';
import { Category } from '../menu/category.entity';
import { Product } from '../menu/product.entity';
import { Order } from '../orders/order.entity';
import { MobilePayment } from '../payments/mobile-payment.entity';
import { MobileCard } from '../payments/mobile-card.entity';
import { Shift } from '../shifts/shift.entity';
import { TelegramChat } from '../telegram/telegram-chat.entity';
import { User } from '../users/user.entity';
import { IngredientGroup } from '../warehouse/ingredient-group.entity';
import { Ingredient } from '../warehouse/ingredient.entity';
import { Production } from '../warehouse/production.entity';
import { Purchase } from '../warehouse/purchase.entity';
import { StockAdjustment } from '../warehouse/stock-adjustment.entity';
import { StockItem } from '../warehouse/stock-item.entity';
import { StockMovement } from '../warehouse/stock-movement.entity';
import { Transfer } from '../warehouse/transfer.entity';
import { Counter } from './counters';
import { Setting } from './setting.entity';

export const ENTITIES = [
  Setting,
  Counter,
  Branch,
  Warehouse,
  User,
  Category,
  Product,
  IngredientGroup,
  Ingredient,
  StockItem,
  StockMovement,
  Purchase,
  Transfer,
  StockAdjustment,
  Production,
  Shift,
  Order,
  MobilePayment,
  MobileCard,
  Expense,
  AiMessage,
  TelegramChat,
  FaceIdEvent,
  FaceIdRequest,
  HrBotManager,
  HrBotRequest,
  HrLink,
  HrPlan,
  HrPenalty,
  HrStaff,
  HrPastTerms,
  HrEvent,
  HrLeave,
  HrPayment,
];
