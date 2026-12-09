import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { TAB_BAR_HEIGHT } from "../../shared/components/base/BottomNav";
import { YearMonthPicker } from "../../shared/components/composed/YearMonthPicker";
import { Skeleton } from "../../shared/components/base/Skeleton";
import { useHideTabBarOnScroll } from "../../shared/hooks/useHideTabBarOnScroll";
import type { RootStackParamList } from "../../shared/types/navigation";
import { fetchSermons } from "./api";
import { SermonVideoCard } from "./components/SermonVideoCard";
import { usePullToRefresh } from "../../shared/hooks/usePullToRefresh";
import { ThemedRefreshControl } from "../../shared/components/base/ThemedRefreshControl";

// 말씀 게시판. 월 필터 아래로 설교영상 카드가 쌓인다.
export function SermonScreen() {
  const { t } = useTranslation();
  // 처음에는 달을 고르지 않고 보낸다 — 영상이 있는 가장 최근 달을 서버가 골라 준다.
  const [month, setMonth] = useState<string>();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  // 하단 탭 화면이라 스크롤 내리면 탭바를 숨긴다 (셀·마이페이지와 동일).
  const handleHideTabBarScroll = useHideTabBarOnScroll();
  const insets = useSafeAreaInsets();

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["sermons", month],
    queryFn: () => fetchSermons(month),
    // 달을 바꾸는 동안 이전 응답을 유지한다 — 안 그러면 필터 줄까지 스켈레톤으로 사라진다.
    placeholderData: keepPreviousData,
  });
  const pullRefresh = usePullToRefresh(refetch);

  if (isPending) {
    return (
      <View className="flex-1 bg-background-page">
        <View className="gap-7 px-5 py-5">
          <Skeleton className="h-64 rounded-5" />
          <Skeleton className="h-64 rounded-5" />
        </View>
      </View>
    );
  }

  if (isError) {
    return (
      <View className="flex-1 items-center justify-center bg-background-page">
        <Text className="text-body-medium text-text-alternative">
          {t("말씀을 불러오지 못했어요")}
        </Text>
      </View>
    );
  }

  const { months, selectedMonth, items } = data;

  return (
    // 아이폰 시스템 탭바는 화면의 맨 바깥에 있는 스크롤 뷰만 찾아 스크롤 시 접힌다 (SCRUM-334) —
    // 스크롤 뷰를 View로 한 겹 감싸면 못 찾아서, 배경색을 스크롤 뷰에 직접 준다 (홈과 같은 구조).
    <>
      {/* 요청한 달(month)이 아니라 서버가 고른 달을 표시한다 — 요청한 달에 영상이 없으면
          서버가 최신 달로 폴백하는데, 요청값을 쓰면 목록과 어긋난다. */}
      {/* 달이 많아지면 옆으로 끝없이 늘어서 지저분해서, 큐티나눔처럼 토글(드롭다운)로 둔다 —
          펼치면 5개까지 보이고 안에서 위아래로 스크롤한다. */}
      {selectedMonth !== null && (
        <View className="flex-row bg-background-page px-5 pb-1 pt-4">
          <YearMonthPicker months={months} selected={selectedMonth} onSelect={setMonth} />
        </View>
      )}
      <ScrollView
        className="flex-1 bg-background-page"
        contentContainerClassName="gap-7 px-5 pt-5"
        // 탭바가 오버레이라 스크롤 콘텐츠가 그 뒤로 지나간다 — 목록 끝이 탭바에
        // 가리지 않게 탭바 높이 + 홈 인디케이터만큼 바닥 여백을 준다 (기존 pb-6 포함).
        contentContainerStyle={{ paddingBottom: 24 + TAB_BAR_HEIGHT + insets.bottom }}
        onScroll={handleHideTabBarScroll}
        scrollEventThrottle={16}
        refreshControl={<ThemedRefreshControl {...pullRefresh} />}
      >
        {items.map((video) => (
          <SermonVideoCard
            key={video.id}
            video={video}
            onPress={() => navigation.navigate("SermonDetail", { id: video.id })}
          />
        ))}
      </ScrollView>
    </>
  );
}
