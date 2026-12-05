import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  RefreshControl,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { usePlaceholderColor } from '@/components/PasswordInput';
import { useLanguage } from '@/lib/i18n';
import { onSupportNotification } from '@/lib/notifications';
import {
  closeSupportRequest,
  getSupportThread,
  sendSupportMessage,
  type SupportMessage,
  type SupportRequest,
} from '@/lib/support';

const STATUS_STYLES = {
  waiting: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  answered: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  closed: 'bg-slate-200 text-slate-700 dark:bg-zinc-800 dark:text-slate-300',
} as const;

export default function SupportThreadScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const headerHeight = useHeaderHeight();
  const { errorMessage, t } = useLanguage();
  const placeholderColor = usePlaceholderColor();
  const listRef = useRef<FlatList<SupportMessage>>(null);
  const [request, setRequest] = useState<SupportRequest | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [isCurator, setIsCurator] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);

  const load = useCallback(async (refresh = false) => {
    if (!id) return;
    if (refresh) setIsRefreshing(true);
    setLoadError(null);
    try {
      const result = await getSupportThread(id);
      setRequest(result.request);
      setMessages(result.messages);
      setIsCurator(result.isCurator);
    } catch (error) {
      setLoadError(error);
    } finally {
      setIsRefreshing(false);
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  useEffect(() => onSupportNotification(() => void load()), [load]);

  async function handleSend() {
    const message = draft.trim();
    if (!id || !message || isSending) return;
    setIsSending(true);
    setActionError(null);
    try {
      const result = await sendSupportMessage(id, message);
      setDraft('');
      setMessages((current) => [...current, result.message]);
      setRequest((current) => (current ? { ...current, status: result.status } : current));
      requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: true }));
    } catch (error) {
      setActionError(error);
    } finally {
      setIsSending(false);
    }
  }

  async function handleClose() {
    if (!id || isClosing) return;
    setIsClosing(true);
    setActionError(null);
    try {
      await closeSupportRequest(id);
      setRequest((current) => (current ? { ...current, status: 'closed' } : current));
    } catch (error) {
      setActionError(error);
    } finally {
      setIsClosing(false);
    }
  }

  const requesterLine = request?.requester
    ? [request.requester.name, request.requester.email].filter(Boolean).join(' · ') ||
      t('support.unknownRequester')
    : null;
  const reason = request?.aiReason ? t(`support.reason.${request.aiReason}`) : t('support.direct');

  return (
    <SafeAreaView className="flex-1 bg-slate-50 dark:bg-zinc-950" edges={['left', 'right', 'bottom']}>
      {/* Edge-to-edge Android doesn't resize for the keyboard, so pad on both platforms.
          The offset is this screen's real header height (it includes the status bar). */}
      <KeyboardAvoidingView
        behavior="padding"
        className="w-full max-w-3xl flex-1 self-center"
        keyboardVerticalOffset={headerHeight}>
        {request ? (
          <View className="border-b border-slate-200 px-5 py-3 dark:border-zinc-800">
            <View className="flex-row items-center justify-between gap-3">
              <Text className={`self-start overflow-hidden rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLES[request.status]}`}>
                {t(`support.status.${request.status}`)}
              </Text>
              {isCurator && request.status !== 'closed' ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: isClosing }}
                  className="min-h-11 justify-center px-2 active:opacity-75"
                  disabled={isClosing}
                  onPress={() => void handleClose()}>
                  <Text className="text-sm font-medium text-brand-700 dark:text-brand-300">
                    {isClosing ? t('support.closing') : t('support.close')}
                  </Text>
                </Pressable>
              ) : null}
            </View>
            {requesterLine ? (
              <Text className="mt-1 text-sm font-medium text-slate-800 dark:text-slate-200">{requesterLine}</Text>
            ) : null}
            <Text className="mt-1 text-xs text-slate-500 dark:text-slate-400">{reason}</Text>
          </View>
        ) : null}

        {loadError ? (
          <View className="px-5 pt-4">
            <Text accessibilityRole="alert" className="text-sm text-red-700 dark:text-red-300">
              {errorMessage(loadError, 'support.loadFailed')}
            </Text>
            <Pressable accessibilityRole="button" className="mt-2 min-h-11 justify-center self-start px-2" onPress={() => void load()}>
              <Text className="font-medium text-brand-700 dark:text-brand-300">{t('common.retry')}</Text>
            </Pressable>
          </View>
        ) : null}

        <FlatList
          ref={listRef}
          className="flex-1"
          contentContainerStyle={{ padding: 20 }}
          data={messages}
          keyExtractor={(item) => item.id}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => void load(true)} />}
          renderItem={({ item }) => {
            const author = item.mine
              ? t('support.you')
              : item.senderRole === 'curator'
                ? t('support.supportTeam')
                : request?.requester?.name || t('support.unknownRequester');
            return (
              <View className={`mb-3 max-w-[88%] ${item.mine ? 'self-end items-end' : 'self-start items-start'}`}>
                <Text className="mb-1 text-xs text-slate-500 dark:text-slate-400">
                  {author} · {new Date(item.createdAt).toLocaleString()}
                </Text>
                <View
                  className={`rounded-2xl px-4 py-3 ${
                    item.mine
                      ? 'rounded-tr-sm bg-brand-600'
                      : 'rounded-tl-sm border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900'
                  }`}>
                  <Text className={`text-sm leading-5 ${item.mine ? 'text-white' : 'text-slate-800 dark:text-slate-100'}`}>
                    {item.body}
                  </Text>
                </View>
              </View>
            );
          }}
        />

        <View className="border-t border-slate-200 bg-white px-5 py-3 dark:border-zinc-800 dark:bg-zinc-900">
          {request?.status === 'closed' ? (
            <Text className="mb-2 text-xs text-slate-500 dark:text-slate-400">{t('support.closedNote')}</Text>
          ) : null}
          {actionError ? (
            <Text accessibilityRole="alert" className="mb-2 text-sm text-red-700 dark:text-red-300">
              {errorMessage(actionError, 'support.sendFailed')}
            </Text>
          ) : null}
          <View className="min-h-12 flex-row items-center rounded-2xl border border-slate-300 bg-slate-50 pl-4 pr-2 dark:border-zinc-700 dark:bg-zinc-800">
            <TextInput
              accessibilityLabel={t('support.replyPlaceholder')}
              className="max-h-28 min-h-11 flex-1 py-3 text-sm text-slate-900 dark:text-slate-100"
              editable={!isSending}
              maxLength={4000}
              multiline
              onChangeText={setDraft}
              placeholder={t('support.replyPlaceholder')}
              placeholderTextColor={placeholderColor}
              value={draft}
            />
            <Pressable
              accessibilityLabel={t('support.send')}
              accessibilityRole="button"
              className={`ml-2 min-h-11 justify-center rounded-xl px-4 ${draft.trim() && !isSending ? 'bg-brand-600 active:opacity-75' : 'bg-slate-300 dark:bg-zinc-700'}`}
              disabled={!draft.trim() || isSending}
              onPress={() => void handleSend()}>
              <Text className="text-sm font-semibold text-white">
                {isSending ? t('support.sending') : t('support.send')}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
