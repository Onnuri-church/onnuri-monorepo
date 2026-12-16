import { useTranslation } from "react-i18next";
import { Image, Pressable, Text } from "react-native";

import { Icon } from "./Icon";
import { colors } from "../../theme/tokens";

interface ImageSlotProps {
  imageUri: string | null;
  outline?: boolean;
  onUploadPress?: () => void;
  onDeletePress?: () => void;
  /** 채워진 사진을 자르기·돌리기 화면으로 보낸다 (SCRUM-344). 넘기면 왼쪽 아래에 "편집" 버튼이 생긴다. */
  onEditPress?: () => void;
}

export function ImageSlot({
  imageUri,
  outline = false,
  onUploadPress,
  onDeletePress,
  onEditPress,
}: ImageSlotProps) {
  const { t } = useTranslation();
  return (
    <Pressable
      className={`relative flex-1 items-center justify-center rounded-2xl bg-background-muted ${outline && "border border-dashed border-icon-normal"}`}
      // 사진을 누르면: 바꿔 올리기가 있는 칸(한 장 업로드)은 그대로 업로드 시트, 없는 칸(여러 장)은 편집.
      onPress={imageUri ? (onUploadPress ?? onEditPress) : onUploadPress}
    >
      {imageUri ? (
        <Image source={{ uri: imageUri }} className="absolute inset-0 rounded-2xl" resizeMode="cover" />
      ) : (
        <Icon name="add-round-light" size={36} color={colors.icon.normal} />
      )}

      {imageUri && (
        <Pressable
          className="absolute top-4 right-4 flex justify-center items-center w-5 h-5 rounded-full bg-semantic-danger"
          onPress={onDeletePress}
        >
          <Icon name="close-square" size={28} color={colors.icon.disable} />
        </Pressable>
      )}

      {imageUri && onEditPress && (
        <Pressable
          className="absolute bottom-3 left-3 h-7 items-center justify-center rounded-full bg-background-dark/70 px-3"
          onPress={onEditPress}
          hitSlop={8}
        >
          <Text className="text-caption-main text-text-onImage">{t("편집")}</Text>
        </Pressable>
      )}
    </Pressable>
  );
}
