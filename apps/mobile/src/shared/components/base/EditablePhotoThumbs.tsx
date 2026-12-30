import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Image, Pressable, Text, View } from "react-native";

import { Icon } from "./Icon";
import { ImageCropEditor } from "./ImageCropEditor";

interface EditablePhotoThumbsProps {
  uris: string[];
  onChange: (uris: string[]) => void;
}

const THUMB_SIZE = 88;

// 글쓰기 화면의 첨부 사진 미리보기 — 작은 사진을 줄지어 보여 주고, 사진을 누르면 자르기·돌리기
// 화면이 열린다 (SCRUM-344). 오른쪽 위 X는 그 사진만 뺀다. 팀 게시판과 부서활동 글쓰기가 같이 쓴다.
// 사진이 없으면 아무것도 그리지 않는다.
export function EditablePhotoThumbs({ uris, onChange }: EditablePhotoThumbsProps) {
  const { t } = useTranslation();
  // 편집 화면에 올려 둔 사진의 순번. null이면 닫힘.
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  if (uris.length === 0) return null;

  return (
    <View className="flex-row flex-wrap gap-2">
      {/* 같은 사진을 두 번 고를 수도 있어 주소가 아니라 순번으로 구분한다 */}
      {uris.map((uri, index) => (
        <View key={index}>
          <Pressable onPress={() => setEditingIndex(index)} className="active:opacity-80">
            <Image source={{ uri }} style={{ width: THUMB_SIZE, height: THUMB_SIZE, borderRadius: 12 }} />
            <View className="absolute bottom-1 left-1 h-5 items-center justify-center rounded-full bg-background-dark/70 px-2">
              <Text className="text-caption-main text-text-onImage">{t("편집")}</Text>
            </View>
          </Pressable>
          <Pressable
            className="absolute right-1 top-1"
            onPress={() => onChange(uris.filter((_, i) => i !== index))}
            hitSlop={8}
          >
            <Icon name="close-square" size={20} />
          </Pressable>
        </View>
      ))}

      <ImageCropEditor
        uri={editingIndex !== null ? (uris[editingIndex] ?? null) : null}
        onCancel={() => setEditingIndex(null)}
        onDone={(editedUri) => {
          onChange(uris.map((uri, index) => (index === editingIndex ? editedUri : uri)));
          setEditingIndex(null);
        }}
      />
    </View>
  );
}
