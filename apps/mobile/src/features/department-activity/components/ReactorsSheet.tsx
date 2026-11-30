import type { PostReactor } from "@onnuri/shared";
import { useQuery } from "@tanstack/react-query";
import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";

import { AppSheet, type AppSheetRef } from "../../../shared/components/base/AppSheet";
import { Avatar } from "../../../shared/components/base/Avatar";
import { fetchReactors } from "../api";

export interface ReactorsSheetRef {
  /** 꾹 누른 이모지의 탭을 연 채로 창을 올린다 */
  open: (emoji: string) => void;
}

interface ReactorsSheetProps {
  postId: string;
}

// 이모지를 누른 사람 보기 (SCRUM-319) — 이모지 칩을 꾹 누르면 아래에서 올라온다.
// 위쪽 탭은 이 글에 달린 이모지들이고, 탭을 누르면 그 이모지를 누른 사람이 먼저 누른 순서로 나온다.
// 목록은 창을 열 때마다 새로 받는다 (그 사이 누가 더 눌렀을 수 있다).
export const ReactorsSheet = forwardRef<ReactorsSheetRef, ReactorsSheetProps>(
  function ReactorsSheet({ postId }, ref) {
    const { t } = useTranslation();
    const sheetRef = useRef<AppSheetRef>(null);
    const [opened, setOpened] = useState(false);
    const [selected, setSelected] = useState<string | null>(null);

    const { data, isLoading, isError, refetch } = useQuery({
      queryKey: ["team-activity-reactors", postId],
      queryFn: () => fetchReactors(postId),
      enabled: opened,
      staleTime: 0,
    });

    useImperativeHandle(ref, () => ({
      open: (emoji) => {
        setSelected(emoji);
        if (opened) void refetch();
        setOpened(true);
        sheetRef.current?.open();
      },
    }));

    const reactors: PostReactor[] = data ?? [];
    // 달린 순서대로 이모지 탭을 만든다.
    const emojis = [...new Set(reactors.map((row) => row.emoji))];
    // 꾹 누른 이모지를 그 사이 다들 취소했으면 첫 탭을 보여 준다.
    const active = selected && emojis.includes(selected) ? selected : (emojis[0] ?? null);
    const people = reactors.filter((row) => row.emoji === active);

    return (
      <AppSheet ref={sheetRef}>
        <View className="px-5 pb-6 pt-2">
          <Text className="text-center text-body-large text-text-normal">{t("리액션")}</Text>

          {isLoading ? (
            <Text className="py-10 text-center text-body-medium text-text-alternative">
              {t("불러오는 중이에요…")}
            </Text>
          ) : isError ? (
            <Text className="py-10 text-center text-body-medium text-text-alternative">
              {t("목록을 불러오지 못했어요. 잠시 후 다시 시도해주세요.")}
            </Text>
          ) : emojis.length === 0 ? (
            <Text className="py-10 text-center text-body-medium text-text-alternative">
              {t("아직 이모지를 누른 사람이 없어요.")}
            </Text>
          ) : (
            <>
              <View className="mt-4 flex-row flex-wrap gap-2 border-b border-background-assistive pb-3">
                {emojis.map((emoji) => {
                  const count = reactors.filter((row) => row.emoji === emoji).length;
                  const isActive = emoji === active;
                  return (
                    <Pressable
                      key={emoji}
                      onPress={() => setSelected(emoji)}
                      className={
                        isActive
                          ? "flex-row items-center gap-1.5 rounded-full border border-primary-normal bg-background-alternative px-3 py-1.5"
                          : "flex-row items-center gap-1.5 rounded-full bg-background-muted px-3 py-1.5"
                      }
                    >
                      <Text className="text-body-main">{emoji}</Text>
                      <Text className="text-body-main text-text-normal">{count}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text className="mt-4 text-caption-main text-text-alternative">
                {t("{{count}}명", { count: people.length })}
              </Text>
              {people.map((person) => (
                <View key={`${person.userId}:${person.emoji}`} className="mt-3 flex-row items-center gap-3">
                  <Avatar imageUrl={person.avatarUrl} size={40} />
                  <Text className="flex-1 text-body-main text-text-normal" numberOfLines={1}>
                    {person.name}
                  </Text>
                  {person.isMe && (
                    <Text className="text-caption-main text-text-alternative">{t("나")}</Text>
                  )}
                </View>
              ))}
            </>
          )}
        </View>
      </AppSheet>
    );
  },
);
