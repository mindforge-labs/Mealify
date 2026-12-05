import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { BhxProduct } from '../bhx/bhx-commerce.contract';
import { ShoppingListItem } from './meal-plan.contract';
import { BhxSearchTool } from './bhx-search.tool';

// ── Public types ─────────────────────────────────────────────────────────────

export interface CartProposalItem {
  /** Ingredient name from the shopping list */
  ingredient: string;
  /** Quantity from the shopping list (used as default add-to-cart quantity) */
  quantity: number;
  unit: string;
  /** Dish(es) this ingredient is used in */
  usedIn: string[];
  /** Agent-picked product — first search result by default */
  selectedProduct: BhxProduct;
  /** Remaining search results the user can swap to */
  alternatives: BhxProduct[];
}

/** An item with no matching BHX products */
export interface UnmatchedItem {
  ingredient: string;
  quantity: number;
  unit: string;
}

export interface CartProposal {
  items: CartProposalItem[];
  unmatched: UnmatchedItem[];
}

/** Returned by confirmCartProposal — one entry per ingredient to add */
export interface CartAddRequest {
  productId: number;
  /** Quantity rounded to a safe positive integer */
  quantity: number;
}

// ── Service ──────────────────────────────────────────────────────────────────

@Injectable()
export class ShoppingSearchService {
  private readonly logger = new Logger(ShoppingSearchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly searchTool: BhxSearchTool,
  ) { }

  /**
   * Search BHX for every shopping-list ingredient, pick the best product per
   * ingredient, persist the proposal, and return it for rendering.
   *
   * "Best" = first result returned by BHX (already ranked by relevance).
   * The commerce location context must be LOCATION_READY or later.
   */
  async buildCartProposal(
    telegramUserId: string,
    pageSize = 5,
  ): Promise<CartProposal> {
    this.validateTelegramUserId(telegramUserId);

    const shoppingList = await this.loadShoppingList(telegramUserId);
    if (shoppingList.length === 0) {
      throw new ConflictException(
        'Shopping list trống. Dùng /meal để gợi ý và chọn món trước.',
      );
    }

    // Search sequentially to avoid rate-limit issues on a single-instance MVP.
    const searchResults = await this.searchTool.searchMany(
      telegramUserId,
      shoppingList.map((item) => item.name),
      pageSize,
    );

    const items: CartProposalItem[] = [];
    const unmatched: UnmatchedItem[] = [];

    for (let i = 0; i < shoppingList.length; i++) {
      const listItem = shoppingList[i];
      const result = searchResults[i] ?? { keyword: listItem.name, products: [] };

      if (result.products.length === 0) {
        unmatched.push({
          ingredient: listItem.name,
          quantity: listItem.quantity,
          unit: listItem.unit,
        });
        continue;
      }

      const [selected, ...alternatives] = result.products;
      items.push({
        ingredient: listItem.name,
        quantity: listItem.quantity,
        unit: listItem.unit,
        usedIn: listItem.usedIn,
        selectedProduct: selected,
        alternatives,
      });
    }

    this.logger.log(
      `Cart proposal for ${telegramUserId}: ${items.length} matched, ${unmatched.length} unmatched`,
    );

    await this.persistProposal(telegramUserId, { items, unmatched });
    return { items, unmatched };
  }

  /**
   * Swap the selected product for one ingredient to a different product from
   * the alternatives list. The swapped-out product moves to alternatives.
   */
  async swapProposalItem(
    telegramUserId: string,
    ingredientIndex: number,
    newProductId: number,
  ): Promise<CartProposal> {
    this.validateTelegramUserId(telegramUserId);

    const proposal = await this.loadProposal(telegramUserId);

    if (ingredientIndex < 0 || ingredientIndex >= proposal.items.length) {
      throw new NotFoundException('Ingredient index không hợp lệ.');
    }

    const item = proposal.items[ingredientIndex];
    const swapTarget = item.alternatives.find(
      (p) => p.productId === newProductId,
    );
    if (!swapTarget) {
      throw new NotFoundException(
        'Sản phẩm thay thế không có trong danh sách gợi ý.',
      );
    }

    const updatedItem: CartProposalItem = {
      ...item,
      selectedProduct: swapTarget,
      alternatives: [
        item.selectedProduct,
        ...item.alternatives.filter((p) => p.productId !== newProductId),
      ],
    };

    const updatedProposal: CartProposal = {
      ...proposal,
      items: proposal.items.map((existing, idx) =>
        idx === ingredientIndex ? updatedItem : existing,
      ),
    };

    await this.persistProposal(telegramUserId, updatedProposal);
    return updatedProposal;
  }

  /**
   * Confirm the current proposal: return the list of add-to-cart requests.
   * Quantity = shopping-list quantity rounded to nearest positive integer,
   * minimum 1.
   * Does NOT call addToCart — the caller (Telegram service) does that so the
   * commerce workflow's confirmation/state guards are respected.
   */
  async confirmCartProposal(
    telegramUserId: string,
  ): Promise<CartAddRequest[]> {
    this.validateTelegramUserId(telegramUserId);
    const proposal = await this.loadProposal(telegramUserId);

    if (proposal.items.length === 0) {
      throw new ConflictException(
        'Không có sản phẩm nào trong đề xuất giỏ hàng.',
      );
    }

    return proposal.items.map((item) => ({
      productId: item.selectedProduct.productId,
      quantity: Math.max(1, Math.round(item.quantity)),
    }));
  }

  /** Load the current persisted proposal for display (e.g. after a swap). */
  async loadProposal(telegramUserId: string): Promise<CartProposal> {
    this.validateTelegramUserId(telegramUserId);
    const session = await this.prisma.conversationSession.findUnique({
      where: { telegramUserId },
    });
    const root = this.record(session?.contextJson);
    const agent = this.record(root['agent']);
    const raw = agent['cartProposal'];
    if (!this.isRecord(raw)) {
      throw new ConflictException(
        'Chưa có đề xuất giỏ hàng. Dùng /shop để tạo đề xuất.',
      );
    }
    return this.parseStoredProposal(raw);
  }

  // ── Persistence ──────────────────────────────────────────────────────────

  private async persistProposal(
    telegramUserId: string,
    proposal: CartProposal,
  ): Promise<void> {
    const session = await this.prisma.conversationSession.upsert({
      where: { telegramUserId },
      create: { telegramUserId, state: 'IDLE', contextJson: {} },
      update: {},
    });
    const root = this.record(session.contextJson);
    const agent = this.record(root['agent']);

    const serialized = {
      items: proposal.items.map((item) => ({
        ingredient: item.ingredient,
        quantity: item.quantity,
        unit: item.unit,
        usedIn: item.usedIn,
        selectedProduct: item.selectedProduct,
        alternatives: item.alternatives,
      })),
      unmatched: proposal.unmatched,
    };

    await this.prisma.conversationSession.update({
      where: { telegramUserId },
      data: {
        contextJson: this.toInputJsonObject({
          ...root,
          agent: { ...agent, cartProposal: serialized },
        }),
      },
    });
  }

  // ── Shopping list loader ─────────────────────────────────────────────────

  private async loadShoppingList(
    telegramUserId: string,
  ): Promise<ShoppingListItem[]> {
    const session = await this.prisma.conversationSession.findUnique({
      where: { telegramUserId },
    });
    const root = this.record(session?.contextJson);
    const agent = this.record(root['agent']);

    if (agent['state'] !== 'SHOPPING_LIST_READY') {
      throw new ConflictException(
        'Chưa có shopping list. Dùng /meal để gợi ý và chọn món trước.',
      );
    }

    const rawList = agent['shoppingList'];
    if (!Array.isArray(rawList) || rawList.length === 0) {
      throw new ConflictException(
        'Shopping list trống. Dùng /meal để gợi ý và chọn món trước.',
      );
    }

    return rawList.map((raw) => this.parseShoppingListItem(raw));
  }

  // ── Parsers ──────────────────────────────────────────────────────────────

  private parseStoredProposal(raw: Record<string, unknown>): CartProposal {
    const rawItems = raw['items'];
    const rawUnmatched = raw['unmatched'];
    if (!Array.isArray(rawItems) || !Array.isArray(rawUnmatched)) {
      throw new ConflictException('Stored cart proposal has an invalid shape.');
    }
    return {
      items: rawItems.map((item) => this.parseStoredProposalItem(item)),
      unmatched: rawUnmatched.map((item) => this.parseStoredUnmatched(item)),
    };
  }

  private parseStoredProposalItem(raw: unknown): CartProposalItem {
    const item = this.record(raw);
    const ingredient = item['ingredient'];
    const quantity = item['quantity'];
    const unit = item['unit'];
    const usedIn = item['usedIn'];
    const selectedProduct = item['selectedProduct'];
    const alternatives = item['alternatives'];
    if (
      typeof ingredient !== 'string' ||
      typeof quantity !== 'number' ||
      typeof unit !== 'string' ||
      !Array.isArray(usedIn) ||
      !this.isRecord(selectedProduct) ||
      !Array.isArray(alternatives)
    ) {
      throw new ConflictException(
        'Stored cart proposal item has an invalid shape.',
      );
    }
    return {
      ingredient,
      quantity,
      unit,
      usedIn: usedIn.filter((v): v is string => typeof v === 'string'),
      selectedProduct: this.parseStoredProduct(selectedProduct),
      alternatives: alternatives
        .filter((p) => this.isRecord(p))
        .map((p) => this.parseStoredProduct(p as Record<string, unknown>)),
    };
  }

  private parseStoredUnmatched(raw: unknown): UnmatchedItem {
    const item = this.record(raw);
    const ingredient = item['ingredient'];
    const quantity = item['quantity'];
    const unit = item['unit'];
    if (
      typeof ingredient !== 'string' ||
      typeof quantity !== 'number' ||
      typeof unit !== 'string'
    ) {
      throw new ConflictException(
        'Stored unmatched item has an invalid shape.',
      );
    }
    return { ingredient, quantity, unit };
  }

  private parseShoppingListItem(raw: unknown): ShoppingListItem {
    const item = this.record(raw);
    const name = item['name'];
    const quantity = item['quantity'];
    const unit = item['unit'];
    const usedIn = item['usedIn'];
    if (
      typeof name !== 'string' ||
      typeof quantity !== 'number' ||
      typeof unit !== 'string' ||
      !Array.isArray(usedIn)
    ) {
      throw new ConflictException(
        'Shopping list item có định dạng không hợp lệ.',
      );
    }
    return {
      name,
      quantity,
      unit,
      usedIn: usedIn.filter((v): v is string => typeof v === 'string'),
    };
  }

  private parseStoredProduct(raw: Record<string, unknown>): BhxProduct {
    const productId = raw['productId'];
    const name = raw['name'];
    const productType = raw['productType'];
    const scenario = raw['scenario'];
    const price = raw['price'];
    if (
      typeof productId !== 'number' ||
      typeof name !== 'string' ||
      typeof productType !== 'number' ||
      typeof scenario !== 'number' ||
      typeof price !== 'number'
    ) {
      throw new ConflictException('Stored product has an invalid shape.');
    }
    const avatarUrl =
      typeof raw['avatarUrl'] === 'string' && raw['avatarUrl'].startsWith('https://')
        ? raw['avatarUrl']
        : undefined;
    return { productId, name, productType, scenario, price, ...(avatarUrl ? { avatarUrl } : {}) };
  }

  // ── JSON helpers ─────────────────────────────────────────────────────────

  private toInputJsonObject(
    value: Record<string, unknown>,
  ): Prisma.InputJsonObject {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, v === null ? null : this.toInputJsonValue(v)]);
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
    throw new BadRequestException('Context contains a non-JSON value');
  }

  private record(value: unknown): Record<string, unknown> {
    return this.isRecord(value) ? value : {};
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return (
      typeof value === 'object' && value !== null && !Array.isArray(value)
    );
  }

  private validateTelegramUserId(telegramUserId: string): void {
    if (!/^\d{1,32}$/.test(telegramUserId)) {
      throw new BadRequestException(
        'telegramUserId must be a numeric Telegram ID',
      );
    }
  }
}
