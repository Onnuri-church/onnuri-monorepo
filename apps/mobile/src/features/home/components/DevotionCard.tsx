import { Pressable, Text, View } from "react-native";
import { useTranslation } from "react-i18next";

import { Icon } from "../../../shared/components/base/Icon";

interface DevotionCardProps {
  /** 묵상 날짜 — "12월 10일" */
  dateLabel: string;
  author: string;
  /** 본문 범위 (예: "고린도후서 10:1-11"). 구절 내용이 아니라 범위만 보여준다 */
  passage: string | null;
  title: string;
  /** 본문 앞부분 — 3줄까지만 보여준다 */
  excerpt: string;
  onPress?: () => void;
}

// 홈 "오늘의 묵상" 카드 (SCRUM-336) — 가장 최근 공식 묵상 1건. 카드 전체가 눌려 상세로 간다.
// 기도제목 카드와 같은 테두리·모서리를 쓴다 (홈 안에서 카드 모양을 하나로 맞춘다).
export function DevotionCard({ dateLabel, author, passage, title, excerpt, onPress }: DevotionCardProps) {
  const { t } = useTranslation();
  return (
    <Pressable
      className="rounded-5 border border-background-assistive px-5 py-5 active:opacity-70"
      onPress={onPress}
    >
      <Text className="text-body-small text-text-alternative">
        {dateLabel ? `${dateLabel} · ${author}` : author}
      </Text>
      <Text className="mt-2 text-heading-small text-text-normal" numberOfLines={2}>
        {title}
      </Text>
      {passage !== null && (
        <View className="mt-1 flex-row items-center gap-1">
          <Icon name="book-open-alt-light" size={16} />
          <Text className="flex-1 text-body-regular text-text-alternative" numberOfLines={1}>
            {passage}
          </Text>
        </View>
      )}
      <Text className="mt-3 text-body-regular text-text-neutral" numberOfLines={3}>
        {excerpt}
      </Text>
      <Text className="mt-3 text-body-small text-primary-normal">{t("전체보기")}</Text>
    </Pressable>
  );
}
