import type { HomeBanner, MeResponse } from "@onnuri/shared";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Image, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Avatar } from "../../shared/components/base/Avatar";
import { Button } from "../../shared/components/base/Button";
import { TAB_BAR_HEIGHT } from "../../shared/components/base/BottomNav";
import { HEADER_ROW_HEIGHT, NotificationBell } from "../../shared/components/base/Header";
import { Icon } from "../../shared/components/base/Icon";
import { useHideTabBarOnScroll } from "../../shared/hooks/useHideTabBarOnScroll";
import { i18n } from "../../shared/i18n";
import { apiClient } from "../../shared/api/client";
import { signOut } from "../../shared/api/session";
import { useAuthStore } from "../../shared/store/useAuthStore";
import { colors } from "../../shared/theme/tokens";
import type { RootStackParamList } from "../../shared/types/navigation";
import { useLeaderRooms } from "../leader-room/api";
import { fetchMe } from "../profile/api";
import { useMyStats } from "./api";
import { MenuLinkCard, type MenuLink } from "./components/MenuLinkCard";
import { ProfileInfoCard } from "./components/ProfileInfoCard";
import { RoleBadge } from "./components/RoleBadge";
import { StatsCard } from "./components/StatsCard";
import type { UserRole } from "./types";


// 등급 = isAdmin + 멤버십 역할 (docs/erd.md — 부셀장은 셀장과 동일 권한이라 같은 등급으로 본다).
// 겸직(예: 셀장+팀장)은 시안이 등급당 한 variant만 정의해 관리자 > 셀장 > 팀장 순으로
// 하나만 보여준다 — types.ts 주석 참고, 겸직 표현이 필요해지면 재검토.
// isAdmin은 me와 별도로 받는다 — 세션 유저(로그인 응답)에도 있어서 /users/me 도착 전에
// 관리자 배지를 먼저 띄울 수 있다 (셀장/팀장은 소속 정보가 필요해 조회 후에만 안다).
function deriveRole(me: MeResponse | undefined, isAdmin: boolean): UserRole {
  if (isAdmin) return "admin";
  if (!me) return "member";
  if (me.cell && me.cell.role !== "MEMBER") return "cellLeader";
  if (me.teams.some((team) => team.role === "LEADER")) return "teamLeader";
  return "member";
}

// 등급별 관리 메뉴 (시안 확정). 일반 유저는 관리 카드가 없다.
interface RoleLinkHandlers {
  onBoardManagePress?: () => void;
  onTeamMemberPress?: () => void;
  onCellManagePress?: () => void;
  onFollowerNoteManagePress?: () => void;
  onFollowerNotePress?: () => void;
  onAttendancePress?: () => void;
  onMemberListPress?: () => void;
  onAttendanceSheetPress?: () => void;
  onQtManagePress?: () => void;
  onPrayerManagePress?: () => void;
  onBannerManagePress?: () => void;
  onReportManagePress?: () => void;
}

function getRoleLinks(role: UserRole, team: string, handlers: RoleLinkHandlers): MenuLink[] {
  switch (role) {
    case "teamLeader":
      return [
        { label: i18n.t("{{team}} 게시판 관리", { team }), onPress: handlers.onBoardManagePress },
        { label: i18n.t("{{team}} 팀원 관리", { team }), onPress: handlers.onTeamMemberPress },
      ];
    case "cellLeader":
      // 셀 페이지 > 내 셀 > 관리 탭과 같은 화면으로 가는 지름길 — 내 셀 id로 연결한다.
      return [
        { label: i18n.t("팔로워 노트"), onPress: handlers.onFollowerNotePress },
        { label: i18n.t("출석 관리"), onPress: handlers.onAttendancePress },
      ];
    case "admin":
      // 2026-09-09 관리자 시안 기준 4개 — 첫 항목은 "팔로워 노트"였다가 셀 관리로 변경
      // (2026-09-10 지환님: 셀 전체 목록에서 생성·편집·삭제). 기도제목 관리는 별도 화면이
      // 아니라 같은 게시판이다 — 관리자에겐 실명 표시·삭제 줄이 붙는다 (2026-09-23 확정).
      // 팔로워 노트 관리(SCRUM-181)는 목사님이 가장 자주 보는 곳이라 맨 위에 둔다.
      return [
        { label: i18n.t("팔로워 노트 관리"), onPress: handlers.onFollowerNoteManagePress },
        { label: i18n.t("셀 관리"), onPress: handlers.onCellManagePress },
        { label: i18n.t("회원 관리"), onPress: handlers.onMemberListPress },
        { label: i18n.t("출석부"), onPress: handlers.onAttendanceSheetPress },
        { label: i18n.t("큐티나눔 관리"), onPress: handlers.onQtManagePress },
        { label: i18n.t("기도제목 관리"), onPress: handlers.onPrayerManagePress },
        { label: i18n.t("홈 배너 관리"), onPress: handlers.onBannerManagePress },
        // 신고 관리 (SCRUM-199) — 신고가 오면 알림으로도 온다
        { label: i18n.t("신고 관리"), onPress: handlers.onReportManagePress },
      ];
    case "member":
      return [];
  }
}

export function MyPageScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const session = useAuthStore((state) => state.session);
  const handleHideTabBarScroll = useHideTabBarOnScroll();

  // 게스트는 /users/me가 401이라 조회하지 않는다 — 게스트용 로그인 유도 UI는 별도 작업.
  const { data: me } = useQuery({
    queryKey: ["me"],
    queryFn: fetchMe,
    enabled: session.status === "authenticated",
  });

  // 통계 3종 — 도착 전에는 0으로 그린다 (카드 자리를 비우면 레이아웃이 튄다).
  const { data: myStats } = useMyStats(session.status === "authenticated");
  const stats = [
    {
      label: t("큐티나눔"),
      value: myStats?.qtShareCount ?? 0,
      // 내가 쓴 글 모아보기 — 큐티나눔 게시판을 "내 글" 상태로 연다 (게스트는 통계가 없어 안 눌림).
      onPress: me ? () => navigation.navigate("QtBoard", { mine: true }) : undefined,
    },
    { label: t("출석주수"), value: myStats?.attendanceWeeks ?? 0 },
    {
      label: t("기도제목"),
      value: myStats?.prayerCount ?? 0,
      // 내가 쓴 기도제목 모아보기 — 기도제목 게시판의 "내 기도제목" 화면을 연다.
      onPress: me ? () => navigation.navigate("PrayerMine") : undefined,
    },
  ];

  // 아바타 탭 → 확대 보기 (2026-10-07 확정: 마이페이지는 보기 전용, 사진 변경은
  // 설정 > 회원 정보 수정의 아바타 편집기에서만).
  const handleAvatarPress = () => {
    if (!me) return;
    navigation.navigate("AvatarViewer", { imageUrl: me.avatarUrl });
  };

  // /users/me가 오기 전까지는 세션의 유저(로그인 응답)로 이름을 먼저 그린다.
  const sessionUser = session.status === "authenticated" ? session.user : null;
  const name = me?.name ?? sessionUser?.name ?? t("게스트");
  const cell = me?.cell?.name ?? t("없음");
  // 팀은 여러 개일 수 있다 — 표시는 쉼표로 잇고, 팀장 메뉴는 내가 팀장인 첫 팀 기준이다.
  const leaderTeam = me?.teams.find((item) => item.role === "LEADER");
  const team = leaderTeam?.name ?? me?.team?.name ?? t("없음");
  const role = deriveRole(me, me?.isAdmin ?? sessionUser?.isAdmin ?? false);

  // 관리자면 홈 배너 관리 목록과 배너 사진을 미리 받아 둔다 — 들어가면 바로 보이게 (SCRUM-239).
  const queryClient = useQueryClient();
  useEffect(() => {
    if (role !== "admin") return;
    void queryClient
      .fetchQuery({
        queryKey: ["admin", "banners"],
        queryFn: () => apiClient.get<HomeBanner[]>("/notices/banners").then((res) => res.data),
      })
      .then((banners) => {
        for (const banner of banners) if (banner.imageUrl) void Image.prefetch(banner.imageUrl);
      })
      .catch(() => undefined);
  }, [role, queryClient]);
  const myTeamId = leaderTeam?.id ?? me?.team?.id;
  // 리더 방 안 읽은 수 합계 — 권한이 없으면 요청하지 않는다.
  const { data: leaderRooms } = useLeaderRooms(me?.canUseLeaderRooms === true);
  const leaderUnread = (leaderRooms ?? []).reduce((sum, room) => sum + room.unreadCount, 0);

  const roleLinks = getRoleLinks(role, team, {
    // 팀장 메뉴 — 내 팀이 있어야 갈 곳이 정해진다 (teamLeader 판정 자체가 me.team 기준이라 항상 있다).
    onBoardManagePress: myTeamId
      ? () => navigation.navigate("TeamBoardManage", { teamId: myTeamId })
      : undefined,
    onTeamMemberPress: myTeamId
      ? () => navigation.navigate("TeamMemberAdmin", { teamId: myTeamId })
      : undefined,
    onCellManagePress: () => navigation.navigate("AdminCellManage"),
    onFollowerNoteManagePress: () => navigation.navigate("AdminFollowerNotes"),
    // 셀장 메뉴 — 내 셀이 있어야 갈 곳이 정해진다 (cellLeader 판정 자체가 me.cell 기준이라 항상 있다).
    onFollowerNotePress: me?.cell
      ? () => navigation.navigate("FollowerNoteBoard", { cellId: me.cell!.id })
      : undefined,
    onAttendancePress: me?.cell
      ? () => navigation.navigate("CellAttendance", { cellId: me.cell!.id })
      : undefined,
    onMemberListPress: () => navigation.navigate("AdminMemberList"),
    onAttendanceSheetPress: () => navigation.navigate("AdminAttendance"),
    // 큐티나눔 관리도 같은 게시판이다 — 관리자는 글쓰기·모든 글 수정·삭제가 된다.
    onQtManagePress: () => navigation.navigate("QtBoard"),
    onPrayerManagePress: () => navigation.navigate("PrayerBoard"),
    onBannerManagePress: () => navigation.navigate("AdminBannerManage"),
    onReportManagePress: () => navigation.navigate("AdminReports"),
  });
  // 전체 리더 방 — 팀장·팔로워(셀장·부셀장)·관리자에게만 보이는 입구. 방에 안 읽은 메시지가 있으면 빨간 점을 단다.
  // 관리 카드의 첫 줄에 둬서 점이 바로 눈에 띄게 한다.
  if (me?.canUseLeaderRooms) {
    roleLinks.unshift({
      label: t("전체 리더 방"),
      onPress: () => navigation.navigate("LeaderRoomList"),
      unreadCount: leaderUnread,
    });
  }
  // 팀 팔로워 노트 (SCRUM-180) — 팀장이면 등급(겸직 셀장 등)과 무관하게 '전체 리더 방' 바로 밑에 둔다.
  // 누르면 내가 팀장인 첫 팀의 노트 목록으로 간다. 셀장을 겸하면 셀 노트와 헷갈리지 않게 이름을 나눈다.
  if (leaderTeam) {
    const cellNoteLink = roleLinks.find((link) => link.label === t("팔로워 노트"));
    if (cellNoteLink) cellNoteLink.label = t("셀 팔로워 노트");
    roleLinks.splice(me?.canUseLeaderRooms ? 1 : 0, 0, {
      label: t("팀 팔로워 노트"),
      onPress: () => navigation.navigate("TeamFollowerNoteBoard", { teamId: leaderTeam.id }),
    });
  }
  // 임원 (SCRUM-342) — 관리자가 아니어도 회원 관리와 출석부가 붙는다. 팀장·셀장을 겸하면 그 메뉴 아래에 이어진다.
  // 묵상·공지·소그룹은 각 게시판 안에서 버튼이 보인다 (따로 메뉴를 두지 않는다).
  if (role !== "admin" && me?.isExecutive === true) {
    roleLinks.push(
      { label: t("회원 관리"), onPress: () => navigation.navigate("AdminMemberList") },
      { label: t("출석부"), onPress: () => navigation.navigate("AdminAttendance") },
    );
  }
  // 업로드 권한이 켜진 팀의 팀원(팀장 포함)에게는 등급과 무관하게 해당 메뉴가 붙는다.
  // 관리자는 이미 홈 배너 관리가 있으니 중복해서 붙이지 않는다.
  if (role !== "admin") {
    if (me?.canUploadBulletin) {
      roleLinks.push({ label: t("주보 올리기"), onPress: () => navigation.navigate("BulletinWrite") });
    }
    if (me?.canManageBanner) {
      roleLinks.push({
        label: t("홈 배너 관리"),
        onPress: () => navigation.navigate("AdminBannerManage"),
      });
    }
  }

  // 게스트 세션을 끝내면 RootNavigator가 로그인 화면으로 전환한다 (저장된 토큰이 없어 signOut은 불필요,
  // 뒤로가기로 게스트 복귀).
  const handleGuestLoginPress = () => {
    useAuthStore.getState().startLoginFromGuest();
  };

  const handleLogoutPress = () => {
    // 토큰·푸시·계정별 캐시까지 정리한다 (설정 로그아웃과 동일).
    void signOut();
  };

  return (
    // 아이폰 시스템 탭바는 화면의 맨 바깥에 있는 스크롤 뷰만 찾아 스크롤 시 접힌다 (SCRUM-334) —
    // 스크롤 뷰를 View로 한 겹 감싸면 못 찾아서, 배경색을 ScrollView에 직접 준다 (홈과 같은 구조).
    <>
      <ScrollView
        className="flex-1 bg-background-alternative"
        // 탭바가 오버레이라 콘텐츠가 그 뒤로 지나간다 — 로그아웃이 탭바에 가리지 않게
        // 탭바 높이 + 홈 인디케이터만큼 바닥 여백을 준다 (기존 pb-10 포함).
        // 위·아래 안전영역을 여기서 직접 주므로, 아이폰 탭 내비게이터가 스크롤 뷰에 inset을 또 얹지 않게
        // 탭 옵션에서 꺼 두었다 (BottomTabNavigator의 overrideScrollViewContentInsetAdjustmentBehavior, SCRUM-348).
        contentContainerStyle={{
          paddingTop: insets.top,
          paddingBottom: 40 + TAB_BAR_HEIGHT + insets.bottom,
        }}
        contentContainerClassName="px-5"
        onScroll={handleHideTabBarScroll}
        scrollEventThrottle={16}
      >
        {/* 상단 액션 바 — 이 화면은 main 헤더(로고+앱 이름) 대신 알림·설정 아이콘만 쓴다 (시안).
            홈의 종 아이콘과 같은 자리에 오게 main 헤더와 같은 높이의 줄 안에서 가운데 정렬하고,
            화면 여백(px-5)을 4만큼 되돌려 헤더 여백(16)에 맞춘다 (SCRUM-348). */}
        <View
          className="-mx-1 flex-row items-center justify-end gap-2"
          style={{ height: HEADER_ROW_HEIGHT }}
        >
          <Pressable onPress={() => navigation.navigate("Notifications")}>
            <NotificationBell />
          </Pressable>
          <Pressable onPress={() => navigation.navigate("Settings")}>
            <Icon name="setting" size={28} color={colors.icon.strong} />
          </Pressable>
        </View>

        {/* 프로필 영역 */}
        <View className="mt-5 items-center">
          {/* 탭하면 확대 보기 — 변경이 아니라서 연필 뱃지는 두지 않는다. 게스트는 me가 없어 눌리지 않는다. */}
          <Pressable
            onPress={handleAvatarPress}
            disabled={!me}
            style={({ pressed }) => (pressed ? { opacity: 0.8 } : null)}
          >
            {/* 사진 없을 때의 기본 이미지는 Avatar가 그린다 (OY 심볼 — 온보딩·댓글과 통일) */}
            <Avatar imageUrl={me?.avatarUrl} size={100} />
          </Pressable>
          <Text className="mt-2.5 text-center text-title text-text-normal">
            {t("{{name}}님,\n안녕하세요!", { name })}
          </Text>
          {role !== "member" && (
            <View className="mt-2.5">
              <RoleBadge role={role} teamName={team} />
            </View>
          )}
        </View>

        {/* 카드 목록 — 시안 간격: 카드 사이 13px */}
        <View className="mt-9 gap-3.25">
          <StatsCard stats={stats} />
          {roleLinks.length > 0 && <MenuLinkCard links={roleLinks} />}
          <ProfileInfoCard
            rows={[
              { label: t("이름"), value: name },
              // 청년부 1부·2부 (SCRUM-292) — 서버가 생년월일로 계산한다. 해당이 없으면(20살 미만·
              // 생년월일 미입력·게스트) 줄 자체를 그리지 않는다.
              ...(me?.partLabel ? [{ label: t("소속 부"), value: me.partLabel }] : []),
              {
                label: t("소속 셀"),
                value: cell,
                // 눌러서 내 셀 페이지로 — 소속이 없으면 "없음"만 그린다.
                links: me?.cell
                  ? [
                      {
                        label: me.cell.name,
                        onPress: () => navigation.navigate("CellDetail", { cellId: me.cell!.id }),
                      },
                    ]
                  : undefined,
              },
              {
                label: t("소속 팀"),
                value: me && me.teams.length > 0 ? me.teams.map((item) => item.name).join(", ") : t("없음"),
                links: me?.teams.map((item) => ({
                  label: item.name,
                  onPress: () => navigation.navigate("TeamStoryDetail", { teamId: item.id }),
                })),
              },
            ]}
          />
          <MenuLinkCard
            links={[
              // 내가 신청·참여 중인 모임 모아보기 — 게시판에서 매번 찾지 않게 하는 지름길.
              // 관리자는 소그룹에 참여하지 않으므로 빈 "내 소그룹" 대신 게시판(관리 분기)으로 간다.
              {
                label: t("취향 소그룹"),
                onPress: () =>
                  navigation.navigate(role === "admin" ? "GroupMeeting" : "MyGroupMeetings"),
              },
              // 임원은 소그룹에 참여도 하고 관리도 한다 — "내 소그룹"은 그대로 두고 관리용 입구를 하나 더 둔다 (SCRUM-342).
              ...(role !== "admin" && me?.isExecutive === true
                ? [{ label: t("취향 소그룹 관리"), onPress: () => navigation.navigate("GroupMeeting") }]
                : []),
              {
                label: t("공지사항"),
                onPress: () => navigation.navigate("NoticeList"),
              },
            ]}
          />
        </View>

        {session.status === "guest" ? (
          // 게스트는 로그아웃할 계정이 없다 — 로그인 화면으로 가는 버튼을 둔다.
          // 로그인과 회원가입은 같은 소셜 로그인 화면이다 (처음이면 가입 + 프로필 설정이 이어진다).
          <View className="mt-5">
            <Button label={t("로그인 · 회원 가입하기")} onPress={handleGuestLoginPress} />
          </View>
        ) : (
          <Pressable className="mt-5 self-start pl-4.5" onPress={handleLogoutPress}>
            <Text className="text-caption-main text-text-alternative">{t("로그아웃")}</Text>
          </Pressable>
        )}
      </ScrollView>
    </>
  );
}
