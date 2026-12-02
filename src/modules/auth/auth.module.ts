import { Module } from '@nestjs/common';
import { BhxModule } from '../bhx/bhx.module';
import { BhxAuthService } from './bhx-auth.service';
import { CredentialCryptoService } from './credential-crypto.service';

@Module({
  imports: [BhxModule],
  providers: [BhxAuthService, CredentialCryptoService],
  exports: [BhxAuthService],
})
export class AuthModule {}
