import { Module } from '@nestjs/common';
import { BhxModule } from '../bhx/bhx.module';
import { CommerceWorkflowService } from './commerce-workflow.service';

@Module({
  imports: [BhxModule],
  providers: [CommerceWorkflowService],
  exports: [CommerceWorkflowService],
})
export class CommerceModule {}
