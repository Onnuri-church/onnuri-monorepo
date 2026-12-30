import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQuery } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";

import { Button } from "../../shared/components/base/Button";
import { Icon } from "../../shared/components/base/Icon";
import { ImageCropEditor } from "../../shared/components/base/ImageCropEditor";
import { ImageSlot } from "../../shared/components/base/ImageSlot";
import { TextAreaField } from "../../shared/components/base/TextAreaField";
import { TextField } from "../../shared/components/base/TextField";
import { DateField } from "../../shared/components/composed/DateField";
import { MemberPickerField } from "../../shared/components/composed/MemberPickerField";
import { uploadImage } from "../../shared/api/upload";
import { useDiscardGuard, useFormDirty } from "../../shared/hooks/useDiscardGuard";
import { useSubmitLock } from "../../shared/hooks/useSubmitLock";
import { colors } from "../../shared/theme/tokens";
import type { RootStackParamList } from "../../shared/types/navigation";
import { useAdminMembers } from "../admin/api";
import { useMe } from "../profile/useMe";
import { canStaff } from "../../shared/utils/staff";
import { fetchGroupMeetingDetail, useCreateGroupMeeting, useUpdateGroupMeeting } from "./api";
import { KeyboardAvoidingContainer } from "../../shared/components/base/KeyboardAvoidingContainer";

interface LeaderPick {
  id: string;
  name: string;
}

// 취향소그룹 생성/편집 겸용 폼 (2026-09-21 시안: 배경사진/이름/설명문/모집일/장소/비용/
// 소그룹장 한 명 이상). 생성은 관리자 전용, 편집은 소그룹장도 들어온다(canManage).
// meetingId가 있으면 편집 모드로 기존 값을 채운다.
export function GroupMeetingFormScreen() {
  const { t } = useTranslation();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, "GroupMeetingForm">>();
  const meetingId = route.params?.meetingId;

  // 편집 프리필 — 목록을 거쳐 들어오므로 상세가 캐시에 있으면 즉시, 없으면 받아서 채운다.
  const { data: editing } = useQuery({
    queryKey: ["group-meetings", meetingId],
    queryFn: () => fetchGroupMeetingDetail(meetingId!),
    enabled: meetingId !== undefined,
  });

  // 소그룹장 선택지(GET /users)는 관리자 전용이다 — 비관리자 소그룹장이 수정으로 들어오면
  // 403으로 선택지가 비므로, 추가 피커를 숨기고 요청도 보내지 않는다 (기존 소그룹장 제거는 가능).
  // 소그룹장 지정까지 포함한 생성·수정은 관리자와 임원 (SCRUM-342)
  const isAdmin = canStaff(useMe(), "manageHobbyGroups");
  const { data: members } = useAdminMembers(isAdmin);
  const createMeeting = useCreateGroupMeeting();
  const updateMeeting = useUpdateGroupMeeting(meetingId ?? "");
  const { locked, acquire, release } = useSubmitLock();
  const saving = createMeeting.isPending || updateMeeting.isPending || locked;

  // 기존 저장 주소(http) 또는 새로 고른 로컬 사진(file://) — 저장 때 로컬만 업로드된다.
  const [coverUri, setCoverUri] = useState<string | null>(editing?.thumbnailUrl ?? null);
  const [title, setTitle] = useState(editing?.title ?? "");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [recruitStart, setRecruitStart] = useState<string | null>(editing?.recruitStart ?? null);
  const [recruitEnd, setRecruitEnd] = useState<string | null>(editing?.deadline ?? null);
  const [schedule, setSchedule] = useState(
    editing?.schedule === "미정" ? "" : (editing?.schedule ?? ""),
  );
  const [place, setPlace] = useState(editing?.place === "미정" ? "" : (editing?.place ?? ""));
  const [cost, setCost] = useState(editing?.cost === "미정" ? "" : (editing?.cost ?? ""));
  const [leaders, setLeaders] = useState<LeaderPick[]>(editing?.leaders ?? []);

  // 입력하던 내용이 있는 채로 뒤로가기를 누르면 확인을 받는다. 저장에 성공해 화면이 닫힐 때는 막지 않는다(locked).
  // 편집 모드의 기존 값은 위 useState 초기값으로 이미 채워져 있어 첫 렌더 값이 처음 상태다.
  const dirty = useFormDirty({ coverUri, title, description, recruitStart, recruitEnd, schedule, place, cost, leaders });
  const discardDialog = useDiscardGuard({ dirty, submitting: locked, mode: meetingId ? "edit" : "create" });

  const canSubmit =
    !saving &&
    title.trim() !== "" &&
    description.trim() !== "" &&
    recruitStart !== null &&
    recruitEnd !== null &&
    schedule.trim() !== "" &&
    place.trim() !== "" &&
    cost.trim() !== "" &&
    leaders.length > 0;

  // 자르기·돌리기 화면 (SCRUM-344) — 지금 배경사진을 편집 화면에 올렸는지.
  const [editingCover, setEditingCover] = useState(false);

  const handleCoverUploadPress = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 });
    if (result.canceled) return;
    setCoverUri(result.assets[0].uri);
  };

  // 소그룹장 추가 — 검색 선택 필드를 "추가" 트리거로 쓴다 (고르면 목록에 붙고 선택값은 비운다).
  // 선택은 id로 한다 (동명이인 안전).
  const handleLeaderAdd = (memberId: string) => {
    const member = (members ?? []).find((item) => item.id === memberId);
    if (!member) return;
    // 중복 검사는 최신 상태(prev)로 한다 — 같은 선택이 연달아 두 번 들어와도 한 번만 붙게 한다.
    setLeaders((prev) =>
      prev.some((leader) => leader.id === member.id)
        ? prev
        : [...prev, { id: member.id, name: member.name }],
    );
  };

  const handleSubmitPress = async () => {
    if (!recruitStart || !recruitEnd || !acquire()) return;

    let coverImageUrl: string | null = null;
    try {
      coverImageUrl = coverUri ? await uploadImage(coverUri) : null;
    } catch {
      release();
      Alert.alert(t("사진 업로드 실패"), t("잠시 후 다시 시도해주세요."));
      return;
    }

    const payload = {
      title: title.trim(),
      description: description.trim(),
      recruitStart,
      recruitEnd,
      schedule: schedule.trim(),
      place: place.trim(),
      cost: cost.trim(),
      leaderIds: leaders.map((leader) => leader.id),
      coverImageUrl,
    };
    const mutation = meetingId ? updateMeeting : createMeeting;
    mutation.mutate(payload, {
      onSuccess: () => navigation.goBack(),
      onError: (error) => {
        release();
        const message =
          (error as { response?: { data?: { message?: string } } }).response?.data?.message;
        Alert.alert(t("저장 실패"), message ?? t("잠시 후 다시 시도해주세요."));
      },
    });
  };

  return (
    <View className="flex-1 bg-background-normal">
      <KeyboardAvoidingContainer>
        <ScrollView contentContainerClassName="gap-4 px-5 pb-6 pt-4" keyboardShouldPersistTaps="handled">
          {/* 배경사진 — 시안: 362x173 점선 슬롯 */}
          <View className="py-3">
            <Text className="text-body-main text-text-normal">{t("배경사진")}</Text>
            <View className="mt-4 h-43">
              <ImageSlot
                imageUri={coverUri}
                outline
                onUploadPress={handleCoverUploadPress}
                onDeletePress={() => setCoverUri(null)}
                onEditPress={() => setEditingCover(true)}
              />
            </View>
          </View>

          <TextField
            label={t("취향소그룹 이름")}
            placeholder={t("소그룹 이름을 입력하세요.")}
            value={title}
            onChangeText={setTitle}
          />

          <View>
            <TextAreaField
              label={t("설명문")}
              placeholder={t("소그룹을 소개하는 글을 입력하세요.")}
              value={description}
              onChangeText={setDescription}
            />
          </View>

          {/* 모집일 — 시안은 기간 한 줄인데 기간 피커가 없어 시작/마감 두 줄로 근사 */}
          <DateField
            label={t("모집 시작일")}
            placeholder={t("모집 시작일을 선택하세요.")}
            value={recruitStart}
            onChange={setRecruitStart}
          />
          <DateField
            label={t("모집 마감일")}
            placeholder={t("모집 마감일을 선택하세요.")}
            value={recruitEnd}
            onChange={setRecruitEnd}
          />

          <TextField
            label={t("모임일")}
            placeholder={t("예) 매주 토요일 오후 6시")}
            value={schedule}
            onChangeText={setSchedule}
          />
          <TextField label={t("장소")} placeholder={t("모임 장소를 입력하세요.")} value={place} onChangeText={setPlace} />
          <TextField label={t("비용")} placeholder={t("1인당 비용을 입력하세요.")} value={cost} onChangeText={setCost} />

          {/* 소그룹장 — 한 명 이상, 다중 가능 (2026-09-21 확정). 행의 X로 빼고 아래에서 추가한다. */}
          <View className="py-3">
            <View className="flex-row items-center gap-2">
              <Text className="text-body-main text-text-normal">{t("소그룹장")}</Text>
              <Text className="text-caption-main text-text-alternative">
                {isAdmin ? t("한 명 이상") : t("변경은 관리자에게 요청해주세요")}
              </Text>
            </View>
            <View className="mt-2">
              {leaders.map((leader) => (
                <View
                  key={leader.id}
                  className="flex-row items-center justify-between border-b border-background-assistive py-2.5"
                >
                  <Text className="text-body-main text-text-normal">{leader.name}</Text>
                  {/* 임명·해제는 관리자만 (서버도 같은 규칙). 마지막 한 명은 뺄 수 없다 — 소그룹장은 항상 한 명 이상. */}
                  {isAdmin && leaders.length > 1 && (
                    <Pressable
                      onPress={() =>
                        setLeaders((prev) =>
                          prev.length > 1 ? prev.filter((item) => item.id !== leader.id) : prev,
                        )
                      }
                      hitSlop={8}
                    >
                      <Icon name="close-square" size={18} color={colors.icon.normal} />
                    </Pressable>
                  )}
                </View>
              ))}
            </View>
            {isAdmin && (
              <View className="-mt-2">
                <MemberPickerField
                  label=""
                  placeholder={t("소그룹장 추가")}
                  members={members}
                  valueId={null}
                  onSelect={handleLeaderAdd}
                  excludeIds={leaders.map((leader) => leader.id)}
                />
              </View>
            )}
          </View>

          <View className="mt-4">
            <Button
              label={meetingId ? t("저장하기") : t("등록하기")}
              disabled={!canSubmit}
              loading={saving}
              onPress={handleSubmitPress}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingContainer>
      <ImageCropEditor
        uri={editingCover ? coverUri : null}
        onCancel={() => setEditingCover(false)}
        onDone={(editedUri) => {
          setCoverUri(editedUri);
          setEditingCover(false);
        }}
      />
      {discardDialog}
    </View>
  );
}
