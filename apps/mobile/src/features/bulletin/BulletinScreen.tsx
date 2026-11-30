import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, ScrollView, Text, View } from "react-native";

import type { RootStackParamList } from "../../shared/types/navigation";
import { AppDialog, type AppDialogRef } from "../../shared/components/base/AppDialog";
import { Header } from "../../shared/components/base/Header";
import { ThemedRefreshControl } from "../../shared/components/base/ThemedRefreshControl";
import { usePullToRefresh } from "../../shared/hooks/usePullToRefresh";
import { useExitEditingAfterSave } from "../../shared/utils/editSession";
import { FloatingButton } from "../../shared/components/base/FloatingButton";
import { Icon } from "../../shared/components/base/Icon";
import { Skeleton } from "../../shared/components/base/Skeleton";
import { YearMonthPicker } from "../../shared/components/composed/YearMonthPicker";
import { colors } from "../../shared/theme/tokens";
import { useMe } from "../profile/useMe";
import { deleteBulletin, fetchBulletins } from "./api";
import { BulletinCard } from "./components/BulletinCard";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export function BulletinScreen() {
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  // 처음에는 달을 고르지 않고 보낸다 — 주보가 있는 가장 최근 달을 서버가 골라 준다.
  const [month, setMonth] = useState<string>();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  // 등록은 관리자와 주보 업로드 권한이 켜진 팀의 팀원만 된다 (서버 ContentManagerGuard와 같은 규칙)
  // — 못 쓰는 사람에게 버튼을 보이면 403을 만난다.
  const canUpload = useMe()?.canUploadBulletin === true;

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["bulletins", month],
    queryFn: () => fetchBulletins(month),
    // 달을 바꾸는 동안 이전 응답을 유지한다 — 안 그러면 필터 줄까지 스켈레톤으로 사라진다.
    placeholderData: keepPreviousData,
  });

  const pullRefresh = usePullToRefresh(refetch);

  // 수정·삭제는 헤더 ⋮ > 편집하기로 켠다 (SCRUM-326) — 팀·셀 목록과 같은 방식이다. 켜면 행마다
  // 주보·나눔지 링크 자리에 수정·삭제 아이콘이 나온다. 권한이 없으면 라우트 기본 헤더를 그대로 쓴다.
  const [editing, setEditing] = useState(false);
  // 한 건을 수정해 저장하고 돌아오면 편집 모드를 자동으로 끝낸다 (SCRUM-323). 삭제는 유지한다.
  useExitEditingAfterSave("bulletin", setEditing);
  useLayoutEffect(() => {
    if (!canUpload) return;
    navigation.setOptions({
      header: () =>
        editing ? (
          <Header
            variant="sub"
            title={t("주보")}
            rightAction="text"
            rightLabel={t("완료")}
            onPressRightLabel={() => setEditing(false)}
          />
        ) : (
          <Header
            variant="sub"
            title={t("주보")}
            rightAction="more"
            menuItems={[{ icon: "edit", label: t("편집하기"), onPress: () => setEditing(true) }]}
          />
        ),
    });
  }, [navigation, canUpload, editing, t]);

  const queryClient = useQueryClient();
  const deleteDialogRef = useRef<AppDialogRef>(null);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; dateLabel: string } | null>(
    null,
  );
  const remove = useMutation({
    mutationFn: (id: string) => deleteBulletin(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["bulletins"] }),
    onError: () => Alert.alert(t("삭제 실패"), t("잠시 후 다시 시도해주세요.")),
  });

  const handleWritePress = () => navigation.navigate("BulletinWrite");

  if (isPending) {
    return (
      <View className="flex-1 bg-background-normal">
        <View className="gap-4 px-5 py-5">
          <Skeleton className="h-64 rounded-5" />
          <Skeleton className="h-12 rounded" />
          <Skeleton className="h-12 rounded" />
        </View>
      </View>
    );
  }

  if (isError) {
    return (
      <View className="flex-1 items-center justify-center bg-background-normal">
        <Text className="text-body-medium text-text-alternative">
          {t("주보를 불러오지 못했어요")}
        </Text>
      </View>
    );
  }

  const { months, selectedMonth, items } = data;

  return (
    <View className="flex-1 bg-background-normal">
      {/* 요청한 달(month)이 아니라 서버가 고른 달을 표시한다 — 요청한 달에 주보가 없으면
          서버가 최신 달로 폴백하는데, 요청값을 쓰면 목록과 어긋난다. */}
      {/* 달이 많아져도 옆으로 늘어서지 않게 말씀 게시판처럼 토글(드롭다운)로 둔다 —
          펼치면 5개까지 보이고 안에서 위아래로 스크롤한다. */}
      {selectedMonth !== null && (
        <View className="flex-row px-5 pb-1 pt-4">
          <YearMonthPicker months={months} selected={selectedMonth} onSelect={setMonth} />
        </View>
      )}
      <ScrollView
        contentContainerClassName="px-5 pt-5"
        // 바닥 여백에 안전영역을 더한다 — 안드로이드 내비 바에 마지막 항목이 가리지 않게.
        contentContainerStyle={{ paddingBottom: 24 + insets.bottom }}
        refreshControl={<ThemedRefreshControl {...pullRefresh} />}
      >
        {items.map((bulletin) => (
          <BulletinCard
            key={bulletin.id}
            date={bulletin.dateLabel}
            title={bulletin.title}
            hasHandout={bulletin.hasHandout}
            onBulletinPress={() => navigation.navigate("BulletinDetail", { id: bulletin.id })}
            onSharePress={() => navigation.navigate("SharingSheet", { id: bulletin.id })}
            // 콜백을 안 넘기면 수정·삭제 아이콘이 안 나온다 — 편집 모드가 아니면 목록 그대로다.
            onEditPress={
              canUpload && editing
                ? () => navigation.navigate("BulletinWrite", { id: bulletin.id })
                : undefined
            }
            onDeletePress={
              canUpload && editing
                ? () => {
                    setPendingDelete({ id: bulletin.id, dateLabel: bulletin.dateLabel });
                    deleteDialogRef.current?.open();
                  }
                : undefined
            }
          />
        ))}
        {/* 주보가 하나도 없으면 서버가 달 목록도 비워 보내서(selectedMonth null) 화면이 통째로 빈다. */}
        {items.length === 0 && (
          <Text className="mt-10 text-center text-body-medium text-text-alternative">
            {t("등록된 주보가 없어요")}
          </Text>
        )}
      </ScrollView>
      <AppDialog
        ref={deleteDialogRef}
        title={t("{{date}} 주보를 삭제하시겠습니까?", { date: pendingDelete?.dateLabel ?? "" })}
        description={t("주보와 나눔지 사진이 함께 삭제되며 복구할 수 없습니다.")}
        confirmLabel={t("삭제")}
        cancelLabel={t("취소")}
        onConfirm={() => {
          deleteDialogRef.current?.close();
          if (pendingDelete) remove.mutate(pendingDelete.id);
          setPendingDelete(null);
        }}
      />
      {canUpload && (
        <FloatingButton onPress={handleWritePress}>
          <Icon name="plus" color={colors.icon.disable} />
        </FloatingButton>
      )}
    </View>
  );
}
