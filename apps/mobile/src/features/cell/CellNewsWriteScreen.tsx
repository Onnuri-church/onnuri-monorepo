import { useNavigation, useRoute } from "@react-navigation/native";
import type { RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, ScrollView, View } from "react-native";

import { Button } from "../../shared/components/base/Button";
import { Field } from "../../shared/components/base/Field";
import { ImageUploadBoxMultiple } from "../../shared/components/base/ImageUploadBoxMultiple";
import { TextAreaField } from "../../shared/components/base/TextAreaField";
import { TextField } from "../../shared/components/base/TextField";
import { DateField, toDateString } from "../../shared/components/composed/DateField";
import { uploadImage } from "../../shared/api/upload";
import { useDiscardGuard, useFormDirty } from "../../shared/hooks/useDiscardGuard";
import { useSubmitLock } from "../../shared/hooks/useSubmitLock";
import type { RootStackParamList } from "../../shared/types/navigation";
import { useCellNewsDetail, useCreateCellNews, useUpdateCellNews } from "./api";
import { KeyboardAvoidingContainer } from "../../shared/components/base/KeyboardAvoidingContainer";

const MAX_PHOTOS = 10;

// 셀 소식 글쓰기·수정 겸용 (시안 게시판 글쓰기: 날짜 → 사진(최대 10장) → 제목 → 내용 → 등록).
// newsId가 있으면 수정 모드 — 상세를 거쳐 들어오므로 캐시가 있어 첫 렌더에 프리필된다.
export function CellNewsWriteScreen() {
  const { t } = useTranslation();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, "CellNewsWrite">>();
  const { cellId, newsId } = route.params;

  const { data: editing } = useCellNewsDetail(newsId ?? "");
  const isEditing = newsId !== undefined;

  const [selectDate, setSelectDate] = useState<string | null>(
    isEditing ? (editing?.eventDate ?? null) : toDateString(new Date()),
  );
  // 기존 사진(http)과 새로 고른 사진(file://)이 섞여 있어도 uploadImage가 http는 통과시킨다.
  const [photoUris, setPhotoUris] = useState<string[]>(editing?.imageUrls ?? []);
  const [title, setTitle] = useState(editing?.title ?? "");
  const [content, setContent] = useState(editing?.content ?? "");
  const [uploading, setUploading] = useState(false);

  const createNews = useCreateCellNews(cellId);
  const updateNews = useUpdateCellNews(cellId, newsId ?? "");
  const saving = createNews.isPending || updateNews.isPending;
  // saving·uploading은 다시 그려져야 바뀐다 — 그 전의 연타는 즉시 잠기는 이 잠금으로 막는다.
  const { locked, acquire, release } = useSubmitLock();

  // 쓰던 내용이 있는 채로 뒤로가기를 누르면 확인을 받는다. 등록에 성공해 화면이 닫힐 때는 막지 않는다(locked).
  // 수정 모드의 기존 글은 위 useState 초기값으로 이미 채워져 있어 첫 렌더 값이 처음 상태다.
  const dirty = useFormDirty({ selectDate, photoUris, title, content });
  const discardDialog = useDiscardGuard({
    dirty,
    submitting: locked,
    mode: isEditing ? "edit" : "write",
  });

  const handleSubmitPress = async () => {
    if (!selectDate || saving || uploading || !acquire()) return;

    // 사진 먼저 전부 업로드해 주소로 바꾼 뒤 글을 만든다 — 하나라도 실패하면 등록하지 않는다.
    let imageUrls: string[];
    setUploading(true);
    try {
      imageUrls = await Promise.all(photoUris.map((uri) => uploadImage(uri)));
    } catch {
      release();
      Alert.alert(t("사진 업로드 실패"), t("잠시 후 다시 시도해주세요."));
      return;
    } finally {
      setUploading(false);
    }

    const payload = { title: title.trim(), content: content.trim(), eventDate: selectDate, imageUrls };
    const mutation = isEditing ? updateNews : createNews;
    mutation.mutate(payload, {
      onSuccess: () => navigation.goBack(),
      onError: () => {
        release();
        Alert.alert(isEditing ? t("저장 실패") : t("등록 실패"), t("잠시 후 다시 시도해주세요."));
      },
    });
  };

  return (
    <View className="flex-1 bg-background-normal">
      <KeyboardAvoidingContainer>
        <ScrollView
          className="h-full flex-1"
          contentContainerClassName="justify-start gap-8 px-5 pb-20 pt-8"
          keyboardShouldPersistTaps="handled"
        >
          <DateField
            label={t("날짜")}
            placeholder={t("날짜를 선택하세요.")}
            value={selectDate}
            onChange={setSelectDate}
          />

          <View>
            <Field label={t("사진(최대 {{count}}장)", { count: MAX_PHOTOS })}>
              <ImageUploadBoxMultiple
                imageUris={photoUris}
                onChange={setPhotoUris}
                maxCount={MAX_PHOTOS}
              />
            </Field>
          </View>

          <View>
            <TextField
              label={t("제목")}
              placeholder={t("제목을 입력해주세요.")}
              value={title}
              onChangeText={setTitle}
            />
          </View>

          <View>
            <TextAreaField
              label={t("내용")}
              placeholder={t("셀원들에게 전할 소식을 적어보세요!")}
              value={content}
              onChangeText={setContent}
            />
          </View>

          <View className="mt-16">
            <Button
              label={isEditing ? t("저장하기") : t("등록하기")}
              onPress={handleSubmitPress}
              disabled={title.trim().length === 0 || content.trim().length === 0}
              loading={saving || uploading}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingContainer>
      {discardDialog}
    </View>
  );
}
