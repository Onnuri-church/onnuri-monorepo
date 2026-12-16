import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Image, View } from "react-native";
import * as ImagePicker from "expo-image-picker";

import { ImageCropEditor } from "./ImageCropEditor";
import { ImageSlot } from "./ImageSlot";
import { useImagePicker } from "../../hooks/useImagePicker";
import { ImagePickerSheet } from "./ImagePickerSheet";

interface ImageUploadBoxSingleProps {
  imageUri: string | null;
  onChange?: (uri: string | null) => void;
}

// "기존 이미지 불러오기"로 고를 수 있는 앱 내장 이미지.
const presetContext = require.context("../../assets/preset-images", false, /\.(png|jpe?g|webp)$/);
const PRESET_IMAGES = presetContext.keys().sort().map((key) => presetContext(key) as number);

// 자르기·돌리기를 할 수 있는 주소 — 기기 안 파일과 이미 올라간 사진.
const EDITABLE_URI = /^(file|content|ph|https?):/;

export function ImageUploadBoxSingle({ imageUri, onChange }: ImageUploadBoxSingleProps) {

  const { t } = useTranslation();
  // 자르기·돌리기 화면 (SCRUM-344) — 지금 사진을 편집 화면에 올렸는지.
  const [editing, setEditing] = useState(false);
  const handleDeletePress = () => {
    onChange?.(null);
  };

  const applyPickerResult = (result: ImagePicker.ImagePickerResult) => {
    if (!result.canceled) {
      onChange?.(result.assets[0].uri);
    }
  };

  const { sheetRef, handleUploadPress, handleTakePhoto } = useImagePicker(applyPickerResult);

  const handlePickFromAlbum = async () => {
    sheetRef.current?.close();
    applyPickerResult(
      await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 }),
    );
  };

  const handleUseRandomPreset = () => {
    sheetRef.current?.close();
    const preset = PRESET_IMAGES[Math.floor(Math.random() * PRESET_IMAGES.length)];
    onChange?.(Image.resolveAssetSource(preset).uri);
  };

  return (
    <View className="h-43">
      <ImageSlot
        imageUri={imageUri}
        outline
        onUploadPress={handleUploadPress}
        onDeletePress={handleDeletePress}
        // 앱 내장 이미지(기존 이미지 불러오기)는 기기 파일이 아니라 편집할 수 없어 버튼을 숨긴다.
        onEditPress={imageUri && EDITABLE_URI.test(imageUri) ? () => setEditing(true) : undefined}
      />

      <ImagePickerSheet
        sheetRef={sheetRef}
        pickerItems={
          [
            [t("카메라로 촬영"), handleTakePhoto],
            [t("앨범에서 선택"), handlePickFromAlbum],
            [t("기존 이미지 불러오기"), handleUseRandomPreset],
          ] as const
        }
      />

      <ImageCropEditor
        uri={editing ? imageUri : null}
        onCancel={() => setEditing(false)}
        onDone={(editedUri) => {
          onChange?.(editedUri);
          setEditing(false);
        }}
      />
    </View>
  );
}
