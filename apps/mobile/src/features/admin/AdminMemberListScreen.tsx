import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";

import { Avatar } from "../../shared/components/base/Avatar";
import { Icon } from "../../shared/components/base/Icon";
import { SearchBar } from "../../shared/components/base/SearchBar";
import { colors } from "../../shared/theme/tokens";
import type { RootStackParamList } from "../../shared/types/navigation";
import { useAdminMembers, useClearExecutives } from "./api";
import { FilterChip } from "../../shared/components/base/FilterChip";
import { useMe } from "../profile/useMe";
import { MemberBadge } from "./components/MemberBadge";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePullToRefresh } from "../../shared/hooks/usePullToRefresh";
import { ThemedRefreshControl } from "../../shared/components/base/ThemedRefreshControl";

// 마이페이지 관리자 메뉴 > 회원 관리. 2026-09-09 시안 기준 — GET /users 실데이터.
export function AdminMemberListScreen() {
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [keyword, setKeyword] = useState("");
  const { data, refetch } = useAdminMembers();
  const pullRefresh = usePullToRefresh(refetch);

  // 시안 검색바 플레이스홀더가 "이름 · 셀 · 팀으로 검색" — 세 필드 모두에 부분 일치.
  // 등급 필터 (SCRUM-342) — 전체 | 임원 | 관리자. 임원이 누구인지 확인하고, 해가 바뀔 때 한 번에 푸는 자리다.
  const [grade, setGrade] = useState<"all" | "executive" | "admin">("all");
  const isAdmin = useMe()?.isAdmin === true;
  const clearExecutives = useClearExecutives();
  const executiveCount = (data ?? []).filter((member) => member.isExecutive === true).length;

  const members = (data ?? [])
    .filter((member) =>
      grade === "all"
        ? true
        : grade === "executive"
          ? member.isExecutive === true
          : member.isAdmin === true,
    )
    .filter((member) =>
      keyword === ""
        ? true
        : [member.name, member.cellName, member.teamName].some((field) =>
            field?.includes(keyword.trim()),
          ),
    );

  // 임원 전체 해제 — 되돌릴 수 없으니 인원수와 함께 한 번 더 묻는다. 관리자만.
  const handleClearExecutivesPress = () => {
    Alert.alert(
      t("임원 {{count}}명의 등급을 모두 해제할까요?", { count: executiveCount }),
      t("해제한 뒤에는 회원 수정에서 한 명씩 다시 지정해야 해요."),
      [
        { text: t("취소"), style: "cancel" },
        {
          text: t("전체 해제"),
          style: "destructive",
          onPress: () =>
            clearExecutives.mutate(undefined, {
              onSuccess: () => setGrade("all"),
              onError: () => Alert.alert(t("해제하지 못했어요"), t("잠시 후 다시 시도해주세요.")),
            }),
        },
      ],
    );
  };

  const handleMemberPress = (memberId: string) => {
    navigation.navigate("AdminMemberDetail", { memberId });
  };

  return (
    /* 시안 배경 #F5F5F5 — 토큰에 없어 background.page(#FBFBFB)로 근사 */
    <ScrollView
      className="bg-background-page"
      contentContainerClassName="px-5 pt-4"
      // 바닥 여백에 안전영역을 더한다 — 안드로이드 내비 바에 마지막 항목이 가리지 않게.
      contentContainerStyle={{ paddingBottom: 40 + insets.bottom }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<ThemedRefreshControl {...pullRefresh} />}
    >
      <SearchBar
        value={keyword}
        onChangeText={setKeyword}
        placeholder={t("이름 · 셀 · 팀으로 검색")}
      />

      <View className="mt-3 flex-row items-center gap-2">
        <FilterChip label={t("전체")} selected={grade === "all"} onPress={() => setGrade("all")} />
        <FilterChip label={t("임원")} selected={grade === "executive"} onPress={() => setGrade("executive")} />
        <FilterChip label={t("관리자")} selected={grade === "admin"} onPress={() => setGrade("admin")} />
      </View>

      <View className="mt-3 flex-row items-center justify-between pl-1">
        <Text className="text-caption-main text-text-alternative">
          {grade === "all"
            ? t("전체 {{count}}명", { count: members.length })
            : t("{{count}}명", { count: members.length })}
        </Text>
        {/* 임원 필터에서만, 관리자에게만 보인다 — 평소에는 실수로 누를 일이 없게. */}
        {isAdmin && grade === "executive" && executiveCount > 0 && (
          <Pressable onPress={handleClearExecutivesPress} hitSlop={8} disabled={clearExecutives.isPending}>
            <Text className="text-caption-main text-semantic-danger">{t("임원 전체 해제")}</Text>
          </Pressable>
        )}
      </View>

      <View className="mt-2 rounded-5 bg-background-normal px-4 py-2 shadow-card">
        {members.map((member, index) => (
          <View key={member.id}>
            {index > 0 && <View className="h-px bg-background-assistive" />}
            <Pressable
              className="flex-row items-center gap-3 py-2"
              onPress={() => handleMemberPress(member.id)}
              style={({ pressed }) => (pressed ? { opacity: 0.6 } : null)}
            >
              <Avatar imageUrl={member.avatarUrl} size={40} />
              <View className="flex-1">
                <View className="min-w-0 flex-row items-center gap-1.5">
                  <Text className="shrink text-body-main text-text-normal" numberOfLines={1}>
                    {member.name}
                  </Text>
                  {member.badge && <MemberBadge badge={member.badge} />}
                  {/* 임원 표시 (SCRUM-342) — 팀장·팔로워 뱃지와 겸할 수 있어 따로 붙인다. */}
                  {member.isExecutive === true && (
                    <View className="shrink-0 rounded bg-primary-normal px-1.5 py-0.5">
                      <Text className="text-caption-small text-text-disable" numberOfLines={1}>
                        {t("임원")}
                      </Text>
                    </View>
                  )}
                </View>
                <Text className="mt-0.5 text-caption-main text-text-alternative">
                  {member.cellName ?? t("무소속")} · {member.teamName ?? t("무소속")}
                </Text>
              </View>
              <Icon name="expand-right" size={16} color={colors.icon.normal} />
            </Pressable>
          </View>
        ))}
        {members.length === 0 && (
          <Text className="py-6 text-center text-body-regular text-text-alternative">
            {grade === "executive" && keyword === "" ? t("지정된 임원이 없어요.") : t("검색 결과가 없어요.")}
          </Text>
        )}
      </View>
    </ScrollView>
  );
}
