import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { JwtPayload } from '../auth/types/jwt-payload.type.js';
import { ConversationsService } from './conversations.service.js';
import { SendMessageDto } from './dto/send-message.dto.js';
import { ConversationsGateway } from './conversations.gateway.js';

@Controller('conversations')
@UseGuards(JwtAuthGuard)
export class ConversationsController {
  constructor(
    private readonly conversationsService: ConversationsService,
    private readonly conversationsGateway: ConversationsGateway,
  ) {}

  @Get(':relationId/messages')
  listMessages(
    @Param('relationId', new ParseUUIDPipe()) relationId: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.conversationsService.listMessages(relationId, user);
  }

  @Post(':relationId/messages')
  async sendMessage(
    @Param('relationId', new ParseUUIDPipe()) relationId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: SendMessageDto,
  ) {
    const message = await this.conversationsService.sendMessage(
      relationId,
      user,
      dto,
    );

    this.conversationsGateway.broadcastNewMessage(relationId, message);

    return message;
  }

  @Get()
  listRelations(@CurrentUser() user: JwtPayload) {
    return this.conversationsService.listRelations(user);
  }
}
