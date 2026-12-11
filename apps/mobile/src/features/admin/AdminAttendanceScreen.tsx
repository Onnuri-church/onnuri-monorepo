import type { AdminAttendanceMark } from "@onnuri/shared";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppSheet, type AppSheetRef } from "../../shared/components/base/AppSheet";
import { Icon } from "../../shared/components/base/Icon";
import { colors } from "../../shared/theme/tokens";
import type { RootStackParamList } from "../../shared/types/navigation";
import { useCells } from "../cell/api";
import { CalendarYearMonthPicker } from "../../shared/components/composed/CalendarYearMonthPicker";
import { fetchTeams } from "../profile/api";
import {
  fetchAdminAttendance,
  neighborMonths,
  useAdminAttendance,
  useUpdateAdminAttendance,
} from "./api";
import { RadioOption } from "./components/RadioOption";
import { useMe } from "../profile/useMe";
import { usePullToRefresh } from "../../shared/hooks/usePullToRefresh";
import { ThemedRefreshControl } from "../../shared/components/base/ThemedRefreshControl";

type AttendanceFilter = "all" | "cell" | "team";

// 칸 하나 — 왼쪽 예배 / 오른쪽 셀모임. O=초록, X=회색, -=대시(셀모임 없던 주).
// 시안 결석 #E4E4E4는 토큰에 없어 background.muted(#ECECEC)로 근사.
function AttendanceMarkPair({ marks }: { marks: [AdminAttendanceMark, AdminAttendanceMark] }) {
  return (
    <View className="w-12 flex-row items-center justify-center gap-1">
      {marks.map((mark, index) =>
        mark === "-" ? (
          <View key={index} className="h-0.5 w-2.5 bg-background-assistive" />
        ) : (
          <View
            key={index}
            className={
              mark === "O" ? "h-3.5 w-3.5 bg-primary-normal" : "h-3.5 w-3.5 bg-background-muted"
            }
          />
        ),
      )}
    </View>
  );
}

// 마이페이지 관리자 메뉴 > 출석부 — GET /admin/attendance 실데이터 (셀 출석 관리가 기록한
// 값을 주차 × 회원 표로 집계). 헤더의 "다운로드"는 RootNavigator 등록부에서 연결한다.
export function AdminAttendanceScreen() {
  const isAdmin = useMe()?.isAdmin === true;
  const { t } = useTranslation();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<AttendanceFilter>("all");
  const [selectedCellId, setSelectedCellId] = useState<string | null>(null);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const pickerSheetRef = useRef<AppSheetRef>(null);
  // 칸을 눌러 출석을 고치는 시트 — 누른 회원·주차만 들고, 현재 값은 조회 데이터에서 읽는다
  // (고친 직후 다시 받은 값이 시트에 바로 반영되게).
  const editSheetRef = useRef<AppSheetRef>(null);
  const [editTarget, setEditTarget] = useState<{ userId: string; weekIndex: number } | null>(null);
  const updateAttendance = useUpdateAdminAttendance();
  // 전체 필터에서 접어 둔 셀 그룹 id
  const [collapsedIds, setCollapsedIds] = useState<string[]>([]);
  const toggleGroup = (id: string) =>
    setCollapsedIds((prev) => (prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]));

  // 달 선택 — 시안의 날짜 바를 누르면 월 그리드가 펼쳐진다 (출석 관리 주차별 보기와 동일 그리드).
  const today = new Date();
  // 연도·월 토글 (SCRUM-236) — 해가 바뀌어도 지난해를 다시 볼 수 있게 연도도 고른다.
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth() + 1);
  const monthParam = `${year}-${String(month).padStart(2, "0")}`;

  // 셀/팀 선택지는 실데이터 — 아직 안 고른 상태면 첫 항목을 기본값으로 쓴다.
  const { data: cells } = useCells();
  const { data: teams } = useQuery({ queryKey: ["teams"], queryFn: fetchTeams });
  const cellId = selectedCellId ?? cells?.[0]?.id;
  const teamId = selectedTeamId ?? teams?.[0]?.id;

  const { data, isLoading, refetch } = useAdminAttendance({
    month: monthParam,
    scope: filter,
    groupId: filter === "cell" ? cellId : filter === "team" ? teamId : undefined,
  });
  const pullRefresh = usePullToRefresh(refetch);
  // 앞뒤 달 표를 미리 받아 둔다 — 월 토글로 옆 달을 고르면 바로 보인다 (SCRUM-239).
  const queryClient = useQueryClient();
  const attendanceParams = {
    month: monthParam,
    scope: filter,
    groupId: filter === "cell" ? cellId : filter === "team" ? teamId : undefined,
  };
  useEffect(() => {
    if (!data) return;
    if (attendanceParams.scope !== "all" && attendanceParams.groupId === undefined) return;
    for (const month of neighborMonths(monthParam)) {
      const params = { ...attendanceParams, month };
      void queryClient.prefetchQuery({
        queryKey: ["admin", "attendance", params],
        queryFn: () => fetchAdminAttendance(params),
        staleTime: 60_000,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 표가 도착한 뒤 한 번씩만
  }, [data, monthParam, filter, cellId, teamId, queryClient]);
  const dates = data?.dates ?? [];
  const groups = data?.groups ?? [];
  // 전체 보기에서는 멤버 없는 셀을 맨 아래로 모은다 ("셀 없음" 그룹은 멤버가 있을 때만 내려온다).
  const orderedGroups =
    filter === "all"
      ? [...groups.filter((g) => g.rows.length > 0), ...groups.filter((g) => g.rows.length === 0)]
      : groups;

  const pickerOptions = filter === "team" ? (teams ?? []) : (cells ?? []);
  const pickerValue =
    filter === "team"
      ? (teams?.find((team) => team.id === teamId)?.name ?? "")
      : (cells?.find((cell) => cell.id === cellId)?.name ?? "");

  // 시트가 보여줄 회원 행 — 전체 그룹에서 찾는다.
  const editRow = editTarget
    ? groups.flatMap((group) => group.rows).find((row) => row.id === editTarget.userId)
    : undefined;
  const editWeek = editRow && editTarget ? editRow.weeks[editTarget.weekIndex] : undefined;
  const editDateKey = editTarget ? data?.dateKeys?.[editTarget.weekIndex] : undefined;

  const handleCellPress = (userId: string, weekIndex: number) => {
    setEditTarget({ userId, weekIndex });
    editSheetRef.current?.open();
  };

  const handleMarkChange = (field: "worship" | "meeting", attended: boolean) => {
    // 저장 중에도 계속 누를 수 있다 — 표는 바로 바뀌고 저장은 차례로 간다 (SCRUM-244).
    if (!editTarget || !editDateKey) return;
    updateAttendance.mutate(
      { userId: editTarget.userId, date: editDateKey, [field]: attended },
      {
        onError: (error) => {
          const message = (error as { response?: { data?: { message?: string } } }).response?.data
            ?.message;
          Alert.alert(t("수정 실패"), message ?? t("잠시 후 다시 시도해주세요."));
        },
      },
    );
  };

  const handleOffDaysPress = () => {
    editSheetRef.current?.close();
    navigation.navigate("AdminOffDays");
  };

  // 소속 셀이 없어서 셀모임 칸이 막힌 회원 — 모임 없는 날이 아니라 셀 배정이 필요하다 (SCRUM-251).
  const handleCellManagePress = () => {
    editSheetRef.current?.close();
    navigation.navigate("AdminCellManage");
  };

  const handlePickerSelect = (optionId: string) => {
    if (filter === "team") {
      setSelectedTeamId(optionId);
    } else {
      setSelectedCellId(optionId);
    }
    pickerSheetRef.current?.close();
  };

  return (
    <View className="flex-1 bg-background-normal">
      <ScrollView
        contentContainerClassName="px-5 pt-4"
        contentContainerStyle={{ paddingBottom: 64 + insets.bottom }}
        refreshControl={<ThemedRefreshControl {...pullRefresh} />}
      >
        {/* 필터 */}
        <View className="flex-row flex-wrap items-center gap-x-5 gap-y-3">
          <RadioOption
            label={t("전체")}
            selected={filter === "all"}
            onPress={() => setFilter("all")}
          />
          <RadioOption
            label={t("특정 셀")}
            selected={filter === "cell"}
            onPress={() => setFilter("cell")}
          />
          <RadioOption
            label={t("특정 팀")}
            selected={filter === "team"}
            onPress={() => setFilter("team")}
          />
        </View>

        {/* 예배·셀모임이 없는 일요일 지정 — 지정한 날은 아래 표에서 "-"로 보인다.
            지정은 관리자만 한다 (SCRUM-342) — 임원에게는 출석 보기·수정만 열려 있다. */}
        {isAdmin && (
          <Pressable
            className="mt-4 flex-row items-center justify-between rounded-2.5 bg-background-alternative px-4 py-3"
            onPress={() => navigation.navigate("AdminOffDays")}
            style={({ pressed }) => (pressed ? { opacity: 0.6 } : null)}
          >
            <Text className="text-body-main text-primary-normal">{t("모임 없는 날 지정")}</Text>
            <Icon name="expand-right" size={14} color={colors.icon.normal} />
          </Pressable>
        )}

        {/* 선택한 셀/팀 — 전체 필터에서는 없음 */}
        {filter !== "all" && (
          <Pressable
            className="mt-4 h-12 flex-row items-center justify-between rounded-2.5 bg-background-muted px-4"
            onPress={() => pickerSheetRef.current?.open()}
            style={({ pressed }) => (pressed ? { opacity: 0.6 } : null)}
          >
            <Text className="text-body-regular text-text-alternative">
              {filter === "team" ? t("선택한 팀") : t("선택한 셀")}
            </Text>
            <View className="flex-row items-center gap-2">
              <Text className="text-body-main text-primary-normal">{pickerValue}</Text>
              <Icon name="expand-right" size={14} color={colors.icon.normal} />
            </View>
          </Pressable>
        )}

        {/* 날짜 — 연도·월 토글 (SCRUM-236) */}
        <View className="mt-4">
          <CalendarYearMonthPicker
            year={year}
            month={month}
            futureYears={0}
            onChange={(nextYear, nextMonth) => {
              setYear(nextYear);
              setMonth(nextMonth);
            }}
          />
        </View>

        {/* 범례 */}
        {/* 번역으로 길어지면 다음 줄로 넘어가게 wrap — 설명은 한 줄을 다 쓰고 색 범례는 그 아래로 내려간다. */}
        <View className="mt-4 flex-row flex-wrap items-center gap-x-2.5 gap-y-1">
          <Text className="text-caption-main text-text-alternative">
            {t("왼쪽 예배 · 오른쪽 셀모임 · 칸을 누르면 출석을 고쳐요")}
          </Text>
          <View className="flex-row items-center gap-1">
            <View className="h-3 w-3 bg-primary-normal" />
            <Text className="text-caption-main text-text-alternative">{t("출석")}</Text>
          </View>
          <View className="flex-row items-center gap-1">
            <View className="h-3 w-3 bg-background-muted" />
            <Text className="text-caption-main text-text-alternative">{t("결석")}</Text>
          </View>
          <View className="flex-row items-center gap-1">
            <View className="h-0.5 w-2.5 bg-background-assistive" />
            <Text className="text-caption-main text-text-alternative">{t("없음")}</Text>
          </View>
        </View>

        {/* 표 머리 */}
        <View className="mt-4 flex-row items-center pb-2">
          <Text className="flex-1 text-body-small-bold text-text-alternative">{t("이름")}</Text>
          {dates.map((date) => (
            <Text
              key={date}
              numberOfLines={1}
              className="w-12 text-center text-body-small-bold text-text-alternative"
            >
              {date}
            </Text>
          ))}
        </View>
        <View className="h-px bg-background-assistive" />

        {/* 출석 표 — 전체 필터는 셀별 그룹 헤더가 붙는다 */}
        {orderedGroups.map((group, groupIndex) => {
          const isEmpty = group.rows.length === 0;
          // 셀 사이 간격 — 멤버 있는 셀은 12px, 멤버 없는 셀 묶음은 앞과 16px 띄우고 서로는 붙인다.
          const gapClass =
            groupIndex === 0
              ? ""
              : isEmpty
                ? orderedGroups[groupIndex - 1].rows.length === 0
                  ? "mt-1"
                  : "mt-4"
                : "mt-3";
          return (
            <View key={group.id} className={filter === "all" ? gapClass : ""}>
              {filter === "all" && (
                <Pressable
                  className="-mx-5 h-9 flex-row items-center justify-between bg-background-muted px-5"
                  disabled={isEmpty}
                  onPress={() => toggleGroup(group.id)}
                >
                  <Text
                    className={
                      isEmpty
                        ? "text-body-regular text-text-alternative"
                        : "text-body-main text-text-normal"
                    }
                  >
                    {group.name}
                  </Text>
                  <View className="flex-row items-center gap-2">
                    <Text className="text-caption-main text-text-alternative">
                      {t("{{count}}명", { count: group.rows.length })}
                    </Text>
                    {!isEmpty && (
                      <View
                        style={{
                          transform: [
                            { rotate: collapsedIds.includes(group.id) ? "-90deg" : "0deg" },
                          ],
                        }}
                      >
                        <Icon name="arrow-drop-down" size={16} color={colors.icon.strongest} />
                      </View>
                    )}
                  </View>
                </Pressable>
              )}
              {!(filter === "all" && collapsedIds.includes(group.id)) &&
                group.rows.map((row, index) => (
                  <View key={row.id}>
                    {index > 0 && <View className="h-px bg-background-muted" />}
                    <View className="flex-row items-center py-2">
                      <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
                        <Text
                          numberOfLines={1}
                          className={
                            row.role
                              ? "shrink text-body-main text-text-normal"
                              : "shrink text-body-regular text-text-normal"
                          }
                        >
                          {row.name}
                        </Text>
                        {row.role === "leader" && (
                          <View className="rounded bg-primary-normal px-1.5 py-0.5">
                            <Text className="text-caption-small text-text-disable">
                              {t(row.roleLabel ?? "")}
                            </Text>
                          </View>
                        )}
                        {row.role === "viceLeader" && (
                          <View className="rounded border border-primary-normal bg-background-normal px-1.5 py-0.5">
                            <Text className="text-caption-small text-primary-normal">
                              {t(row.roleLabel ?? "")}
                            </Text>
                          </View>
                        )}
                      </View>
                      {row.weeks.map((week, weekIndex) => (
                        <Pressable
                          key={weekIndex}
                          onPress={() => handleCellPress(row.id, weekIndex)}
                          hitSlop={4}
                          style={({ pressed }) => (pressed ? { opacity: 0.5 } : null)}
                        >
                          <AttendanceMarkPair marks={week} />
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ))}
            </View>
          );
        })}
        {groups.length === 0 && (
          <Text className="pt-10 text-center text-body-medium text-text-alternative">
            {isLoading ? t("출석부를 불러오고 있어요.") : t("표시할 출석 기록이 없어요.")}
          </Text>
        )}
      </ScrollView>

      {/* 출석 수정 시트 — 관리자가 날짜 제한 없이 예배·셀모임 출석을 대신 고친다 (알림 없음) */}
      <AppSheet
        ref={editSheetRef}
        footer={
          <Pressable
            className="items-center bg-background-normal py-4"
            onPress={() => editSheetRef.current?.close()}
          >
            <Text className="text-body-regular text-text-alternative">{t("닫기")}</Text>
          </Pressable>
        }
      >
        <View className="gap-5 px-6 pb-4 pt-1">
          <Text className="text-body-main text-text-normal">
            {editRow?.name}
            {" · "}
            {editTarget ? (data?.dates?.[editTarget.weekIndex] ?? "") : ""}
          </Text>
          {(
            [
              { field: "worship", label: t("예배"), mark: editWeek?.[0] },
              { field: "meeting", label: t("셀모임"), mark: editWeek?.[1] },
            ] as const
          ).map(({ field, label, mark }) => (
            <View key={field} className="gap-2">
              <Text className="text-body-small text-text-alternative">{label}</Text>
              {mark === "-" && field === "meeting" && editRow?.hasCell === false ? (
                // 모임은 있는 날인데 이 회원이 어느 셀에도 속해 있지 않다 — 셀모임 출석은 셀 단위로
                // 기록해서 남길 곳이 없다. 모임 없는 날 지정이 아니라 셀 관리로 보낸다 (SCRUM-251).
                <Pressable
                  className="rounded-2.5 bg-background-muted px-4 py-3"
                  onPress={handleCellManagePress}
                >
                  <Text className="text-body-regular text-text-alternative">
                    {t(
                      "소속 셀이 없어서 셀모임 출석을 기록할 수 없어요. 셀에 배정하면 고칠 수 있어요.",
                    )}
                  </Text>
                  <Text className="mt-1 text-body-main text-primary-normal">
                    {t("셀 관리 열기")}
                  </Text>
                </Pressable>
              ) : mark === "-" ? (
                <Pressable
                  className="rounded-2.5 bg-background-muted px-4 py-3"
                  onPress={isAdmin ? handleOffDaysPress : undefined}
                  disabled={!isAdmin}
                >
                  <Text className="text-body-regular text-text-alternative">
                    {field === "worship"
                      ? t("예배가 없는 날이에요. 고치려면 먼저 모임 없는 날 지정을 바꿔주세요.")
                      : t("셀모임이 없는 날이에요. 고치려면 먼저 모임 없는 날 지정을 바꿔주세요.")}
                  </Text>
                  <Text className="mt-1 text-body-main text-primary-normal">
                    {t("모임 없는 날 지정 열기")}
                  </Text>
                </Pressable>
              ) : (
                <View className="flex-row gap-3">
                  {([true, false] as const).map((attended) => {
                    const selected = (mark === "O") === attended;
                    return (
                      <Pressable
                        key={String(attended)}
                        className={
                          selected
                            ? "h-11 flex-1 items-center justify-center rounded-2.5 bg-primary-normal"
                            : "h-11 flex-1 items-center justify-center rounded-2.5 bg-background-muted"
                        }
                        onPress={() => handleMarkChange(field, attended)}
                      >
                        <Text
                          className={
                            selected
                              ? "text-body-main text-text-disable"
                              : "text-body-regular text-text-normal"
                          }
                        >
                          {attended ? t("출석") : t("결석")}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          ))}
        </View>
      </AppSheet>

      {/* 셀/팀 선택 시트 (시안 액션시트) */}
      <AppSheet
        ref={pickerSheetRef}
        footer={
          <Pressable
            className="items-center bg-background-normal py-4"
            onPress={() => pickerSheetRef.current?.close()}
          >
            <Text className="text-body-regular text-text-alternative">{t("취소")}</Text>
          </Pressable>
        }
      >
        <View className="px-6 pb-2 pt-1">
          {pickerOptions.map((option) => (
            <Pressable
              key={option.id}
              className="py-3"
              onPress={() => handlePickerSelect(option.id)}
              style={({ pressed }) => (pressed ? { opacity: 0.6 } : null)}
            >
              <Text
                className={
                  option.name === pickerValue
                    ? "text-body-main text-primary-normal"
                    : "text-body-regular text-text-normal"
                }
              >
                {option.name}
              </Text>
            </Pressable>
          ))}
        </View>
      </AppSheet>
    </View>
  );
}
