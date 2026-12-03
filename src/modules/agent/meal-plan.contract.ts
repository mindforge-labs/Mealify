import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export const MEAL_PLANNER_PROVIDER = Symbol('MEAL_PLANNER_PROVIDER');
export const MEAL_OPTIONS_PER_SLOT = 3;

export enum MealSlot {
  BREAKFAST = 'breakfast',
  LUNCH = 'lunch',
  DINNER = 'dinner',
}

export class GenerateMealPlanRequestDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  requestText!: string;

  @IsInt()
  @Min(1)
  @Max(10)
  servings!: number;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(3)
  @ArrayUnique()
  @IsEnum(MealSlot, { each: true })
  mealSlots!: MealSlot[];

  @IsOptional()
  @IsDateString()
  date?: string;
}

export class MealIngredientDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  @Max(10000)
  quantity!: number;

  @IsString()
  @MinLength(1)
  @MaxLength(32)
  unit!: string;
}

export class PlannedMealDto {
  @IsEnum(MealSlot)
  slot!: MealSlot;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  dishName!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(500)
  description!: string;

  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => MealIngredientDto)
  ingredients!: MealIngredientDto[];

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  imageSourceUrl?: string;
}

export class MealSuggestionDraftDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(9)
  @ValidateNested({ each: true })
  @Type(() => PlannedMealDto)
  suggestions!: PlannedMealDto[];
}

export class MealSuggestionDto extends PlannedMealDto {
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  optionId!: string;
}

export class SelectMealOptionsDto {
  @IsUUID()
  suggestionId!: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(3)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(32, { each: true })
  selectedOptionIds!: string[];
}

export interface MealPlan {
  date: string;
  servings: number;
  meals: PlannedMealDto[];
}

export interface MealSuggestion extends PlannedMealDto {
  optionId: string;
}

export interface MealSuggestionsResult {
  suggestionId: string;
  date: string;
  servings: number;
  mealSlots: MealSlot[];
  suggestions: MealSuggestion[];
}

export interface ShoppingListItem {
  name: string;
  quantity: number;
  unit: string;
  usedIn: string[];
}

export interface MealPlanResult {
  suggestionId: string;
  mealPlan: MealPlan;
  selectedOptionIds: string[];
  shoppingList: ShoppingListItem[];
}

export interface MealPlannerProvider {
  generateMealSuggestions(
    request: GenerateMealPlanRequestDto,
  ): Promise<unknown>;
}
