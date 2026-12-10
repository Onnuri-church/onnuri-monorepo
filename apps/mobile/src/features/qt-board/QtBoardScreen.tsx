import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, ScrollView, Text, View, useWindowDimensions } from "react-native";

import { useAuthStore } from "../../shared/store/useAuthStore";

import { deleteQtShare, fetchQtShares, prefetchQtDetails } from "./api";
import { PickerPill } from "../../shared/components/composed/PickerPill";
import { QtPostCard } from "./components/QtPostCard";
import { useToggleQtLike } from "./useToggleQtLike";
import { AppDialog, type AppDialogRef } from "../../shared/components/base/AppDialog";
import { ContextMenu } from "../../shared/components/base/ContextMenu";
import { FilterChip } from "../../shared/components/base/FilterChip";
import { FloatingButton } from "../../shared/components/base/FloatingButton";
import { Icon } from "../../shared/components/base/Icon";
import { Skeleton } from "../../shared/components/base/Skeleton";
import { colors } from "../../shared/theme/tokens";
import { useMe } from "../profile/useMe";
import type { RootStackParamList } from "../../shared/types/navigation";
import { ensureSensitiveConsent } from "../consent/ensureSensitiveConsent";
import { ensureNotSuspended } from "../profile/ensureNotSuspended";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePullToRefresh } from "../../shared/hooks/usePullToRefresh";
import { ThemedRefreshControl } from "../../shared/components/base/ThemedRefreshControl";
import { showLoginRequired } from "../../shared/utils/loginRequired";

export function QtBoardScreen() {
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, "QtBoard">>();

  // 전체 | 묵상 | 내 글 — 마이페이지의 큐티나눔 통계에서 들어오면 처음부터 "내 글",
  // 홈의 "오늘의 묵상"에서 들어오면 처음부터 "묵상"이다 (SCRUM-336).
  const [official, setOfficial] = useState(route.params?.official === true);
  const [mine, setMine] = useState(!official && route.params?.mine === true);
  // 연·월은 처음에 정하지 않고 보낸다 — 글이 있는 가장 최근 달을 서버가 골라 주고,
  // 그 값을 응답(selectedYear/Month)으로 받아 버튼에 표시한다.
  const [pick, setPick] = useState<{ year: number; month: number }>();

  // 월 선택지는 항상 1~12 전부다 — 글 없는 달은 빈 화면으로 보여준다 (서버가 골라 줄 필요 없음).
  const monthOptions = Array.from({ length: 12 }, (_, index) => ({
    value: index + 1,
    label: t("{{month}}월", { month: index + 1 }),
  }));

  const { data, isPending, isError, refetch } = useQuery({
    // "전체"의 키는 그대로 둔다 — 홈이 미리 받아 두는 키(prefetchQtBoard)와 같아야 한다.
    queryKey: official
      ? ["qt-shares", "official", pick?.year, pick?.month]
      : ["qt-shares", mine, pick?.year, pick?.month],
    queryFn: () =>
      fetchQtShares(
        official
          ? { official: true, year: pick?.year, month: pick?.month }
          : { mine, year: pick?.year, month: pick?.month },
      ),
    // 필터를 바꾸는 동안 이전 응답을 유지한다 — 안 그러면 필터 줄까지 스켈레톤으로 사라진다.
    placeholderData: keepPreviousData,
  });
  const pullRefresh = usePullToRefresh(refetch);

  // 범위를 바꾸면 연·월 선택을 비운다 — 전체에서 보던 달에 내 글이 없어 빈 화면부터 보게
  // 되는 걸 막고, 서버가 그 범위의 최근 달을 다시 골라 준다.
  const handleScopePress = (next: "all" | "official" | "mine") => {
    const current = official ? "official" : mine ? "mine" : "all";
    if (next === current) return;
    // 비로그인 방문자는 오늘의 묵상만 본다 — 성도들의 나눔과 내 글은 로그인이 필요하다 (SCRUM-336).
    if (next !== "official" && useAuthStore.getState().session.status !== "authenticated") {
      showLoginRequired(
        next === "mine" ? t("내 글은 로그인 후 볼 수 있어요.") : t("큐티나눔은 로그인 후 볼 수 있어요."),
      );
      return;
    }
    setOfficial(next === "official");
    setMine(next === "mine");
    setPick(undefined);
  };

  const toggleLike = useToggleQtLike();

  // 관리자에게만 카드마다 ⋮(삭제)가 붙는다 — 수정은 작성자만 상세에서 한다 (SCRUM-203).
  // 본인·타인 글이 섞인 목록에서 ⋮가 있고 없고 하면 보기 어색해서 관리자 전용으로 둔다.
  const isAdmin = useMe()?.isAdmin === true;
  const { width: windowWidth } = useWindowDimensions();
  const queryClient = useQueryClient();
  // 맨 위 몇 개의 상세를 미리 받아 둔다 — 눌렀을 때 회색 로딩 박스 없이 바로 보이게 (SCRUM-268).
  // 가장 많이 여는 건 최신 글이라 위 5개만 받는다 (전부 받으면 글 수만큼 요청이 나간다).
  const topIds = (data?.items ?? [])
    .slice(0, 5)
    .map((item) => item.id)
    .join(",");
  useEffect(() => {
    if (topIds) prefetchQtDetails(queryClient, topIds.split(","));
  }, [topIds, queryClient]);
  const deleteDialogRef = useRef<AppDialogRef>(null);
  const [menu, setMenu] = useState<{ id: string; top: number; right: number } | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const { mutate: removePost } = useMutation({
    mutationFn: deleteQtShare,
    onSuccess: (_, postId) => {
      void queryClient.invalidateQueries({ queryKey: ["qt-shares"] });
      void queryClient.invalidateQueries({ queryKey: ["home-posts"] });
      queryClient.removeQueries({ queryKey: ["qt-share", postId] });
    },
    onError: () => Alert.alert(t("삭제하지 못했어요"), t("잠시 후 다시 시도해주세요.")),
  });

  const confirmDelete = () => {
    deleteDialogRef.current?.close();
    if (pendingDeleteId) removePost(pendingDeleteId);
    setPendingDeleteId(null);
  };

  const handleCardPress = (id: string) => {
    navigation.navigate("QtBoardDetail", { id });
  };

  const handleFavoritePress = (id: string, likedByMe: boolean) => {
    if (useAuthStore.getState().session.status !== "authenticated") {
      showLoginRequired(t("좋아요는 로그인 후 누를 수 있어요."));
      return;
    }
    toggleLike({ postId: id, likedByMe });
  };

  const handleWritePress = () => {
    // 게스트는 작성까지 다 한 뒤 등록 실패를 만나게 된다 — 들어가기 전에 안내한다.
    const { session } = useAuthStore.getState();
    if (session.status !== "authenticated") {
      Alert.alert(t("로그인이 필요해요"), t("글쓰기는 로그인 후 할 수 있어요."));
      return;
    }
    ensureNotSuspended(t, () =>
      ensureSensitiveConsent(t, () => navigation.navigate("QtBoardWrite")),
    );
  };

  if (isPending) {
    return (
      <View className="flex-1 bg-background-normal">
        <View className="gap-4 px-5 py-4">
          <Skeleton className="h-40 rounded-3xl" />
          <Skeleton className="h-40 rounded-3xl" />
        </View>
      </View>
    );
  }

  if (isError) {
    return (
      <View className="flex-1 items-center justify-center bg-background-normal">
        <Text className="text-body-medium text-text-alternative">
          {t("큐티나눔을 불러오지 못했어요")}
        </Text>
      </View>
    );
  }

  const { years, selectedYear, selectedMonth, items } = data;

  return (
    <View className="flex-1 bg-background-normal">
      {/* 요청값이 아니라 서버가 고른 연·월을 표시한다 — 연·월을 정하지 않고 보냈을 때
          서버가 고른 달이 곧 목록이 보여주는 달이다. */}
      <View className="flex-row items-center justify-between px-5 pb-1 pt-4">
        <View className="flex-row items-center gap-2">
          <PickerPill
            label={t("{{year}}년", { year: selectedYear })}
            options={years.map((year) => ({ value: year, label: t("{{year}}년", { year }) }))}
            selected={selectedYear}
            onSelect={(year) => setPick({ year, month: selectedMonth })}
          />
          <PickerPill
            label={t("{{month}}월", { month: selectedMonth })}
            options={monthOptions}
            selected={selectedMonth}
            onSelect={(month) => setPick({ year: selectedYear, month })}
          />
        </View>
        <View className="flex-row items-center gap-2">
          <FilterChip label={t("전체")} selected={!mine && !official} onPress={() => handleScopePress("all")} />
          <FilterChip label={t("묵상")} selected={official} onPress={() => handleScopePress("official")} />
          <FilterChip label={t("내 글")} selected={mine} onPress={() => handleScopePress("mine")} />
        </View>
      </View>
      <ScrollView
        contentContainerClassName="gap-4 pt-4 px-5"
        // 바닥 여백에 안전영역을 더한다 — 안드로이드 내비 바에 마지막 항목이 가리지 않게.
        contentContainerStyle={{ paddingBottom: 16 + insets.bottom }}
        refreshControl={<ThemedRefreshControl {...pullRefresh} />}
      >
        {items.length === 0 && (
          <Text className="mt-16 text-center text-body-medium text-text-alternative">
            {official
              ? t("이 달에는 올라온 묵상이 없어요")
              : mine
                ? t("이 달에 작성한 큐티가 없어요")
                : t("이 달에는 작성된 큐티가 없어요")}
          </Text>
        )}
        {items.map((item) => (
          <QtPostCard
            key={item.id}
            post={{
              id: item.id,
              author: item.authorName,
              avatarUrl: item.authorAvatarUrl,
              date: item.dateLabel,
              title: item.title,
              description: item.description,
              favorite: item.likeCount,
              favorited: item.likedByMe,
              scheduledLabel: item.scheduledLabel,
            }}
            onPress={() => handleCardPress(item.id)}
            onFavoritePress={() => handleFavoritePress(item.id, item.likedByMe)}
            onMenuPress={
              isAdmin
                ? (anchor) =>
                    setMenu({
                      id: item.id,
                      top: anchor.y + anchor.height + 4,
                      right: windowWidth - (anchor.x + anchor.width),
                    })
                : undefined
            }
          />
        ))}
      </ScrollView>
      <FloatingButton onPress={handleWritePress}>
        <Icon name="write" color={colors.icon.disable} />
      </FloatingButton>
      <ContextMenu
        visible={menu !== null}
        onClose={() => setMenu(null)}
        style={menu ? { top: menu.top, right: menu.right } : undefined}
        items={[
          {
            icon: "trash-can",
            label: t("삭제하기"),
            onPress: () => {
              setPendingDeleteId(menu?.id ?? null);
              deleteDialogRef.current?.open();
            },
          },
        ]}
      />
      <AppDialog
        ref={deleteDialogRef}
        title={t("정말 삭제하시겠습니까?")}
        description={t("삭제된 데이터는 복구할 수 없습니다.")}
        confirmLabel={t("확인")}
        cancelLabel={t("취소")}
        onConfirm={confirmDelete}
      />
    </View>
  );
}
