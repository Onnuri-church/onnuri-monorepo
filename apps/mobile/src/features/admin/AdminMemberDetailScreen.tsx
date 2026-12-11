import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Avatar } from "../../shared/components/base/Avatar";
import { Icon } from "../../shared/components/base/Icon";
import { colors } from "../../shared/theme/tokens";
import { useThemeColors } from "../../shared/theme/useThemeColors";
import type { RootStackParamList } from "../../shared/types/navigation";
import {
  useAdminMember,
  useDeleteAdminMember,
  useLiftMemberSuspension,
  useSuspendMember,
} from "./api";
import { useMe } from "../profile/useMe";
import { openSuspendPicker } from "./openSuspendPicker";
import { MemberBadge } from "./components/MemberBadge";

// 마이페이지 관리자 메뉴 > 회원 관리 > 회원 상세 — GET /users/:id 실데이터.
// 편집은 헤더 "편집" 버튼(RootNavigator 등록부)으로 AdminMemberEdit에 간다 (2026-09-21 시안).
export function AdminMemberDetailScreen() {
  const { t } = useTranslation();
  const themeColors = useThemeColors();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, "AdminMemberDetail">>();
  const { data: member, isLoading } = useAdminMember(route.params.memberId);

  const deleteMember = useDeleteAdminMember();
  const suspendMember = useSuspendMember();
  const liftSuspension = useLiftMemberSuspension();
  const [deleteModalVisible, setDeleteModalVisible] = useState(false);
  const isAdmin = useMe()?.isAdmin === true;

  if (!member) {
    return (
      <View className="flex-1 items-center justify-center bg-background-page">
        <Text className="text-body-regular text-text-alternative">
          {isLoading ? t("회원 정보를 불러오고 있어요.") : t("회원을 찾을 수 없어요.")}
        </Text>
      </View>
    );
  }

  const infoRows = [
    { label: t("이름"), value: member.name },
    { label: t("생년월일"), value: member.birthDateLabel ?? t("미입력") },
    { label: t("성별"), value: member.genderLabel ?? t("미입력") },
    // 청년부 1부·2부 (SCRUM-292) — 관리자가 직접 지정한 값이면 "(직접 지정)"을 붙여 자동 계산과 구분한다.
    {
      label: t("소속 부"),
      value: member.partLabel
        ? member.partOverride
          ? t("{{part}} (직접 지정)", { part: member.partLabel })
          : member.partLabel
        : t("해당 없음"),
    },
    { label: t("연락처"), value: member.phone ?? t("미입력") },
    { label: t("소속 셀"), value: member.cell?.name ?? t("무소속") },
    {
      label: t("소속 팀"),
      value: member.teams.length > 0 ? member.teams.map((team) => team.name).join(", ") : t("무소속"),
    },
    { label: t("권한"), value: member.roleLabel },
    {
      label: t("이용 상태"),
      value: member.suspensionLabel
        ? t("이용 정지 ({{label}})", { label: member.suspensionLabel })
        : t("정상"),
    },
    { label: t("가입일"), value: member.joinedAtLabel },
  ];

  // 이용 정지·해제 (SCRUM-204) — 관리자는 정지할 수 없어 버튼을 감춘다.
  const showSuspendError = () =>
    Alert.alert(t("처리하지 못했어요"), t("잠시 후 다시 시도해 주세요."));
  const handleSuspendPress = () => {
    if (suspendMember.isPending || liftSuspension.isPending) return;
    if (member.suspensionLabel) {
      Alert.alert(t("이용 정지를 해제할까요?"), t("바로 글·댓글·채팅을 다시 쓸 수 있어요."), [
        { text: t("취소"), style: "cancel" },
        {
          text: t("해제"),
          onPress: () => liftSuspension.mutate(member.id, { onError: showSuspendError }),
        },
      ]);
      return;
    }
    openSuspendPicker(t, member.name, (days) =>
      suspendMember.mutate({ memberId: member.id, days }, { onError: showSuspendError }),
    );
  };

  const handleDeleteConfirmPress = () => {
    setDeleteModalVisible(false);
    if (deleteMember.isPending) return;
    deleteMember.mutate(member.id, { onSuccess: () => navigation.goBack() });
  };

  return (
    /* 시안 배경 #F5F5F5 — 토큰에 없어 background.page로 근사 (목록 화면과 동일) */
    <ScrollView
      className="bg-background-page"
      contentContainerClassName="px-5 pt-6"
      contentContainerStyle={{ paddingBottom: 40 + insets.bottom }}
    >
      {/* 프로필 영역 */}
      <View className="items-center">
        <Avatar imageUrl={member?.avatarUrl} size={80} />
        <Text className="mt-2.5 text-heading-main text-text-normal">{member.name}</Text>
        {member.badge && (
          <View className="mt-1.5">
            <MemberBadge badge={member.badge} />
          </View>
        )}
      </View>

      {/* 회원 정보 카드 */}
      <View className="mt-6 rounded-5 bg-background-normal px-4 py-2 shadow-card">
        {infoRows.map((row, index) => (
          <View key={row.label}>
            {index > 0 && <View className="h-px bg-background-assistive" />}
            <View className="flex-row items-center justify-between py-3.5">
              <Text className="text-body-regular text-text-alternative">{row.label}</Text>
              <Text className="text-body-regular text-text-alternative">{row.value}</Text>
            </View>
          </View>
        ))}
      </View>

      {/* 이용 정지·해제 (SCRUM-204) */}
      {isAdmin && member.badge !== "admin" && (
        <Pressable
          className="mt-4 h-12 flex-row items-center justify-center gap-2 rounded-5 border border-background-assistive bg-background-normal"
          onPress={handleSuspendPress}
          style={({ pressed }) => (pressed ? { opacity: 0.6 } : null)}
        >
          <Text className="text-body-regular text-text-normal">
            {member.suspensionLabel ? t("이용 정지 해제") : t("이용 정지")}
          </Text>
        </Pressable>
      )}

      {/* 회원 삭제 — 시안: 흰 배경 + danger 테두리·글자. 이용 정지와 삭제는 관리자만 (SCRUM-342). */}
      {isAdmin && (
        <Pressable
          className="mt-4 h-12 flex-row items-center justify-center gap-2 rounded-5 border border-semantic-danger bg-background-normal"
          onPress={() => setDeleteModalVisible(true)}
          style={({ pressed }) => (pressed ? { opacity: 0.6 } : null)}
        >
          <Icon name="trash-can" size={18} color={colors.semantic.danger} />
          <Text className="text-body-regular" style={{ color: themeColors.semantic.danger }}>
            {t("회원 삭제")}
          </Text>
        </Pressable>
      )}

      {/* 삭제 확인 모달 — 문구는 2026-09-09 확정: 기명 보존 정책과 어긋나던 시안 문구를 대체한다. */}
      <Modal transparent visible={deleteModalVisible} animationType="fade">
        <View className="flex-1 items-center justify-center bg-background-dark/40 px-10">
          <View className="w-full rounded-5 bg-background-normal px-6 py-7">
            <Text className="text-center text-body-main text-text-normal">
              {t("{{name}}님을 삭제하시겠습니까?", { name: member.name })}
            </Text>
            <Text className="mt-2 text-center text-body-regular text-text-alternative">
              {t("회원 정보는 삭제되지만,\n출석 데이터는 기명으로 남아있습니다.")}
            </Text>
            <View className="mt-5 flex-row justify-center gap-3.5">
              <Pressable
                className="h-8 w-24 items-center justify-center rounded bg-background-assistive"
                onPress={() => setDeleteModalVisible(false)}
                style={({ pressed }) => (pressed ? { opacity: 0.6 } : null)}
              >
                <Text className="text-body-regular text-text-normal">{t("취소")}</Text>
              </Pressable>
              <Pressable
                className="h-8 w-24 items-center justify-center rounded bg-semantic-danger"
                onPress={handleDeleteConfirmPress}
                style={({ pressed }) => (pressed ? { opacity: 0.6 } : null)}
              >
                <Text className="text-body-regular text-text-disable">{t("삭제")}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}
