import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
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
  createSupportRequest,
  listSupportRequests,
  type SupportRequest,
  type SupportStatus,
} from '@/lib/support';

const STATUS_STYLES: Record<SupportStatus, string> = {
  waiting: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  answered: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  closed: 'bg-slate-200 text-slate-700 dark:bg-zinc-800 dark:text-slate-300',
};

function StatusBadge({ status }: { status: SupportStatus }) {
  const { t } = useLanguage();
  return (
    <Text className={`self-start overflow-hidden rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLES[status]}`}>
      {t(`support.status.${status}`)}
    </Text>
  );
}

function RequestRow({ request, isCurator }: { request: SupportRequest; isCurator: boolean }) {
  const { t } = useLanguage();
  const reason = request.aiReason ? t(`support.reason.${request.aiReason}`) : t('support.direct');
  const requester = request.requester?.name || request.requester?.email || t('support.unknownRequester');

  return (
    <Pressable
      accessibilityRole="button"
      className="mb-3 rounded-2xl border border-slate-200 bg-white p-4 active:opacity-75 dark:border-zinc-800 dark:bg-zinc-900"
      onPress={() => router.push(`/support/${encodeURIComponent(request.id)}` as Href)}>
      <View className="flex-row items-center justify-between gap-3">
        <StatusBadge status={request.status} />
        <Text className="text-xs text-slate-500 dark:text-slate-400">
          {new Date(request.lastMessageAt).toLocaleDateString()}
        </Text>
      </View>
      <Text numberOfLines={2} className="mt-2 text-sm font-medium leading-5 text-slate-900 dark:text-slate-100">
        {request.question}
      </Text>
      <Text numberOfLines={1} className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        {isCurator ? `${requester} · ${reason}` : reason}
      </Text>
    </Pressable>
  );
}

export default function SupportScreen() {
  const { errorMessage, language, t } = useLanguage();
  const placeholderColor = usePlaceholderColor();
  const [requests, setRequests] = useState<SupportRequest[]>([]);
  const [isCurator, setIsCurator] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [isComposing, setIsComposing] = useState(false);
  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<unknown>(null);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setIsRefreshing(true);
    setLoadError(null);
    try {
      const result = await listSupportRequests();
      setRequests(result.requests);
      setIsCurator(result.isCurator);
    } catch (error) {
      setLoadError(error);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  // Refresh whenever the tab is opened, and when a support notification arrives.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  useEffect(() => onSupportNotification(() => void load()), [load]);

  async function handleSend() {
    const message = draft.trim();
    if (!message || isSending) return;
    setIsSending(true);
    setSendError(null);
    try {
      const { request } = await createSupportRequest({ message, origin: 'direct', language });
      setDraft('');
      setIsComposing(false);
      await load();
      router.push(`/support/${encodeURIComponent(request.id)}` as Href);
    } catch (error) {
      setSendError(error);
    } finally {
      setIsSending(false);
    }
  }

  return (
    <SafeAreaView className="flex-1 bg-slate-50 dark:bg-zinc-950" edges={['top', 'left', 'right']}>
      {/* Edge-to-edge Android doesn't resize for the keyboard, so pad on both platforms. */}
      <KeyboardAvoidingView behavior="padding" className="flex-1">
      <View className="w-full max-w-3xl flex-1 self-center px-5 pt-4">
        <Text className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          {isCurator ? t('support.inboxTitle') : t('support.title')}
        </Text>
        <Text className="mt-1 text-sm leading-5 text-slate-600 dark:text-slate-300">
          {isCurator ? t('support.inboxSubtitle') : t('support.userSubtitle')}
        </Text>

        {!isCurator && !isLoading ? (
          isComposing ? (
            <View className="mt-4 rounded-2xl border border-slate-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
              <TextInput
                accessibilityLabel={t('support.newMessage')}
                autoFocus
                className="min-h-24 text-base text-slate-900 dark:text-white"
                maxLength={4000}
                multiline
                onChangeText={setDraft}
                placeholder={t('support.newMessagePlaceholder')}
                placeholderTextColor={placeholderColor}
                textAlignVertical="top"
                value={draft}
              />
              {sendError ? (
                <Text accessibilityRole="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">
                  {errorMessage(sendError, 'support.sendFailed')}
                </Text>
              ) : null}
              <View className="mt-2 flex-row justify-end gap-2">
                <Pressable
                  accessibilityRole="button"
                  className="min-h-11 justify-center px-3 active:opacity-75"
                  onPress={() => {
                    setIsComposing(false);
                    setSendError(null);
                  }}>
                  <Text className="text-sm text-slate-600 dark:text-slate-300">{t('common.cancel')}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !draft.trim() || isSending }}
                  className={`min-h-11 justify-center rounded-xl px-4 ${draft.trim() && !isSending ? 'bg-brand-600 active:opacity-75' : 'bg-slate-300 dark:bg-zinc-700'}`}
                  disabled={!draft.trim() || isSending}
                  onPress={() => void handleSend()}>
                  <Text className="text-sm font-semibold text-white">
                    {isSending ? t('support.sending') : t('support.send')}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              className="mt-4 min-h-11 items-center justify-center self-start rounded-xl bg-brand-600 px-4 active:opacity-75"
              onPress={() => setIsComposing(true)}>
              <Text className="text-sm font-semibold text-white">{t('support.newMessage')}</Text>
            </Pressable>
          )
        ) : null}

        {loadError ? (
          <View className="mt-4">
            <Text accessibilityRole="alert" className="text-sm text-red-700 dark:text-red-300">
              {errorMessage(loadError, 'support.loadFailed')}
            </Text>
            <Pressable
              accessibilityRole="button"
              className="mt-2 min-h-11 justify-center self-start px-2"
              onPress={() => void load()}>
              <Text className="font-medium text-brand-700 dark:text-brand-300">{t('common.retry')}</Text>
            </Pressable>
          </View>
        ) : null}

        {isLoading ? (
          <Text className="mt-6 text-sm text-slate-600 dark:text-slate-300">{t('support.loading')}</Text>
        ) : (
          <FlatList
            className="mt-4"
            contentContainerStyle={{ paddingBottom: 24 }}
            data={requests}
            keyExtractor={(item) => item.id}
            ListEmptyComponent={
              <Text className="py-6 text-sm text-slate-600 dark:text-slate-300">
                {isCurator ? t('support.inboxEmpty') : t('support.empty')}
              </Text>
            }
            refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => void load(true)} />}
            renderItem={({ item }) => <RequestRow request={item} isCurator={isCurator} />}
          />
        )}
      </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
