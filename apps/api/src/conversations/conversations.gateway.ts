import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { isUUID } from 'class-validator';
import type { Server, Socket } from 'socket.io';
import type { JwtPayload } from '../auth/types/jwt-payload.type.js';
import { ConversationsService } from './conversations.service.js';

type JoinPayload = {
  relationId?: string;
};

type SendPayload = {
  relationId?: string;
  content?: string;
};

@WebSocketGateway({
  namespace: '/chat',
  cors: {
    origin: process.env.FRONTEND_URL ?? 'http://localhost:3000',
    credentials: true,
  },
})
export class ConversationsGateway implements OnGatewayConnection {
  @WebSocketServer()
  private server!: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly conversationsService: ConversationsService,
  ) {}

  async handleConnection(client: Socket) {
    const token = client.handshake.auth?.token;

    if (typeof token !== 'string' || !token) {
      client.disconnect(true);
      return;
    }

    try {
      const secret = process.env.JWT_SECRET;

      if (!secret) {
        client.disconnect(true);
        return;
      }

      const user = await this.jwtService.verifyAsync<JwtPayload>(token, {
        secret,
      });

      if (!user.sub || !user.role) {
        client.disconnect(true);
        return;
      }

      client.data.user = user;
    } catch {
      client.disconnect(true);
    }
  }

  @SubscribeMessage('conversation:join')
  async joinConversation(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: JoinPayload,
  ) {
    const relationId = payload?.relationId;

    if (typeof relationId !== 'string' || !isUUID(relationId)) {
      client.emit('conversation:error', {
        message: 'Invalid relationship ID',
      });
      return;
    }

    try {
      const user = client.data.user as JwtPayload;

      await this.conversationsService.getActiveRelation(relationId, user);

      const room = this.getRoomName(relationId);
      await client.join(room);

      client.emit('conversation:joined', { relationId });
    } catch {
      client.emit('conversation:error', {
        message: 'Active relationship not found or access denied',
      });
    }
  }

  @SubscribeMessage('conversation:send-message')
  async sendMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: SendPayload,
  ) {
    const relationId = payload?.relationId;
    const content = payload?.content;

    if (
      typeof relationId !== 'string' ||
      !isUUID(relationId) ||
      typeof content !== 'string'
    ) {
      client.emit('conversation:error', {
        message: 'Invalid message payload',
      });
      return;
    }

    try {
      const user = client.data.user as JwtPayload;

      // sendMessage повторно проверяет активную связь и права пользователя.
      const message = await this.conversationsService.sendMessage(
        relationId,
        user,
        { content },
      );

      this.broadcastNewMessage(relationId, message);
    } catch {
      client.emit('conversation:error', {
        message: 'Could not send message',
      });
    }
  }

  private getRoomName(relationId: string) {
    return `relation:${relationId}`;
  }

  broadcastNewMessage(relationId: string, message: object) {
    this.server
      .to(this.getRoomName(relationId))
      .emit('conversation:new-message', { relationId, message });
  }
}
