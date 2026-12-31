import { useNavigation } from "@react-navigation/native";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useUnreadNotificationCount } from "../../api/notifications";
import { useHasUnreadChats } from "../../../features/chat/useHasUnreadChats";
import { useAuthStore } from "../../store/useAuthStore";
import { colors } from "../../theme/tokens";
import { useThemeColors } from "../../theme/useThemeColors";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { Icon } from "./Icon";
import { Logo } from "./Logo";
import { PressableScale } from "./PressableScale";
import { showLoginRequired } from "../../utils/loginRequired";

// 벨 아이콘 + 안읽음 빨간 점. 메인 헤더와 마이페이지 액션 바가 같이 쓴다.
// 게스트는 알림이 없으므로(401) 로그인일 때만 개수를 묻는다.
export function NotificationBell({ size = 28 }: { size?: number }) {
  const signedIn = useAuthStore((state) => state.session.status === "authenticated");
  const { data } = useUnreadNotificationCount(signedIn);
  return (
    <View>
      <Icon name="bell" size={size} color={colors.icon.strong} />
      {(data?.count ?? 0) > 0 && (
        <View
          className="absolute rounded-full border border-background-normal bg-semantic-danger"
          style={{ top: 1, right: 1, width: 9, height: 9 }}
        />
      )}
    </View>
  );
}

// 채팅 아이콘 + 안 읽은 메시지 빨간 점 (SCRUM-329). 내가 들어가 있는 단톡방 중 하나라도 안 읽은
// 메시지가 있으면 점을 찍는다 — 벨의 점과 같은 모양이다. 게스트는 방이 없어 점이 안 찍힌다.
function ChatIconWithDot({ size = 28 }: { size?: number }) {
  const hasUnread = useHasUnreadChats();
  return (
    <View>
      <Icon name="chat" size={size} color={colors.icon.strong} />
      {hasUnread && (
        <View
          className="absolute rounded-full border border-background-normal bg-semantic-danger"
          style={{ top: 1, right: 1, width: 9, height: 9 }}
        />
      )}
    </View>
  );
}

// 헤더 콘텐츠 행 높이 (안전영역 제외). 상단 바를 직접 그리는 화면(마이페이지·내 셀·단톡방 정보)도
// 아래 값들을 가져다 써서 아이콘·제목 위치를 이 헤더와 맞춘다 (SCRUM-348).
export const HEADER_ROW_HEIGHT = 61;
// sub 헤더가 행 안에서 위로 띄우는 값 (아래 pt-4와 같다) — 뒤로가기·제목 중심이 main보다 8 낮아진다.
export const HEADER_SUB_TOP_PADDING = 16;
// 헤더 좌우 여백 (아래 px-4와 같다).
export const HEADER_SIDE_PADDING = 16;
// ⋮ 메뉴는 버튼을 실측해서 그 바로 아래에 붙인다. 여기 상수는 버튼과의 간격뿐이다.
const MENU_GAP_BELOW_BUTTON = 4;

interface MainHeaderProps {
  variant: "main";
  onPressQr?: () => void;
  onPressNotification?: () => void;
  onPressChat?: () => void;
}

interface SubHeaderProps {
  variant: "sub";
  title: string;
  /**
   * 우측 버튼. "home"이면 메인 탭으로 돌아간다. "export"면 공유 버튼(주보 상세 등),
   * "bookmark"면 저장 버튼(기도제목 상세), "text"면 아이콘 대신 문구 버튼(팀원 추가의 "완료" 등).
   * "none"이면 버튼 없이 자리만 비운다 (타이틀이 가운데 유지되도록 아이콘과 같은 폭).
   * 기본값은 더보기(⋮) — 단, 누를 수 없는 아이콘은 그리지 않는다: ⋮는 menuItems가,
   * 공유는 onPressShare가 있을 때만 나온다 (안 넘기고 등록한 화면에 죽은 버튼이 떠 있었다).
   */
  rightAction?: "more" | "home" | "export" | "bookmark" | "bookmark-more" | "text" | "chat" | "none";
  /** 단톡방 돋보기 (rightAction이 "chat"일 때) — 없으면 돋보기를 그리지 않는다 */
  onPressSearch?: () => void;
  /** 단톡방 서랍 ☰ (rightAction이 "chat"일 때) */
  onPressMenu?: () => void;
  /** rightAction이 "text"일 때 그릴 문구 (예: "완료", "편집"). */
  rightLabel?: string;
  /** 우측 문구 버튼 동작 (rightAction이 "text"일 때). */
  onPressRightLabel?: () => void;
  /**
   * ⋮ 드롭다운 항목. ⋮를 누르면 헤더가 내장 ContextMenu를 연다.
   * 항목이 고정이면 RootNavigator 등록부에서 넘기고, 화면 데이터에 의존하면
   * 화면이 setOptions로 헤더를 단독 등록하며 넘긴다 — 그 화면은 등록부에 header를 두지 않는다
   * (헤더 정의는 화면당 정확히 한 곳).
   */
  menuItems?: ContextMenuItem[];
  /** 공유 버튼 동작 (rightAction이 "export"일 때). */
  onPressShare?: () => void;
  /** 북마크 버튼 동작 (rightAction이 "bookmark"일 때). */
  onPressBookmark?: () => void;
  /** 북마크가 켜져 있는지 (rightAction이 "bookmark"일 때 채워진 아이콘으로 그린다). */
  bookmarked?: boolean;
  /**
   * rightAction이 "home"일 때 홈 아이콘 왼쪽에 붙는 보조 아이콘 버튼 (셀 페이지의 단톡방 등).
   * 타이틀이 가운데 유지되도록 왼쪽(뒤로가기)에 같은 폭의 자리를 둔다.
   */
  extraRightAction?: {
    icon: React.ComponentProps<typeof Icon>["name"];
    onPress: () => void;
    /** 아이콘 오른쪽 위에 빨간 점을 붙인다 (안 읽은 단톡 메시지 등) */
    badge?: boolean;
  };
  /**
   * 홈 버튼 동작. 안 주면 메인 탭으로 돌아간다.
   * 탭 안에서 쓰는 화면(팀스토리)은 이미 Main에 있어서 기본 동작이 아무 일도 하지 않으므로,
   * 갈 탭을 아는 쪽에서 직접 넘긴다.
   */
  onPressHome?: () => void;
  /**
   * 뒤로가기 버튼 동작. 안 주면 navigation.goBack(). 스택에 이전 화면이 없어서
   * 뒤로가기의 의미를 직접 정해야 하는 화면(온보딩의 프로필 설정 등)에서 넘긴다.
   */
  onPressBack?: () => void;
  /**
   * 뒤로가기 버튼을 그리지 않는다. 하단 탭의 첫 화면(팀스토리)처럼 돌아갈 곳이 없는 화면에서 쓴다.
   * 타이틀이 가운데 유지되도록 같은 폭의 빈 자리는 남긴다.
   */
  hideBack?: boolean;
}

interface OverlayHeaderProps {
  variant: "overlay";
  onPressShare?: () => void;
}

type HeaderProps = MainHeaderProps | SubHeaderProps | OverlayHeaderProps;

export function Header(props: HeaderProps) {
  const themeColors = useThemeColors();
  const { t } = useTranslation();
  const signedIn = useAuthStore((state) => state.session.status === "authenticated");
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { width: windowWidth } = useWindowDimensions();
  const moreButtonRef = useRef<View>(null);
  // ⋮ 메뉴를 붙일 화면 좌표. null이면 닫힘 — 버튼을 실측한 뒤에 열리므로 위치와 열림 상태가 같이 간다.
  const [menuAnchor, setMenuAnchor] = useState<{ top: number; right: number } | null>(null);

  // 헤더 높이를 상수로 가정하지 않고 ⋮ 버튼의 실제 위치를 재서 그 아래에 붙인다.
  const openMenu = () => {
    moreButtonRef.current?.measureInWindow((x, y, width, height) => {
      setMenuAnchor({
        top: y + height + MENU_GAP_BELOW_BUTTON,
        right: windowWidth - (x + width),
      });
    });
  };

  // 상세 페이지용. 타이틀·배경·구분선이 없고 히어로 이미지 위에 겹쳐 놓는다.
  if (props.variant === "overlay") {
    return (
      <View
        className="absolute left-0 right-0 top-0 z-10 flex-row items-center justify-between px-4"
        style={{ paddingTop: insets.top, height: insets.top + 56 }}
      >
        <PressableScale scaleTo={0.85} onPress={() => navigation.goBack()} hitSlop={8}>
          <Icon name="back" size={28} color={colors.icon.strong} />
        </PressableScale>
        {props.onPressShare && (
          <PressableScale scaleTo={0.85} onPress={props.onPressShare} hitSlop={8}>
            <Icon name="export" size={28} color={colors.icon.strong} />
          </PressableScale>
        )}
      </View>
    );
  }

  return (
    <View className="px-4 bg-background-normal" style={{ paddingTop: insets.top }}>
      {/* 안전영역은 바깥 View가 처리한다 — 여기에 insets를 또 더하면 헤더가 상태바만큼 밀린다. */}
      <View className={`${props.variant === "main" ? 'border-b border-background-alternative' : 'pt-4'} flex-row items-center justify-between bg-background-normal`}
            style={{ height: HEADER_ROW_HEIGHT }}
      >
        {props.variant === "main" ? (
            <>
              <Logo variant="horizontal-green" />
              <View className="flex-row items-center gap-4">
                {/* QR은 하단 탭이 아니라 여기서 연다. 갈 곳이 정해져 있어 기본 동작을 준다. */}
                <PressableScale
                  scaleTo={0.85}
                  onPress={props.onPressQr ?? (() => navigation.navigate("Qr" as never))}
                  hitSlop={8}
                >
                  <Icon name="qr" size={23} color={colors.icon.strong} />
                </PressableScale>
                {/* 알림센터도 QR처럼 갈 곳이 정해져 있어 기본 동작을 준다. */}
                <PressableScale
                  scaleTo={0.85}
                  onPress={
                    props.onPressNotification ??
                    (() => navigation.navigate("Notifications" as never))
                  }
                  hitSlop={8}
                >
                  <NotificationBell />
                </PressableScale>
                {/* 내 단톡방 모아보기 (SCRUM-311) — 설정은 마이페이지에 있어서 이 자리를 채팅에 준다.
                    게스트는 들어갈 방이 없으니 로그인 안내를 띄운다. */}
                <PressableScale
                  scaleTo={0.85}
                  onPress={
                    props.onPressChat ??
                    (() => {
                      if (!signedIn) {
                        showLoginRequired(t("채팅은 로그인 후 이용할 수 있어요."));
                        return;
                      }
                      navigation.navigate("MyChats" as never);
                    })
                  }
                  hitSlop={8}
                >
                  <ChatIconWithDot />
                </PressableScale>
              </View>
            </>
        ) : (
            <>
              {/* 오른쪽에 아이콘이 둘이면 왼쪽도 같은 폭(28+12+28)으로 잡아 타이틀을 가운데에 둔다. */}
              <View
                style={{
                  width:
                    (props.rightAction === "home" && props.extraRightAction) ||
                    props.rightAction === "bookmark-more" ||
                    (props.rightAction === "chat" && props.onPressSearch)
                      ? 68
                      : undefined,
                }}
              >
                {props.hideBack ? (
                  <View style={{ width: 28, height: 28 }} />
                ) : (
                  <PressableScale
                      scaleTo={0.85}
                      onPress={props.onPressBack ?? (() => navigation.goBack())}
                      hitSlop={8}
                      style={{ alignSelf: "flex-start" }}
                  >
                    <Icon name="back" size={28} color={colors.icon.strong} />
                  </PressableScale>
                )}
              </View>
              <Text className="font-pretendard-semibold text-heading-small text-text-normal">{props.title}</Text>
              {props.rightAction === "home" ? (
                  <View className="flex-row items-center gap-3">
                    {props.extraRightAction && (
                        <PressableScale scaleTo={0.85} onPress={props.extraRightAction.onPress} hitSlop={8}>
                          <Icon name={props.extraRightAction.icon} size={28} color={colors.icon.strong} />
                          {props.extraRightAction.badge && (
                            <View
                              className="absolute h-2.5 w-2.5 rounded-full bg-semantic-danger"
                              style={{ top: -1, right: -1 }}
                            />
                          )}
                        </PressableScale>
                    )}
                    <PressableScale
                        scaleTo={0.85}
                        onPress={props.onPressHome ?? (() => navigation.navigate("Main" as never))}
                        hitSlop={8}
                    >
                      <Icon name="home" size={28} color={colors.icon.strong} />
                    </PressableScale>
                  </View>
              ) : props.rightAction === "export" ? (
                  props.onPressShare ? (
                      <PressableScale scaleTo={0.85} onPress={props.onPressShare} hitSlop={8}>
                        <Icon name="export" size={28} color={colors.icon.strong} />
                      </PressableScale>
                  ) : (
                      <View className="w-7" />
                  )
              ) : props.rightAction === "chat" ? (
                  // 단톡방 (SCRUM-230) — 카카오톡처럼 돋보기(대화 검색)와 ☰(서랍)
                  <View className="flex-row items-center gap-3">
                    {props.onPressSearch && (
                      <PressableScale scaleTo={0.85} onPress={props.onPressSearch} hitSlop={8}>
                        <Icon name="search" size={28} color={colors.icon.strong} />
                      </PressableScale>
                    )}
                    {props.menuItems?.length ? (
                      // 단톡방 목록 (SCRUM-257) — ☰를 누르면 만들기·삭제 메뉴가 열린다
                      <Pressable ref={moreButtonRef} onPress={openMenu} hitSlop={8}>
                        <Icon name="menu" size={28} color={colors.icon.strong} />
                      </Pressable>
                    ) : (
                      <PressableScale scaleTo={0.85} onPress={props.onPressMenu} hitSlop={8}>
                        <Icon name="menu" size={28} color={colors.icon.strong} />
                      </PressableScale>
                    )}
                  </View>
              ) : props.rightAction === "bookmark-more" ? (
                  // 기도제목 남의 글 (SCRUM-201) — 자주 쓰는 저장은 밖에, 가끔 쓰는 신고·차단은 ⋮ 안에.
                  <View className="flex-row items-center gap-3">
                    <PressableScale scaleTo={0.85} onPress={props.onPressBookmark} hitSlop={8}>
                      <Icon
                          name={props.bookmarked ? "bookmark-active" : "bookmark"}
                          size={28}
                          color={props.bookmarked ? themeColors.primary.normal : themeColors.icon.strong}
                      />
                    </PressableScale>
                    {props.menuItems?.length ? (
                      <Pressable ref={moreButtonRef} onPress={openMenu} hitSlop={8}>
                        <Icon name="more" size={28} color={colors.icon.strong} />
                      </Pressable>
                    ) : (
                      <View className="w-7" />
                    )}
                  </View>
              ) : props.rightAction === "bookmark" ? (
                  <PressableScale scaleTo={0.85} onPress={props.onPressBookmark} hitSlop={8}>
                    <Icon
                        name={props.bookmarked ? "bookmark-active" : "bookmark"}
                        size={28}
                        color={props.bookmarked ? themeColors.primary.normal : themeColors.icon.strong}
                    />
                  </PressableScale>
              ) : props.rightAction === "text" ? (
                  <PressableScale scaleTo={0.85} onPress={props.onPressRightLabel} hitSlop={8}>
                    <Text className="text-body-main text-primary-normal">{props.rightLabel}</Text>
                  </PressableScale>
              ) : props.rightAction === "none" ? (
                  <View className="w-7" />
              ) : props.menuItems?.length ? (
                  <Pressable ref={moreButtonRef} onPress={openMenu} hitSlop={8}>
                    <Icon name="more" size={28} color={colors.icon.strong} />
                  </Pressable>
              ) : (
                  <View className="w-7" />
              )}
              {props.menuItems && (
                  <ContextMenu
                      visible={menuAnchor !== null}
                      onClose={() => setMenuAnchor(null)}
                      items={props.menuItems}
                      style={menuAnchor ?? undefined}
                  />
              )}
            </>
        )}
      </View>
    </View>
  );
}
