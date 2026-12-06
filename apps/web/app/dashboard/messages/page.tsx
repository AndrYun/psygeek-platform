'use client';

import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { useDashboardUser } from '@/features/dashboard/model/dashboard-user-context';
import {
  getConversationRelations,
  getMessages,
  sendMessage,
  type ConversationMessage,
  type ConversationPerson,
  type ConversationRelation,
} from '@/features/conversations/api/conversations-api';
import { io } from 'socket.io-client';
import { getAccessToken } from '@/shared/lib/token';

type MobileView = 'list' | 'chat';

type RealtimeStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

type RealtimeMessageEvent = {
  relationId: string;
  message: ConversationMessage;
};

function getPersonName(person: ConversationPerson) {
  const name = [person.profile?.firstName, person.profile?.lastName]
    .filter(Boolean)
    .join(' ');

  return name || person.email;
}

function getInitials(person: ConversationPerson) {
  const name = [person.profile?.firstName, person.profile?.lastName]
    .filter(Boolean)
    .join(' ');

  if (!name) return person.email.slice(0, 1).toUpperCase();

  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.slice(0, 1).toUpperCase())
    .join('');
}

function formatMessageTime(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '';

  return new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function formatMessageDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '';

  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

function getOtherPerson(relation: ConversationRelation, currentUserId: string) {
  return relation.psychologist.id === currentUserId
    ? relation.client
    : relation.psychologist;
}

function getDateKey(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '';

  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export default function MessagesPage() {
  const user = useDashboardUser();
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const [relations, setRelations] = useState<ConversationRelation[]>([]);
  const [selectedRelationId, setSelectedRelationId] = useState('');
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [content, setContent] = useState('');
  const [mobileView, setMobileView] = useState<MobileView>('list');

  const [isLoadingRelations, setIsLoadingRelations] = useState(true);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isSending, setIsSending] = useState(false);

  const [relationsError, setRelationsError] = useState('');
  const [messagesError, setMessagesError] = useState('');
  const [realtimeStatus, setRealtimeStatus] =
    useState<RealtimeStatus>('disconnected');

  const selectedRelation = relations.find(
    (relation) => relation.id === selectedRelationId
  );

  const otherPerson = selectedRelation
    ? getOtherPerson(selectedRelation, user.id)
    : null;

  useEffect(() => {
    let cancelled = false;

    async function loadRelations() {
      setIsLoadingRelations(true);
      setRelationsError('');

      try {
        const result = await getConversationRelations();

        if (cancelled) return;

        setRelations(result);
        setSelectedRelationId((currentId) => {
          if (
            currentId &&
            result.some((relation) => relation.id === currentId)
          ) {
            return currentId;
          }

          return result[0]?.id ?? '';
        });
      } catch (error) {
        if (!cancelled) {
          setRelationsError(
            error instanceof Error
              ? error.message
              : 'Не удалось загрузить список диалогов.'
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoadingRelations(false);
        }
      }
    }

    void loadRelations();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedRelationId) {
      setMessages([]);
      setMessagesError('');
      setIsLoadingMessages(false);
      return;
    }

    let cancelled = false;

    async function loadMessages() {
      setMessages([]);
      setMessagesError('');
      setIsLoadingMessages(true);

      try {
        const result = await getMessages(selectedRelationId);

        if (!cancelled) {
          setMessages((current) => mergeMessages(current, result.messages));
        }
      } catch (error) {
        if (!cancelled) {
          setMessagesError(
            error instanceof Error
              ? error.message
              : 'Не удалось загрузить сообщения.'
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoadingMessages(false);
        }
      }
    }

    void loadMessages();

    return () => {
      cancelled = true;
    };
  }, [selectedRelationId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'end',
    });
  }, [messages]);

  useEffect(() => {
    if (!selectedRelationId) {
      setRealtimeStatus('disconnected');
      return;
    }

    const token = getAccessToken();
    const apiUrl = process.env.NEXT_PUBLIC_API_URL;

    if (!token || !apiUrl) {
      setRealtimeStatus('error');
      return;
    }

    const socket = io(`${apiUrl.replace(/\/+$/, '')}/chat`, {
      auth: { token },
    });

    setRealtimeStatus('connecting');

    function joinSelectedConversation() {
      socket.emit('conversation:join', {
        relationId: selectedRelationId,
      });
    }

    function handleJoined(payload: { relationId: string }) {
      if (payload.relationId === selectedRelationId) {
        setRealtimeStatus('connected');
      }
    }

    function handleNewMessage(event: RealtimeMessageEvent) {
      if (event.relationId !== selectedRelationId) return;

      setMessages((current) => mergeMessages(current, [event.message]));
    }

    function handleSocketError() {
      setRealtimeStatus('error');
    }

    function handleDisconnect() {
      setRealtimeStatus('disconnected');
    }

    socket.on('connect', joinSelectedConversation);
    socket.on('conversation:joined', handleJoined);
    socket.on('conversation:new-message', handleNewMessage);
    socket.on('conversation:error', handleSocketError);
    socket.on('connect_error', handleSocketError);
    socket.on('disconnect', handleDisconnect);

    return () => {
      socket.off('connect', joinSelectedConversation);
      socket.off('conversation:joined', handleJoined);
      socket.off('conversation:new-message', handleNewMessage);
      socket.off('conversation:error', handleSocketError);
      socket.off('connect_error', handleSocketError);
      socket.off('disconnect', handleDisconnect);
      socket.disconnect();
    };
  }, [selectedRelationId]);

  function selectConversation(relationId: string) {
    setSelectedRelationId(relationId);
    setMobileView('chat');
  }

  async function handleSend(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedContent = content.trim();

    if (!selectedRelationId || !trimmedContent || isSending) return;

    setMessagesError('');
    setIsSending(true);

    try {
      const sentMessage = await sendMessage(selectedRelationId, trimmedContent);

      setMessages((current) => mergeMessages(current, [sentMessage]));

      setContent('');
    } catch (error) {
      setMessagesError(
        error instanceof Error
          ? error.message
          : 'Не удалось отправить сообщение.'
      );
    } finally {
      setIsSending(false);
    }
  }

  function renderMessageList() {
    if (isLoadingMessages) {
      return (
        <div className="flex flex-1 items-center justify-center px-4 text-sm text-slate-500">
          Загружаем сообщения…
        </div>
      );
    }

    if (messagesError) {
      return (
        <div className="flex flex-1 items-center justify-center p-5">
          <p role="alert" className="max-w-md text-center text-sm text-red-700">
            {messagesError}
          </p>
        </div>
      );
    }

    if (messages.length === 0) {
      return (
        <div className="flex flex-1 items-center justify-center px-6 text-center">
          <div>
            <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-slate-100 text-xl">
              ✦
            </div>
            <p className="font-medium text-slate-800">Пока нет сообщений</p>
            <p className="mt-1 text-sm text-slate-500">
              Напишите первое сообщение в этом диалоге.
            </p>
          </div>
        </div>
      );
    }

    return (
      <div
        aria-live="polite"
        className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-5"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
          {messages.map((message, index) => {
            const isOwnMessage = message.senderId === user.id;
            const previousMessage = messages[index - 1];

            const showDate =
              !previousMessage ||
              getDateKey(previousMessage.createdAt) !==
                getDateKey(message.createdAt);

            return (
              <div key={message.id}>
                {showDate && (
                  <div className="my-3 flex justify-center">
                    <span className="rounded-full bg-white/80 px-3 py-1 text-xs text-slate-500 shadow-sm ring-1 ring-slate-200">
                      {formatMessageDate(message.createdAt)}
                    </span>
                  </div>
                )}

                <article
                  className={`flex min-w-0 ${
                    isOwnMessage ? 'justify-end' : 'justify-start'
                  }`}
                >
                  <div
                    className={`min-w-0 max-w-[88%] rounded-2xl px-3 py-2.5 shadow-sm sm:max-w-[75%] sm:px-4 ${
                      isOwnMessage
                        ? 'rounded-br-md bg-slate-900 text-white'
                        : 'rounded-bl-md border border-slate-200 bg-white text-slate-900'
                    }`}
                  >
                    <p className="whitespace-pre-wrap break-words text-sm leading-6 [overflow-wrap:anywhere]">
                      {message.content}
                    </p>

                    <time
                      dateTime={message.createdAt}
                      className={`mt-1 block text-right text-[11px] ${
                        isOwnMessage ? 'text-slate-300' : 'text-slate-400'
                      }`}
                    >
                      {formatMessageTime(message.createdAt)}
                    </time>
                  </div>
                </article>
              </div>
            );
          })}

          <div ref={messagesEndRef} />
        </div>
      </div>
    );
  }

  return (
    <section className="mx-auto w-full min-w-0 max-w-6xl">
      <div className="mb-5">
        <p className="mb-1 text-sm text-slate-500">Личный кабинет</p>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
          Сообщения
        </h1>
        <p className="mt-1 text-sm text-slate-600 sm:text-base">
          Переписка с участниками активных связей.
        </p>
      </div>

      {relationsError && (
        <p
          role="alert"
          className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {relationsError}
        </p>
      )}

      <div className="grid h-[min(72dvh,760px)] min-h-[380px] min-w-0 grid-cols-1 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm md:grid-cols-[minmax(220px,280px)_minmax(0,1fr)]">
        {/* Список диалогов: на телефоне показывается отдельно от чата */}
        <aside
          aria-label="Список диалогов"
          className={`min-h-0 min-w-0 flex-col border-slate-200 bg-white ${
            mobileView === 'chat' ? 'hidden' : 'flex'
          } border-r-0 md:flex md:border-r`}
        >
          <div className="border-b border-slate-200 px-4 py-4">
            <h2 className="font-semibold text-slate-900">Диалоги</h2>
            <p className="mt-1 text-xs text-slate-500">
              {relations.length === 1
                ? '1 активный диалог'
                : `${relations.length} активных диалогов`}
            </p>
          </div>

          {isLoadingRelations ? (
            <div className="flex flex-1 items-center justify-center px-4 text-sm text-slate-500">
              Загружаем диалоги…
            </div>
          ) : relations.length === 0 ? (
            <div className="flex flex-1 items-center justify-center px-5 text-center">
              <div>
                <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-slate-100 text-xl">
                  ◌
                </div>
                <p className="font-medium text-slate-800">Диалогов пока нет</p>
                <p className="mt-1 text-sm text-slate-500">
                  Здесь появится переписка с психологом или клиентом.
                </p>
              </div>
            </div>
          ) : (
            <nav className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
              {relations.map((relation) => {
                const participant = getOtherPerson(relation, user.id);
                const isSelected = relation.id === selectedRelationId;

                return (
                  <button
                    key={relation.id}
                    type="button"
                    aria-current={isSelected ? 'true' : undefined}
                    onClick={() => selectConversation(relation.id)}
                    className={`mb-1 flex w-full min-w-0 items-center gap-3 rounded-xl px-3 py-3 text-left transition ${
                      isSelected
                        ? 'bg-slate-100'
                        : 'hover:bg-slate-50 active:bg-slate-100'
                    }`}
                  >
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-teal-100 text-sm font-semibold text-teal-900">
                      {getInitials(participant)}
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-900">
                        {getPersonName(participant)}
                      </span>
                      <span className="mt-1 block truncate text-xs text-slate-500">
                        {participant.email}
                      </span>
                    </span>
                  </button>
                );
              })}
            </nav>
          )}
        </aside>

        {/* Переписка */}
        <div
          className={`min-h-0 min-w-0 flex-col overflow-hidden bg-slate-50 ${
            mobileView === 'list' ? 'hidden' : 'flex'
          } md:flex`}
        >
          {selectedRelation && otherPerson ? (
            <>
              <header className="flex min-h-16 min-w-0 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-3 py-3 sm:px-5">
                <button
                  type="button"
                  onClick={() => setMobileView('list')}
                  aria-label="Вернуться к списку диалогов"
                  className="shrink-0 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 md:hidden"
                >
                  Назад
                </button>

                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-teal-100 text-sm font-semibold text-teal-900">
                  {getInitials(otherPerson)}
                </span>

                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-semibold text-slate-900">
                    {getPersonName(otherPerson)}
                  </h2>
                  <p className="truncate text-xs text-slate-500">
                    {otherPerson.email}
                  </p>
                  <p
                    className={`mt-1 text-xs ${
                      realtimeStatus === 'connected'
                        ? 'text-teal-700'
                        : realtimeStatus === 'error'
                        ? 'text-red-600'
                        : 'text-slate-500'
                    }`}
                  >
                    {realtimeStatus === 'connected'
                      ? 'Чат подключён'
                      : realtimeStatus === 'connecting'
                      ? 'Подключаем чат…'
                      : realtimeStatus === 'error'
                      ? 'Realtime недоступен'
                      : 'Нет realtime-соединения'}
                  </p>
                </div>
              </header>

              {renderMessageList()}

              <form
                onSubmit={handleSend}
                className="flex min-w-0 shrink-0 items-end gap-2 border-t border-slate-200 bg-white p-3 sm:gap-3 sm:p-4"
              >
                <label className="sr-only" htmlFor="message-content">
                  Текст сообщения
                </label>

                <textarea
                  id="message-content"
                  value={content}
                  onChange={(event) => setContent(event.target.value)}
                  onKeyDown={(event) => {
                    if (
                      event.key === 'Enter' &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                  maxLength={5000}
                  rows={1}
                  placeholder="Напишите сообщение…"
                  disabled={isSending}
                  className="max-h-32 min-h-11 min-w-0 flex-1 resize-y rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/10 disabled:bg-slate-50 sm:px-4"
                />

                <button
                  type="submit"
                  disabled={!content.trim() || isSending}
                  className="flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 text-sm font-medium text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50 sm:px-4"
                >
                  <span className="hidden sm:inline">
                    {isSending ? 'Отправка…' : 'Отправить'}
                  </span>
                  <span aria-hidden="true" className="text-lg sm:hidden">
                    ↑
                  </span>
                </button>
              </form>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center p-6 text-center">
              <div>
                <div className="mx-auto mb-3 flex size-14 items-center justify-center rounded-full bg-white text-2xl shadow-sm ring-1 ring-slate-200">
                  ✉
                </div>
                <p className="font-medium text-slate-800">Выберите диалог</p>
                <p className="mt-1 text-sm text-slate-500">
                  Выберите собеседника в списке, чтобы открыть переписку.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function mergeMessages(
  current: ConversationMessage[],
  incoming: ConversationMessage[]
) {
  const byId = new Map<string, ConversationMessage>();

  for (const message of [...current, ...incoming]) {
    byId.set(message.id, message);
  }

  return Array.from(byId.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}
