import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { PrismaService } from '../../database/prisma.service';
import {
  GenerateMealPlanRequestDto,
  MealPlan,
  MealPlanResult,
  MealPlannerProvider,
  MealSuggestion,
  MealSuggestionDraftDto,
  MealSuggestionDto,
  MealSuggestionsResult,
  MEAL_OPTIONS_PER_SLOT,
  MEAL_PLANNER_PROVIDER,
  PlannedMealDto,
  MealSlot,
  SelectMealOptionsDto,
} from './meal-plan.contract';
import { ShoppingListBuilder } from './shopping-list.builder';

@Injectable()
export class MealPlanningService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(MEAL_PLANNER_PROVIDER)
    private readonly planner: MealPlannerProvider,
    private readonly shoppingListBuilder: ShoppingListBuilder,
  ) {}

  async suggestMeals(
    telegramUserId: string,
    input: unknown,
  ): Promise<MealSuggestionsResult> {
    this.validateTelegramUserId(telegramUserId);
    if (!this.isRecord(input)) {
      throw new BadRequestException(
        'Meal suggestion request must be an object',
      );
    }

    const request = plainToInstance(GenerateMealPlanRequestDto, input);
    if (
      validateSync(request, {
        whitelist: true,
        forbidNonWhitelisted: true,
        validationError: { target: false, value: false },
      }).length > 0
    ) {
      throw new BadRequestException('Meal suggestion request is invalid');
    }

    const draft = plainToInstance(
      MealSuggestionDraftDto,
      await this.planner.generateMealSuggestions(request),
    );
    if (
      validateSync(draft, {
        whitelist: true,
        forbidNonWhitelisted: true,
        validationError: { target: false, value: false },
      }).length > 0
    ) {
      throw new BadGatewayException(
        'Meal suggestions do not match the required schema',
      );
    }
    this.validateSuggestionCoverage(request.mealSlots, draft.suggestions);
    const suggestions = request.mealSlots.flatMap((slot) =>
      draft.suggestions
        .filter((suggestion) => suggestion.slot === slot)
        .map((suggestion, index) => ({
          ...suggestion,
          optionId: `${slot}-${index + 1}`,
        })),
    );
    const result: MealSuggestionsResult = {
      suggestionId: randomUUID(),
      date: request.date ?? new Date().toISOString().slice(0, 10),
      servings: request.servings,
      mealSlots: request.mealSlots,
      suggestions,
    };

    await this.persistAgentContext(telegramUserId, {
      state: 'AWAITING_MEAL_SELECTION',
      ...result,
    });
    return result;
  }

  async buildShoppingListForSelection(
    telegramUserId: string,
    input: unknown,
  ): Promise<MealPlanResult> {
    this.validateTelegramUserId(telegramUserId);
    if (!this.isRecord(input)) {
      throw new BadRequestException('Meal selection must be an object');
    }

    const selection = plainToInstance(SelectMealOptionsDto, input);
    if (
      validateSync(selection, {
        whitelist: true,
        forbidNonWhitelisted: true,
        validationError: { target: false, value: false },
      }).length > 0
    ) {
      throw new BadRequestException('Meal selection is invalid');
    }

    const session = await this.prisma.conversationSession.findUnique({
      where: { telegramUserId },
    });
    const context = this.record(session?.contextJson);
    const agentContext = this.record(context['agent']);
    if (
      agentContext['state'] !== 'AWAITING_MEAL_SELECTION' ||
      agentContext['suggestionId'] !== selection.suggestionId
    ) {
      throw new ConflictException(
        'Meal suggestions are no longer available for selection',
      );
    }

    const suggestions = this.readStoredSuggestions(
      agentContext['suggestions'],
    );
    const selectedIds = new Set(selection.selectedOptionIds);
    const selectedOptions = suggestions.filter((option) =>
      selectedIds.has(option.optionId),
    );
    if (selectedOptions.length !== selection.selectedOptionIds.length) {
      throw new BadRequestException(
        'Meal selection contains an unknown option',
      );
    }
    if (
      new Set(selectedOptions.map((option) => option.slot)).size !==
      selectedOptions.length
    ) {
      throw new BadRequestException(
        'Select at most one meal option for each meal slot',
      );
    }

    const date = agentContext['date'];
    const servings = agentContext['servings'];
    if (
      typeof date !== 'string' ||
      typeof servings !== 'number' ||
      !Number.isInteger(servings)
    ) {
      throw new ConflictException('Saved meal suggestions are invalid');
    }

    const mealPlan: MealPlan = {
      date,
      servings,
      meals: selectedOptions.map(({ optionId: _optionId, ...meal }) => meal),
    };
    const result: MealPlanResult = {
      suggestionId: selection.suggestionId,
      mealPlan,
      selectedOptionIds: selectedOptions.map((option) => option.optionId),
      shoppingList: this.shoppingListBuilder.build(mealPlan.meals),
    };

    await this.persistAgentContext(telegramUserId, {
      ...agentContext,
      state: 'SHOPPING_LIST_READY',
      mealPlan: result.mealPlan,
      selectedOptionIds: result.selectedOptionIds,
      shoppingList: result.shoppingList,
    });
    return result;
  }

  private validateSuggestionCoverage(
    requestedSlots: MealSlot[],
    suggestions: PlannedMealDto[],
  ): void {
    const hasExpectedOptions = requestedSlots.every((slot) => {
      const options = suggestions.filter(
        (suggestion) => suggestion.slot === slot,
      );
      const distinctDishNames = new Set(
        options.map((option) =>
          option.dishName
            .normalize('NFKC')
            .trim()
            .replace(/\s+/g, ' ')
            .toLocaleLowerCase('vi'),
        ),
      );
      return (
        options.length === MEAL_OPTIONS_PER_SLOT &&
        distinctDishNames.size === MEAL_OPTIONS_PER_SLOT
      );
    });
    if (
      suggestions.length !== requestedSlots.length * MEAL_OPTIONS_PER_SLOT ||
      !hasExpectedOptions
    ) {
      throw new BadGatewayException(
        'Meal planner did not return the required options for each requested slot',
      );
    }
  }

  private readStoredSuggestions(value: unknown): MealSuggestion[] {
    if (!Array.isArray(value)) {
      throw new ConflictException('Saved meal suggestions are invalid');
    }
    const suggestions = value.map((item) =>
      plainToInstance(MealSuggestionDto, item),
    );
    if (
      suggestions.some(
        (suggestion) =>
          validateSync(suggestion, {
            whitelist: true,
            forbidNonWhitelisted: true,
            validationError: { target: false, value: false },
          }).length > 0,
      )
    ) {
      throw new ConflictException('Saved meal suggestions are invalid');
    }
    return suggestions;
  }

  private async persistAgentContext(
    telegramUserId: string,
    agentUpdates: Record<string, unknown>,
  ): Promise<void> {
    const session = await this.prisma.conversationSession.upsert({
      where: { telegramUserId },
      create: {
        telegramUserId,
        state: 'IDLE',
        contextJson: {},
      },
      update: {},
    });
    const context = this.record(session.contextJson);
    const agentContext = this.record(context['agent']);
    const nextContext = {
      ...context,
      agent: {
        ...agentContext,
        ...agentUpdates,
      },
    };

    await this.prisma.conversationSession.update({
      where: { telegramUserId },
      data: { contextJson: this.toInputJsonObject(nextContext) },
    });
  }

  private toInputJsonObject(
    value: Record<string, unknown>,
  ): Prisma.InputJsonObject {
    const entries = Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .map(([key, item]) => [
        key,
        item === null ? null : this.toInputJsonValue(item),
      ]);
    return Object.fromEntries(entries) as Prisma.InputJsonObject;
  }

  private toInputJsonValue(value: unknown): Prisma.InputJsonValue {
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      return value;
    }
    if (Array.isArray(value)) {
      return value.map((item) =>
        item === null ? null : this.toInputJsonValue(item),
      );
    }
    if (this.isRecord(value)) {
      return this.toInputJsonObject(value);
    }
    throw new BadRequestException(
      'Agent context contains a non-JSON value',
    );
  }

  private record(value: unknown): Record<string, unknown> {
    return this.isRecord(value) ? value : {};
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private validateTelegramUserId(telegramUserId: string): void {
    if (!/^\d{1,32}$/.test(telegramUserId)) {
      throw new BadRequestException(
        'telegramUserId must be a numeric Telegram ID',
      );
    }
  }
}
