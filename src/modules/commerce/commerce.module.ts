import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BhxModule } from '../bhx/bhx.module';
import { CommerceWorkflowService } from './commerce-workflow.service';

@Module({
  imports: [AuthModule, BhxModule],
  providers: [CommerceWorkflowService],
  exports: [CommerceWorkflowService],
})
export class CommerceModule {}
