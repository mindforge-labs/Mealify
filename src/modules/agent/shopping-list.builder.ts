import { Injectable } from '@nestjs/common';
import {
  PlannedMealDto,
  ShoppingListItem,
} from './meal-plan.contract';

interface MutableShoppingListItem extends ShoppingListItem {}

@Injectable()
export class ShoppingListBuilder {
  build(meals: readonly PlannedMealDto[]): ShoppingListItem[] {
    const items = new Map<string, MutableShoppingListItem>();

    for (const meal of meals) {
      for (const ingredient of meal.ingredients) {
        const key = [
          this.normalize(ingredient.name),
          this.normalize(ingredient.unit),
        ].join('\u0000');
        const existing = items.get(key);
        if (existing) {
          existing.quantity = this.roundQuantity(
            existing.quantity + ingredient.quantity,
          );
          if (!existing.usedIn.includes(meal.dishName)) {
            existing.usedIn.push(meal.dishName);
          }
          continue;
        }

        items.set(key, {
          name: ingredient.name.trim(),
          quantity: ingredient.quantity,
          unit: ingredient.unit.trim(),
          usedIn: [meal.dishName],
        });
      }
    }

    return [...items.values()];
  }

  private normalize(value: string): string {
    return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
  }

  private roundQuantity(value: number): number {
    return Number(value.toFixed(3));
  }
}
