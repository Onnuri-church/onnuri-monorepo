import { Alert } from "react-native";

import { i18n } from "../i18n";
import { useAuthStore } from "../store/useAuthStore";

// 비로그인 방문자가 로그인이 필요한 것을 눌렀을 때의 안내 — 앱 어디서나 같은 모양으로 묻는다.
// "예"는 게스트 세션을 끝내 로그인 화면으로 보내고(RootNavigator가 전환, 뒤로가기로 게스트 복귀),
// "아니요"는 창만 닫아 보던 화면에 그대로 둔다.
export function showLoginRequired(message: string) {
  Alert.alert(i18n.t("로그인이 필요해요"), `${message}\n${i18n.t("로그인할까요?")}`, [
    { text: i18n.t("아니요"), style: "cancel" },
    { text: i18n.t("예"), onPress: () => useAuthStore.getState().startLoginFromGuest() },
  ]);
}
