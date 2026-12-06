import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { JwtPayload } from '../auth/types/jwt-payload.type.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { SendMessageDto } from './dto/send-message.dto.js';

@Injectable()
export class ConversationsService {
  constructor(private readonly prisma: PrismaService) {}

  async getActiveRelation(relationId: string, user: JwtPayload) {
    let where:
      | { id: string; status: 'ACTIVE'; psychologistId: string }
      | { id: string; status: 'ACTIVE'; clientId: string };

    if (user.role === 'PSYCHOLOGIST') {
      where = {
        id: relationId,
        status: 'ACTIVE',
        psychologistId: user.sub,
      };
    } else if (user.role === 'CLIENT') {
      where = {
        id: relationId,
        status: 'ACTIVE',
        clientId: user.sub,
      };
    } else {
      throw new ForbiddenException('This account cannot access messages');
    }

    const relation = await this.prisma.therapistClientRelation.findFirst({
      where,
      select: { id: true },
    });

    if (!relation) {
      throw new NotFoundException('Active relationship not found');
    }

    return relation;
  }

  async listMessages(relationId: string, user: JwtPayload) {
    const relation = await this.getActiveRelation(relationId, user);

    const conversation = await this.prisma.conversation.upsert({
      where: { relationId: relation.id },
      create: { relationId: relation.id },
      update: {},
      select: { id: true },
    });

    const latestMessages = await this.prisma.message.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        senderId: true,
        content: true,
        createdAt: true,
        readAt: true,
      },
    });

    return {
      conversationId: conversation.id,
      messages: latestMessages.reverse(),
    };
  }

  async sendMessage(relationId: string, user: JwtPayload, dto: SendMessageDto) {
    const content = dto.content.trim();

    if (!content) {
      throw new BadRequestException('Message content cannot be empty');
    }

    const relation = await this.getActiveRelation(relationId, user);

    const conversation = await this.prisma.conversation.upsert({
      where: { relationId: relation.id },
      create: { relationId: relation.id },
      update: {},
      select: { id: true },
    });

    return this.prisma.message.create({
      data: {
        conversationId: conversation.id,
        senderId: user.sub,
        content,
      },
      select: {
        id: true,
        senderId: true,
        content: true,
        createdAt: true,
        readAt: true,
      },
    });
  }

  async listRelations(user: JwtPayload) {
    if (user.role === 'PSYCHOLOGIST') {
      return this.prisma.therapistClientRelation.findMany({
        where: {
          psychologistId: user.sub,
          status: 'ACTIVE',
        },
        orderBy: { updatedAt: 'desc' },
        select: {
          id: true,
          psychologist: {
            select: {
              id: true,
              email: true,
              profile: {
                select: {
                  firstName: true,
                  lastName: true,
                },
              },
            },
          },
          client: {
            select: {
              id: true,
              email: true,
              profile: {
                select: {
                  firstName: true,
                  lastName: true,
                },
              },
            },
          },
        },
      });
    }

    if (user.role === 'CLIENT') {
      return this.prisma.therapistClientRelation.findMany({
        where: {
          clientId: user.sub,
          status: 'ACTIVE',
        },
        orderBy: { updatedAt: 'desc' },
        select: {
          id: true,
          psychologist: {
            select: {
              id: true,
              email: true,
              profile: {
                select: {
                  firstName: true,
                  lastName: true,
                },
              },
            },
          },
          client: {
            select: {
              id: true,
              email: true,
              profile: {
                select: {
                  firstName: true,
                  lastName: true,
                },
              },
            },
          },
        },
      });
    }

    throw new ForbiddenException('This account cannot access conversations');
  }
}
