import { useRoute, type RouteProp } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { ImagePager } from "../../shared/components/base/ImagePager";
import type { RootStackParamList } from "../../shared/types/navigation";
import { fetchBulletin } from "./api";

// 주보 상세. 이미지만 넘겨서 보므로 화면은 데이터만 고르고 나머지는 ImagePager가 한다
// (나눔지 화면 SharingSheetScreen과 같은 구조다 — 같은 응답의 다른 이미지 묶음을 쓴다).
// 수정·삭제는 주보 목록의 편집 모드(헤더 ⋮ > 편집하기)에서 한다 (SCRUM-326) — 예전에는 여기
// 헤더 ⋮ 메뉴에도 있었는데, 같은 기능이 두 군데에 있어 목록 쪽으로 모았다.
export function BulletinDetailScreen() {
  const { t } = useTranslation();
  const { params } = useRoute<RouteProp<RootStackParamList, "BulletinDetail">>();
  const { data, isPending, isError } = useQuery({
    queryKey: ["bulletin", params.id],
    queryFn: () => fetchBulletin(params.id),
  });

  if (isPending) return <View className="flex-1 bg-background-normal" />;

  if (isError) {
    return (
      <View className="flex-1 items-center justify-center bg-background-normal">
        <Text className="text-body-medium text-text-alternative">{t("주보를 불러오지 못했어요")}</Text>
      </View>
    );
  }

  return (
    // 위쪽 선은 헤더와 사진의 경계다 — 흰 헤더 바로 아래에 흰 주보가 붙으면 어디까지가 헤더인지 안 보인다.
    <View className="flex-1 border-t border-background-assistive bg-background-normal">
      <ImagePager className="pt-3" images={data.bulletinImages} />
    </View>
  );
}
