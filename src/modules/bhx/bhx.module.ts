import { Module } from '@nestjs/common';
import { BHX_AUTH_PORT } from './bhx-auth.contract';
import { BhxAuthHttpAdapter } from './bhx-auth-http.adapter';
import { BHX_COMMERCE_PORT } from './bhx-commerce.contract';
import { BhxCommerceHttpAdapter } from './bhx-commerce-http.adapter';
import { UnconfiguredBhxCommerceAdapter } from './unconfigured-bhx-commerce.adapter';

@Module({
  providers: [
    BhxAuthHttpAdapter,
    {
      provide: BHX_AUTH_PORT,
      useExisting: BhxAuthHttpAdapter,
    },
    UnconfiguredBhxCommerceAdapter,
    BhxCommerceHttpAdapter,
    {
      provide: BHX_COMMERCE_PORT,
      useExisting: BhxCommerceHttpAdapter,
    },
  ],
  exports: [BHX_AUTH_PORT, BHX_COMMERCE_PORT],
})
export class BhxModule {}
