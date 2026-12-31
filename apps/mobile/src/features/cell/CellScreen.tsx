import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { TAB_BAR_HEIGHT } from "../../shared/components/base/BottomNav";
import { Button } from "../../shared/components/base/Button";
import { Header, HEADER_ROW_HEIGHT, HEADER_SUB_TOP_PADDING } from "../../shared/components/base/Header";
import { useHideTabBarOnScroll } from "../../shared/hooks/useHideTabBarOnScroll";
import { useAuthStore } from "../../shared/store/useAuthStore";
import type { RootStackParamList } from "../../shared/types/navigation";
import { useExitEditingAfterSave } from "../../shared/utils/editSession";
import { CellManageList } from "../admin/components/CellManageList";
import { useMe } from "../profile/useMe";
import { useCells } from "./api";
import { CellListRow } from "./components/CellListRow";
import { usePullToRefresh } from "../../shared/hooks/usePullToRefresh";
import { ThemedRefreshControl } from "../../shared/components/base/ThemedRefreshControl";

// 하단 탭 "셀 페이지"의 진입 화면. 일반 유저는 내 셀 하나만 보이고(2026-10-18 확정 — 다른 셀은
// 서버도 열람을 막는다), 그 행을 누르면 셀의 페이지(소식/갤러리/구성원/관리 4탭)로 들어간다.
// 하단 탭바는 이 화면에서만 보이고, 개별 셀 페이지부터는 루트 스택 push라 탭바가 없다.
// 관리자는 이 탭이 바로 셀 관리(생성·편집·삭제 목록)로 뜬다 (2026-09-11 지환님 확정) —
// 마이페이지 관리자 메뉴의 셀 관리와 같은 목록(CellManageList)을 탭 껍데기만 바꿔 그린다.
export function CellScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const handleHideTabBarScroll = useHideTabBarOnScroll();
  const isGuest = useAuthStore((state) => state.session.status === "guest");
  // 셀이 적어 목록이 화면보다 짧아도 살짝 스크롤돼 탭바가 숨겨지게 최소 높이를 잡는다.
  const [listHeight, setListHeight] = useState(0);

  const { data: cells, isLoading, refetch } = useCells();
  const pullRefresh = usePullToRefresh(refetch);
  // "나의 셀" 뱃지 기준은 /users/me의 현재 소속 — 게스트는 me가 없어 뱃지가 안 붙는다.
  const me = useMe();

  // 관리자는 헤더 ⋮ > 편집하기로 행마다 수정·삭제 아이콘을 켠다.
  const isAdmin = me?.isAdmin === true;
  const [editing, setEditing] = useState(false);
  // 한 건을 수정해 저장하고 돌아오면 편집 모드를 자동으로 끝낸다 (SCRUM-323). 삭제는 유지한다.
  useExitEditingAfterSave("cell", setEditing);
  useLayoutEffect(() => {
    if (!isAdmin) {
      navigation.setOptions({ headerShown: false });
      return;
    }
    navigation.setOptions({
      headerShown: true,
      header: () =>
        editing ? (
          <Header
            variant="sub"
            title={t("셀 관리")}
            rightAction="text"
            rightLabel={t("완료")}
            onPressRightLabel={() => setEditing(false)}
          />
        ) : (
          <Header
            variant="sub"
            title={t("셀 관리")}
            rightAction="more"
            menuItems={[{ icon: "edit", label: t("편집하기"), onPress: () => setEditing(true) }]}
          />
        ),
    });
  }, [navigation, isAdmin, editing, t]);

  // GET /cells는 프로필 설정 선택지라 전체 셀을 주지만, 여기서는 내 셀만 거른다.
  // 활동이 끝난 셀은 목록에 안 오므로 소속이 있어도 안내 화면이 뜬다 (기존 목록과 같은 동작).
  const myCells = (cells ?? []).filter((cell) => cell.id === me?.cell?.id);

  // 아이폰의 시스템 탭바는 탭 누름을 막을 수 없어 게스트도 이 화면에 들어온다 (SCRUM-331) —
  // 안드로이드는 BottomNav가 누르는 순간 로그인 안내를 띄우고 이동을 막는다. 여기서는 같은
  // 안내를 화면 안에 두고, 버튼으로 로그인 화면에 보낸다 (마이페이지 게스트 버튼과 같은 동작).
  if (isGuest) {
    return (
      <View className="flex-1 bg-background-normal" style={{ paddingTop: insets.top }}>
        {/* sub 헤더(팀스토리·셀 관리)와 제목 높이·굵기를 맞춘다 (SCRUM-348) */}
        <View
          className="items-center justify-center"
          style={{ height: HEADER_ROW_HEIGHT, paddingTop: HEADER_SUB_TOP_PADDING }}
        >
          <Text className="font-pretendard-semibold text-heading-small text-text-normal">{t("내 셀")}</Text>
        </View>
        <View className="flex-1 justify-center gap-5 px-5 pb-20">
          <Text className="text-center text-body-medium text-text-alternative">
            {t("셀 페이지는 로그인 후 이용할 수 있어요.")}
          </Text>
          <Button
            label={t("로그인 · 회원 가입하기")}
            onPress={() => useAuthStore.getState().startLoginFromGuest()}
          />
        </View>
      </View>
    );
  }

  if (isAdmin) {
    // 헤더는 위 useLayoutEffect가 등록한다 — 생성은 목록 끝의 점선 "셀 생성" 행 (2026-09-21 시안).
    // 목록(ScrollView)을 View로 감싸지 않는다 — 아이폰 시스템 탭바가 스크롤 뷰를 못 찾는다 (SCRUM-334).
    return (
      <CellManageList
        editing={editing}
        bottomInset={TAB_BAR_HEIGHT + insets.bottom}
        onScroll={handleHideTabBarScroll}
      />
    );
  }

  return (
    // 아이폰 시스템 탭바는 화면의 맨 바깥에 있는 스크롤 뷰만 찾아 스크롤 시 접힌다 (SCRUM-334) —
    // 스크롤 뷰를 View로 한 겹 감싸면 못 찾아서, 배경색을 스크롤 뷰에 직접 준다 (홈과 같은 구조).
    <>
      {/* 시안 헤더는 뒤로가기 없는 가운데 타이틀 하나라, main/sub 헤더 대신 직접 그린다
          (마이페이지가 액션 바를 직접 그리는 것과 같은 방식). 타이틀 스타일은 시안 근사(heading-small). */}
      <View className="bg-background-normal" style={{ paddingTop: insets.top }}>
        {/* sub 헤더(팀스토리·셀 관리)와 제목 높이·굵기를 맞춘다 (SCRUM-348) */}
        <View
          className="items-center justify-center"
          style={{ height: HEADER_ROW_HEIGHT, paddingTop: HEADER_SUB_TOP_PADDING }}
        >
          <Text className="font-pretendard-semibold text-heading-small text-text-normal">{t("내 셀")}</Text>
        </View>
      </View>

      <FlatList
        className="flex-1 bg-background-normal"
        data={myCells}
        keyExtractor={(cell) => cell.id}
        contentContainerClassName="px-5 pt-3"
        // 탭바가 오버레이라 스크롤 콘텐츠가 그 뒤로 지나간다 — 목록 끝이 탭바에
        // 가리지 않게 탭바 높이 + 홈 인디케이터만큼 바닥 여백을 준다 (기존 pb-10 포함).
        contentContainerStyle={{
          paddingBottom: 40 + TAB_BAR_HEIGHT + insets.bottom,
          minHeight: listHeight > 0 ? listHeight + 80 : undefined,
        }}
        onLayout={(event) => setListHeight(event.nativeEvent.layout.height)}
        onScroll={handleHideTabBarScroll}
        scrollEventThrottle={16}
        refreshControl={<ThemedRefreshControl {...pullRefresh} />}
        renderItem={({ item }) => (
          <CellListRow
            cell={item}
            isMyCell={item.id === me?.cell?.id}
            onPress={() => navigation.navigate("CellDetail", { cellId: item.id })}
          />
        )}
        ListEmptyComponent={
          <View className="items-center gap-1 pt-10">
            <Text className="text-center text-body-medium text-text-alternative">
              {isLoading ? t("셀 정보를 불러오고 있어요.") : t("아직 소속된 셀이 없어요.")}
            </Text>
            {!isLoading && (
              <Text className="text-center text-body-small text-text-alternative">
                {t("관리자가 셀에 추가하면 여기에 나타나요.")}
              </Text>
            )}
          </View>
        }
      />
    </>
  );
}
