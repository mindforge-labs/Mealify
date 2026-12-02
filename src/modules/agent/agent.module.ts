import { Module } from '@nestjs/common';
import { GeminiMealPlannerProvider } from './gemini-meal-planner.provider';
import { MEAL_PLANNER_PROVIDER } from './meal-plan.contract';
import { MealPlanningService } from './meal-planning.service';
import { ShoppingListBuilder } from './shopping-list.builder';

@Module({
  providers: [
    GeminiMealPlannerProvider,
    {
      provide: MEAL_PLANNER_PROVIDER,
      useExisting: GeminiMealPlannerProvider,
    },
    ShoppingListBuilder,
    MealPlanningService,
  ],
  exports: [MealPlanningService],
})
export class AgentModule {}
