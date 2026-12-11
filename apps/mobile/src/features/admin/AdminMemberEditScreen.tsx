import type { AdminMemberRole, Gender, YouthPart } from "@onnuri/shared";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";

import { Header } from "../../shared/components/base/Header";
import { TextField } from "../../shared/components/base/TextField";
import { DateField } from "../../shared/components/composed/DateField";
import { MultiSelectChips } from "../../shared/components/composed/MultiSelectChips";
import { SelectField } from "../../shared/components/composed/SelectField";
import type { RootStackParamList } from "../../shared/types/navigation";
import { useCells } from "../cell/api";
import { fetchTeams } from "../profile/api";
import { useAdminMember, useUpdateAdminMember } from "./api";
import { useMe } from "../profile/useMe";
import { Toggle } from "../../shared/components/base/Toggle";
import { KeyboardAvoidingContainer } from "../../shared/components/base/KeyboardAvoidingContainer";

// 회원 편집 (회원 상세 헤더 "편집" — 2026-09-21 시안). 시안은 카드 안 행별 편집(인라인
// 연필·휠 피커·액션시트)인데, 앱의 기존 폼 관례(TextField/DateField/SelectField 스택)로
// 근사해 구현했다 — 행별 UI가 필요하면 디자이너와 확인 후 조정.
export function AdminMemberEditScreen() {
  const { t } = useTranslation();
  // 권한 선택지 — 시안 액션시트에는 "관리자"도 있지만 앱 지정 대상에서 제외 (2026-09-21 확정).
  // SelectField가 표시 문자열을 값으로 쓰므로 번역된 라벨을 그대로 상태에 넣는다.
  const ROLE_OPTIONS: { label: string; value: AdminMemberRole }[] = [
    { label: t("일반사용자"), value: "GENERAL" },
    { label: t("팀장"), value: "TEAM_LEADER" },
    { label: t("팔로워"), value: "CELL_LEADER" },
  ];
  const NO_MEMBERSHIP = t("소속 없음");
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, "AdminMemberEdit">>();
  const { memberId } = route.params;

  // 상세 화면을 거쳐 들어오므로 캐시가 있어 첫 렌더에 프리필이 잡힌다.
  const { data: member } = useAdminMember(memberId);
  const { data: cells } = useCells();
  const { data: teams } = useQuery({ queryKey: ["teams"], queryFn: fetchTeams });
  const updateMember = useUpdateAdminMember(memberId);

  const [name, setName] = useState(member?.name ?? "");
  const [birthDate, setBirthDate] = useState<string | null>(member?.birthDate ?? null);
  const [gender, setGender] = useState<Gender | null>(member?.gender ?? null);
  const [phone, setPhone] = useState(member?.phone ?? "");
  // 청년부 1부·2부 (SCRUM-292) — null이면 생년월일로 자동 계산한다. 특별한 경우에만 직접 고른다.
  const [partOverride, setPartOverride] = useState<YouthPart | null>(member?.partOverride ?? null);
  // 임원 등급 (SCRUM-342) — 관리자만 지정한다. 소속·권한도 관리자만 바꾼다 (임원은 기본 정보와 1부·2부만).
  const isAdmin = useMe()?.isAdmin === true;
  const [executive, setExecutive] = useState(member?.isExecutive === true);
  const [cellName, setCellName] = useState<string | null>(member?.cell?.name ?? NO_MEMBERSHIP);
  // 여러 팀에 소속될 수 있다 — 고른 팀 이름 목록 (빈 배열 = 소속 없음).
  const [teamNames, setTeamNames] = useState<string[]>(
    (member?.teams ?? []).map((team) => team.name),
  );
  // 팀장을 맡을 팀 — 팀이 여러 개이고 권한이 팀장일 때만 고른다 (기본: 현재 팀장인 팀 또는 첫 팀).
  const [leaderTeamName, setLeaderTeamName] = useState<string | null>(
    member?.teams?.find((team) => team.role === "LEADER")?.name ?? member?.team?.name ?? null,
  );
  const [roleLabel, setRoleLabel] = useState<string | null>(
    ROLE_OPTIONS.find((option) => option.value === member?.role)?.label ?? null,
  );

  const isTeamLeaderRole =
    ROLE_OPTIONS.find((option) => option.label === roleLabel)?.value === "TEAM_LEADER";
  const canSubmit = name.trim() !== "" && !updateMember.isPending;

  const handleSavePress = () => {
    if (!canSubmit) return;
    updateMember.mutate(
      {
        name: name.trim(),
        ...(birthDate !== null && { birthDate }),
        ...(gender !== null && { gender }),
        ...(phone.trim() !== "" && { phone: phone.trim() }),
        partOverride,
        // 소속·권한·등급은 관리자만 보낸다 — 임원이 보내면 서버가 403으로 막는다.
        ...(isAdmin && {
          isExecutive: executive,
          cellId: (cells ?? []).find((cell) => cell.name === cellName)?.id ?? null,
          teamIds: teamNames
            .map((name) => (teams ?? []).find((team) => team.name === name)?.id)
            .filter((id): id is string => id !== undefined),
          ...(isTeamLeaderRole &&
            teamNames.length > 1 && {
              leaderTeamId: (teams ?? []).find(
                (team) => team.name === (leaderTeamName ?? teamNames[0]),
              )?.id,
            }),
          ...(roleLabel !== null && {
            role: ROLE_OPTIONS.find((option) => option.label === roleLabel)?.value,
          }),
        }),
      },
      {
        onSuccess: () => navigation.goBack(),
        onError: (error) => {
          // 서버 검증 메시지(팀 없이 팀장 지정 등)를 그대로 보여준다.
          const message =
            (error as { response?: { data?: { message?: string } } }).response?.data?.message;
          Alert.alert(t("저장 실패"), message ?? t("잠시 후 다시 시도해주세요."));
        },
      },
    );
  };

  // 저장 버튼이 화면 상태에 의존하므로 화면이 헤더를 단독 등록한다 (시안: 헤더 우측 "저장").
  useLayoutEffect(() => {
    navigation.setOptions({
      header: () => (
        <Header
          variant="sub"
          title={t("회원 정보")}
          rightAction="text"
          rightLabel={t("저장")}
          onPressRightLabel={handleSavePress}
        />
      ),
    });
  });

  if (!member) {
    return (
      <View className="flex-1 items-center justify-center bg-background-normal">
        <Text className="text-body-regular text-text-alternative">
          {t("회원 정보를 불러오고 있어요.")}
        </Text>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-background-normal">
      <KeyboardAvoidingContainer>
        <ScrollView contentContainerClassName="gap-2 px-5 pb-10 pt-4" keyboardShouldPersistTaps="handled">
          <TextField
            label={t("이름")}
            placeholder={t("이름을 입력하세요.")}
            value={name}
            onChangeText={setName}
          />

          <DateField
            label={t("생년월일")}
            placeholder={t("생년월일을 선택하세요.")}
            value={birthDate}
            onChange={setBirthDate}
          />

          {/* 성별 — 시안: 남성/여성 토글 */}
          <View className="py-4">
            <Text className="text-body-main text-text-normal">{t("성별")}</Text>
            <View className="mt-2 flex-row self-start overflow-hidden rounded-lg bg-background-muted">
              {(["MALE", "FEMALE"] as const).map((value) => (
                <Pressable
                  key={value}
                  className={`h-8 w-14 items-center justify-center ${
                    gender === value ? "rounded-lg bg-primary-normal" : ""
                  }`}
                  onPress={() => setGender(value)}
                >
                  <Text
                    className={
                      gender === value
                        ? "text-caption-main text-text-disable"
                        : "text-caption-main text-text-alternative"
                    }
                  >
                    {value === "MALE" ? t("남성") : t("여성")}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          {/* 소속 부 — 자동(생년월일 기준) / 1부 / 2부. 성별 토글과 같은 모양이다. */}
          <View className="py-4">
            <Text className="text-body-main text-text-normal">{t("소속 부")}</Text>
            <View className="mt-2 flex-row self-start overflow-hidden rounded-lg bg-background-muted">
              {([null, "PART_1", "PART_2"] as const).map((value) => (
                <Pressable
                  key={value ?? "AUTO"}
                  className={`h-8 w-14 items-center justify-center ${
                    partOverride === value ? "rounded-lg bg-primary-normal" : ""
                  }`}
                  onPress={() => setPartOverride(value)}
                >
                  <Text
                    className={
                      partOverride === value
                        ? "text-caption-main text-text-disable"
                        : "text-caption-main text-text-alternative"
                    }
                  >
                    {value === null ? t("자동") : value === "PART_1" ? t("1부") : t("2부")}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text className="mt-2 text-caption-main text-text-alternative">
              {t("자동은 생년월일로 정해요 (20~27살 1부, 28살부터 2부).")}
            </Text>
          </View>

          <TextField
            label={t("연락처")}
            placeholder={t("연락처를 입력하세요.")}
            value={phone}
            onChangeText={setPhone}
          />

          {isAdmin && (
            <>
          {/* 임원 지정 (SCRUM-342) — 켜면 묵상·공지·소그룹·회원 관리·셀 출석을 할 수 있다. */}
          <View className="py-4">
            <View className="flex-row items-center justify-between">
              <Text className="text-body-main text-text-normal">{t("임원")}</Text>
              <Toggle value={executive} onValueChange={setExecutive} />
            </View>
            <Text className="mt-2 text-caption-main text-text-alternative">
              {t("임원은 오늘의 묵상·공지·취향 소그룹·회원 관리·출석부를 쓸 수 있어요.")}
            </Text>
          </View>

          <SelectField
            label={t("소속 셀")}
            placeholder={t("소속 셀을 선택하세요.")}
            options={[NO_MEMBERSHIP, ...(cells ?? []).map((cell) => cell.name)]}
            value={cellName}
            onChange={setCellName}
          />

          <MultiSelectChips
            label={t("소속 팀")}
            hint={t("여러 팀을 고를 수 있어요. 소속이 없으면 비워두세요.")}
            options={(teams ?? []).map((team) => team.name)}
            selected={teamNames}
            onToggle={(name) =>
              setTeamNames((prev) =>
                prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name],
              )
            }
          />

          <SelectField
            label={t("권한")}
            placeholder={t("권한을 선택하세요.")}
            options={ROLE_OPTIONS.map((option) => option.label)}
            value={roleLabel}
            onChange={setRoleLabel}
          />

          {/* 팀이 여러 개인 팀장만 — 어느 팀의 팀장인지 고른다. 나머지 팀은 팀원으로 둔다. */}
          {isTeamLeaderRole && teamNames.length > 1 && (
            <SelectField
              label={t("팀장을 맡을 팀")}
              placeholder={t("팀을 선택하세요.")}
              options={teamNames}
              value={leaderTeamName && teamNames.includes(leaderTeamName) ? leaderTeamName : teamNames[0]}
              onChange={setLeaderTeamName}
            />
          )}
            </>
          )}

          {/* 가입일 — 수정 불가 (시안) */}
          <View className="flex-row items-center justify-between py-4">
            <Text className="text-body-main text-text-normal">{t("가입일")}</Text>
            <Text className="text-body-regular text-text-alternative">{member.joinedAtLabel}</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingContainer>
    </View>
  );
}
