import { Injectable } from '@nestjs/common';
import { BhxProduct } from '../bhx/bhx-commerce.contract';
import { CommerceWorkflowService } from '../commerce/commerce-workflow.service';

export interface BhxSearchResult {
  keyword: string;
  products: BhxProduct[];
}

/**
 * Thin façade used by the agent module to search BHX products.
 * Delegates to the commerce workflow so the agent module has no direct
 * dependency on the BHX HTTP adapter.
 */
@Injectable()
export class BhxSearchTool {
  constructor(private readonly commerce: CommerceWorkflowService) {}

  async search(
    telegramUserId: string,
    keyword: string,
    pageSize = 5,
  ): Promise<BhxSearchResult> {
    const products = await this.commerce.searchProducts(
      telegramUserId,
      keyword,
      0,
      pageSize,
    );
    return { keyword, products };
  }

  async searchMany(
    telegramUserId: string,
    keywords: string[],
    pageSize = 5,
  ): Promise<BhxSearchResult[]> {
    const results: BhxSearchResult[] = [];
    for (const keyword of keywords) {
      results.push(await this.search(telegramUserId, keyword, pageSize));
    }
    return results;
  }
}
