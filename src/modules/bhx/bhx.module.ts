import { Module } from '@nestjs/common';
import { BHX_COMMERCE_PORT } from './bhx-commerce.contract';
import { UnconfiguredBhxCommerceAdapter } from './unconfigured-bhx-commerce.adapter';

@Module({
  providers: [
    UnconfiguredBhxCommerceAdapter,
    {
      provide: BHX_COMMERCE_PORT,
      useExisting: UnconfiguredBhxCommerceAdapter,
    },
  ],
  exports: [BHX_COMMERCE_PORT],
})
export class BhxModule {}
