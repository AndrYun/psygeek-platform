import { apiFetch } from '@/shared/api/http';

export type ConversationPerson = {
  id: string;
  email: string;
  profile: {
    firstName: string | null;
    lastName: string | null;
  } | null;
};

export type ConversationRelation = {
  id: string;
  psychologist: ConversationPerson;
  client: ConversationPerson;
};

export type ConversationMessage = {
  id: string;
  senderId: string;
  content: string;
  createdAt: string;
  readAt: string | null;
};

export type ConversationHistory = {
  conversationId: string;
  messages: ConversationMessage[];
};

export function getConversationRelations() {
  return apiFetch<ConversationRelation[]>('/conversations', {
    auth: true,
  });
}

export function getMessages(relationId: string) {
  return apiFetch<ConversationHistory>(
    `/conversations/${relationId}/messages`,
    { auth: true }
  );
}

export function sendMessage(relationId: string, content: string) {
  return apiFetch<ConversationMessage>(
    `/conversations/${relationId}/messages`,
    {
      method: 'POST',
      auth: true,
      body: JSON.stringify({ content }),
    }
  );
}
