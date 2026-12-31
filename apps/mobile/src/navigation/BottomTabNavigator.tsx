import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import {
  createNativeBottomTabNavigator,
  type NativeBottomTabIcon,
} from "@react-navigation/bottom-tabs/unstable";
import { useTranslation } from "react-i18next";
import { Platform } from "react-native";

import { CellScreen } from "../features/cell/CellScreen";
import { HomeScreen } from "../features/home/HomeScreen";
import { MyPageScreen } from "../features/my-page/MyPageScreen";
import { SermonScreen } from "../features/sermon/SermonScreen";
import { TeamStoryScreen } from "../features/team-story/TeamStoryScreen";
import { BottomNav } from "../shared/components/base/BottomNav";
import { Header } from "../shared/components/base/Header";
import { useThemeColors } from "../shared/theme/useThemeColors";
import type { RootTabParamList } from "../shared/types/navigation";

const Tab = createBottomTabNavigator<RootTabParamList>();
const NativeTab = createNativeBottomTabNavigator<RootTabParamList>();

// 아이폰 탭 아이콘 — 애플 기본 아이콘(SF Symbols). 보고 있는 탭만 속을 채운 그림으로 바꾼다
// (BottomNav의 선/채움 규칙과 같다).
const sfSymbol =
  (line: string, fill: string) =>
  ({ focused }: { focused: boolean }): NativeBottomTabIcon =>
    ({ type: "sfSymbol", name: focused ? fill : line }) as NativeBottomTabIcon;

// 아이폰은 시스템이 그리는 탭바를 쓴다 (SCRUM-331) — iOS 26에서는 리퀴드 글래스로, 그 이전
// 버전에서는 기본 탭바로 보인다. 직접 그린 BottomNav로는 리퀴드 글래스를 낼 수 없어서다.
// 시스템 탭바라서 달라지는 점:
//  - 가운데 말씀 버튼은 튀어나온 원형이 아니라 다른 탭과 같은 모양의 탭이다.
//  - 스크롤로 탭바를 줄이는 동작은 시스템(tabBarMinimizeBehavior)이 맡는다.
//  - 탭 누름을 막을 수 없어, 게스트의 셀 페이지 안내는 CellScreen이 화면 안에서 한다.
function IosTabNavigator() {
  const { t } = useTranslation();
  const themeColors = useThemeColors();
  return (
    <NativeTab.Navigator
      screenOptions={{
        header: () => <Header variant="main" />,
        tabBarActiveTintColor: themeColors.primary.normal,
        tabBarMinimizeBehavior: "onScrollDown",
      }}
    >
      <NativeTab.Screen
        name="Home"
        component={HomeScreen}
        options={{ title: t("홈"), tabBarIcon: sfSymbol("house", "house.fill") }}
      />
      <NativeTab.Screen
        name="TeamStory"
        component={TeamStoryScreen}
        options={{
          title: t("팀 스토리"),
          tabBarIcon: sfSymbol("megaphone", "megaphone.fill"),
          header: () => <Header variant="sub" title={t("팀스토리")} rightAction="none" hideBack />,
        }}
      />
      <NativeTab.Screen
        name="Sermon"
        component={SermonScreen}
        options={{ title: t("말씀"), tabBarIcon: sfSymbol("book", "book.fill") }}
      />
      <NativeTab.Screen
        name="Cell"
        component={CellScreen}
        options={{
          title: t("셀 페이지"),
          headerShown: false,
          tabBarIcon: sfSymbol("bubble.left.and.bubble.right", "bubble.left.and.bubble.right.fill"),
        }}
      />
      <NativeTab.Screen
        name="MyPage"
        component={MyPageScreen}
        options={{
          title: t("MY"),
          headerShown: false,
          // 헤더가 없는 화면이라 위쪽 안전영역을 화면이 직접 띄운다 (paddingTop: insets.top). 기본값(true)이면
          // 내비게이터가 맨 바깥 스크롤 뷰에 안전영역 inset을 자동으로 또 얹어, 상단 아이콘이 상태바 높이만큼
          // 두 번 내려간다 (SCRUM-334에서 스크롤 뷰를 맨 바깥으로 올린 뒤 생긴 문제, SCRUM-348).
          overrideScrollViewContentInsetAdjustmentBehavior: false,
          tabBarIcon: sfSymbol("person", "person.fill"),
        }}
      />
    </NativeTab.Navigator>
  );
}

// 기본 탭바 대신 BottomNav를 쓴다 — 가운데 말씀 버튼이 탭바 위로 튀어나오고 배경/그림자도
// 시안 값이라 기본 탭바 옵션으로는 맞출 수 없다. 라벨은 BottomNav가 여기 title에서 읽는다.
//
// 탭바가 오버레이(absolute)라 화면 콘텐츠는 탭바 뒤까지 이어진다 — 하단 여백은 sceneStyle
// 공통 패딩이 아니라 각 화면이 스크롤 콘텐츠 패딩(TAB_BAR_HEIGHT + inset)으로 확보한다.
// 그래야 탭바가 스크롤로 숨었을 때 빈 띠 대신 콘텐츠가 보인다.
export function BottomTabNavigator() {
  return Platform.OS === "ios" ? <IosTabNavigator /> : <CustomTabNavigator />;
}

function CustomTabNavigator() {
  const { t } = useTranslation();
  return (
    <Tab.Navigator
      tabBar={(props) => <BottomNav {...props} />}
      screenOptions={{
        header: () => <Header variant="main" />,
      }}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ title: t("홈") }} />
      {/* 팀스토리만 sub 헤더를 쓴다. 하단 탭이 보이는 화면이라 홈 버튼은 두지 않는다 —
          관리자용 ⋮ 메뉴는 TeamStoryScreen이 헤더를 직접 등록해서 붙인다. */}
      <Tab.Screen
        name="TeamStory"
        component={TeamStoryScreen}
        options={{
          title: t("팀 스토리"),
          header: () => <Header variant="sub" title={t("팀스토리")} rightAction="none" hideBack />,
        }}
      />
      {/* 가운데 원형 버튼. 시안에 라벨이 없어서 title은 화면에 안 보이고 접근성 레이블로만 쓰인다. */}
      <Tab.Screen name="Sermon" component={SermonScreen} options={{ title: t("말씀") }} />
      {/* 전체 셀 목록도 main 헤더 대신 화면이 직접 그리는 가운데 타이틀을 쓴다 (시안). */}
      <Tab.Screen name="Cell" component={CellScreen} options={{ title: t("셀 페이지"), headerShown: false }} />
      {/* 마이페이지는 main 헤더 없이 화면 안의 알림·설정 액션 바만 쓴다 (시안). */}
      <Tab.Screen name="MyPage" component={MyPageScreen} options={{ title: t("MY"), headerShown: false }} />
    </Tab.Navigator>
  );
}
