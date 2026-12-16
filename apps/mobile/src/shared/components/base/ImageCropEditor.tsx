import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { File, Paths } from "expo-file-system";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

interface ImageCropEditorProps {
  /** 편집할 사진 주소. null이면 닫힘. 기기 안의 파일(file://)과 이미 올라간 사진(http) 둘 다 받는다. */
  uri: string | null;
  onCancel: () => void;
  /** 자르거나 돌린 결과 파일 주소를 돌려준다. 바꾼 게 없으면 부르지 않고 onCancel을 부른다. */
  onDone: (uri: string) => void;
}

interface WorkImage {
  uri: string;
  width: number;
  height: number;
}

const TOP_BAR = 56;
const BOTTOM_BAR = 88;
// 사진 둘레 여백. 모서리 손잡이(HANDLE)가 사진 밖으로 반쯤 나가는데, Android는 부모 영역 밖의
// 터치를 자식에게 안 넘겨서 손잡이가 들어갈 만큼 영역을 넓혀 둔다.
const PAD = 24;
const HANDLE = 44;
const MIN_CROP = 48;
const DIM = "rgba(0,0,0,0.6)";

type Manipulator = typeof import("expo-image-manipulator");

// 편집 모듈은 화면을 열 때 불러온다 (compressImage와 같은 방식). 맨 위에서 import하면 이 모듈이
// 빠진 예전 빌드에서 앱이 시작하자마자 죽는다 — 없으면 편집만 막고 나머지는 그대로 쓰게 한다.
function loadManipulator(): Manipulator | null {
  try {
    return require("expo-image-manipulator") as Manipulator;
  } catch {
    return null;
  }
}

// 편집 중간 결과는 화질을 깎지 않는다 — 올릴 때 compressImage가 한 번만 줄인다.
function saveOptions(manipulator: Manipulator) {
  return { compress: 1, format: manipulator.SaveFormat.JPEG };
}

// 사진 올리기 전 자르기·돌리기 (SCRUM-344). OS 기본 자르기(allowsEditing)는 한 장만 고를 때만 되고
// 돌리기가 없어서, 여러 장 업로드 칸에서도 사진별로 고칠 수 있게 직접 만든 화면이다.
// 새 네이티브 모듈 없이 이미 들어 있는 expo-image-manipulator로 처리한다 (OTA로 나간다).
export function ImageCropEditor({ uri, onCancel, onDone }: ImageCropEditorProps) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  // base: 처음 불러온 상태(원래대로 버튼용), work: 돌리기를 반영한 지금 상태.
  const [base, setBase] = useState<WorkImage | null>(null);
  const [work, setWork] = useState<WorkImage | null>(null);
  const [quarterTurns, setQuarterTurns] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (uri === null) {
      setBase(null);
      setWork(null);
      setQuarterTurns(0);
      return;
    }
    const manipulator = loadManipulator();
    if (!manipulator) {
      Alert.alert(t("사진을 편집할 수 없어요"), t("앱을 최신 버전으로 업데이트한 뒤 다시 시도해주세요."));
      onCancel();
      return;
    }
    let cancelled = false;
    (async () => {
      setBusy(true);
      try {
        // 이미 올라간 사진은 기기로 내려받은 뒤 편집한다 (manipulateAsync는 기기 안 파일만 받는다).
        let localUri = uri;
        if (uri.startsWith("http")) {
          const target = new File(Paths.cache, `crop-source-${Date.now()}.jpg`);
          localUri = (await File.downloadFileAsync(uri, target)).uri;
        }
        // 아무 변형 없이 한 번 저장해 촬영 방향(EXIF)을 픽셀에 반영하고 실제 가로·세로를 얻는다.
        const normalized = await manipulator.manipulateAsync(localUri, [], saveOptions(manipulator));
        if (cancelled) return;
        const image = { uri: normalized.uri, width: normalized.width, height: normalized.height };
        setBase(image);
        setWork(image);
        setQuarterTurns(0);
      } catch {
        if (cancelled) return;
        Alert.alert(t("사진을 편집할 수 없어요"), t("다른 사진으로 다시 시도해주세요."));
        onCancel();
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // uri가 바뀔 때만 다시 불러온다 — onCancel·t는 렌더마다 새로 만들어질 수 있다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri]);

  // 사진을 화면 안에 비율을 지켜 맞춘 크기.
  const areaWidth = screenWidth - PAD * 2;
  const areaHeight = screenHeight - insets.top - insets.bottom - TOP_BAR - BOTTOM_BAR - PAD * 2;
  const fit = work ? Math.min(areaWidth / work.width, areaHeight / work.height) : 1;
  const displayWidth = work ? Math.max(1, work.width * fit) : 0;
  const displayHeight = work ? Math.max(1, work.height * fit) : 0;
  const minWidth = Math.min(MIN_CROP, displayWidth);
  const minHeight = Math.min(MIN_CROP, displayHeight);

  // 자르는 영역 (화면에 보이는 사진 기준 좌표).
  const cropX = useSharedValue(0);
  const cropY = useSharedValue(0);
  const cropWidth = useSharedValue(0);
  const cropHeight = useSharedValue(0);
  // 손가락을 댄 순간의 값 — 움직인 거리(translation)를 여기에 더한다.
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const startWidth = useSharedValue(0);
  const startHeight = useSharedValue(0);

  // 사진이 바뀌면(처음 열림·돌리기·원래대로) 영역을 사진 전체로 되돌린다.
  useEffect(() => {
    cropX.value = 0;
    cropY.value = 0;
    cropWidth.value = displayWidth;
    cropHeight.value = displayHeight;
  }, [work?.uri, displayWidth, displayHeight, cropX, cropY, cropWidth, cropHeight]);

  const rememberStart = () => {
    "worklet";
    startX.value = cropX.value;
    startY.value = cropY.value;
    startWidth.value = cropWidth.value;
    startHeight.value = cropHeight.value;
  };

  // 영역 안쪽을 끌면 크기는 그대로 두고 위치만 옮긴다.
  const moveGesture = Gesture.Pan()
    .onBegin(() => {
      "worklet";
      rememberStart();
    })
    .onUpdate((event) => {
      "worklet";
      cropX.value = Math.min(
        Math.max(startX.value + event.translationX, 0),
        displayWidth - cropWidth.value,
      );
      cropY.value = Math.min(
        Math.max(startY.value + event.translationY, 0),
        displayHeight - cropHeight.value,
      );
    });

  // 모서리를 끌면 맞은편 모서리는 고정한 채 크기를 바꾼다 (비율 자유).
  const makeCornerGesture = (isLeft: boolean, isTop: boolean) =>
    Gesture.Pan()
      .onBegin(() => {
        "worklet";
        rememberStart();
      })
      .onUpdate((event) => {
        "worklet";
        if (isLeft) {
          const right = startX.value + startWidth.value;
          const nextX = Math.min(Math.max(startX.value + event.translationX, 0), right - minWidth);
          cropX.value = nextX;
          cropWidth.value = right - nextX;
        } else {
          cropWidth.value = Math.min(
            Math.max(startWidth.value + event.translationX, minWidth),
            displayWidth - startX.value,
          );
        }
        if (isTop) {
          const bottom = startY.value + startHeight.value;
          const nextY = Math.min(Math.max(startY.value + event.translationY, 0), bottom - minHeight);
          cropY.value = nextY;
          cropHeight.value = bottom - nextY;
        } else {
          cropHeight.value = Math.min(
            Math.max(startHeight.value + event.translationY, minHeight),
            displayHeight - startY.value,
          );
        }
      });

  const topLeftGesture = makeCornerGesture(true, true);
  const topRightGesture = makeCornerGesture(false, true);
  const bottomLeftGesture = makeCornerGesture(true, false);
  const bottomRightGesture = makeCornerGesture(false, false);

  const cropStyle = useAnimatedStyle(() => ({
    left: PAD + cropX.value,
    top: PAD + cropY.value,
    width: cropWidth.value,
    height: cropHeight.value,
  }));
  // 영역 밖은 어둡게 — 위·아래·왼쪽·오른쪽 네 조각으로 덮는다. 경계를 같은 값으로 반올림해
  // 맞추지 않으면 조각 사이에 1픽셀 틈(밝은 실선)이 보인다.
  const dimTopStyle = useAnimatedStyle(() => ({ height: Math.round(cropY.value) }));
  const dimBottomStyle = useAnimatedStyle(() => {
    const bottom = Math.round(cropY.value + cropHeight.value);
    return { top: PAD + bottom, height: Math.max(0, displayHeight - bottom) };
  });
  const dimLeftStyle = useAnimatedStyle(() => {
    const top = Math.round(cropY.value);
    const bottom = Math.round(cropY.value + cropHeight.value);
    return { top: PAD + top, width: Math.round(cropX.value), height: bottom - top };
  });
  const dimRightStyle = useAnimatedStyle(() => {
    const top = Math.round(cropY.value);
    const bottom = Math.round(cropY.value + cropHeight.value);
    const right = Math.round(cropX.value + cropWidth.value);
    return {
      top: PAD + top,
      left: PAD + right,
      width: Math.max(0, displayWidth - right),
      height: bottom - top,
    };
  });
  const topLeftStyle = useAnimatedStyle(() => ({
    left: PAD + cropX.value - HANDLE / 2,
    top: PAD + cropY.value - HANDLE / 2,
  }));
  const topRightStyle = useAnimatedStyle(() => ({
    left: PAD + cropX.value + cropWidth.value - HANDLE / 2,
    top: PAD + cropY.value - HANDLE / 2,
  }));
  const bottomLeftStyle = useAnimatedStyle(() => ({
    left: PAD + cropX.value - HANDLE / 2,
    top: PAD + cropY.value + cropHeight.value - HANDLE / 2,
  }));
  const bottomRightStyle = useAnimatedStyle(() => ({
    left: PAD + cropX.value + cropWidth.value - HANDLE / 2,
    top: PAD + cropY.value + cropHeight.value - HANDLE / 2,
  }));

  const handleRotate = async () => {
    const manipulator = loadManipulator();
    if (!work || busy || !manipulator) return;
    setBusy(true);
    try {
      const rotated = await manipulator.manipulateAsync(
        work.uri,
        [{ rotate: 90 }],
        saveOptions(manipulator),
      );
      setWork({ uri: rotated.uri, width: rotated.width, height: rotated.height });
      setQuarterTurns((turns) => (turns + 1) % 4);
    } catch {
      Alert.alert(t("사진을 편집할 수 없어요"), t("다른 사진으로 다시 시도해주세요."));
    } finally {
      setBusy(false);
    }
  };

  const handleReset = () => {
    if (!base || busy) return;
    setWork(base);
    setQuarterTurns(0);
    // 같은 사진이면 위 effect가 안 돌 수 있어 영역도 직접 되돌린다.
    cropX.value = 0;
    cropY.value = 0;
    cropWidth.value = displayWidth;
    cropHeight.value = displayHeight;
  };

  const handleDone = async () => {
    const manipulator = loadManipulator();
    if (!work || busy || !manipulator) return;
    // 화면 좌표를 실제 사진 픽셀로 바꾼다.
    const toPixel = work.width / displayWidth;
    const originX = Math.min(Math.max(Math.round(cropX.value * toPixel), 0), work.width - 1);
    const originY = Math.min(Math.max(Math.round(cropY.value * toPixel), 0), work.height - 1);
    const width = Math.min(Math.max(Math.round(cropWidth.value * toPixel), 1), work.width - originX);
    const height = Math.min(Math.max(Math.round(cropHeight.value * toPixel), 1), work.height - originY);
    // 1~2픽셀 차이는 반올림 오차라 전체 선택으로 본다.
    const isFull =
      originX <= 2 && originY <= 2 && width >= work.width - 4 && height >= work.height - 4;

    if (isFull && quarterTurns === 0) {
      // 바꾼 게 없으면 원본을 그대로 둔다 — 다시 저장하면 화질만 떨어진다.
      onCancel();
      return;
    }
    if (isFull) {
      onDone(work.uri);
      return;
    }
    setBusy(true);
    try {
      const cropped = await manipulator.manipulateAsync(
        work.uri,
        [{ crop: { originX, originY, width, height } }],
        saveOptions(manipulator),
      );
      onDone(cropped.uri);
    } catch {
      Alert.alert(t("사진을 편집할 수 없어요"), t("다른 사진으로 다시 시도해주세요."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      visible={uri !== null}
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      {/* Android의 Modal은 별도 창이라 제스처를 쓰려면 이 안에 루트 뷰가 따로 필요하다. */}
      {/* GestureHandlerRootView는 NativeWind 클래스를 못 받아서 화면 전체를 style로 그린다. */}
      <GestureHandlerRootView
        style={{
          flex: 1,
          backgroundColor: "#000000",
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
        }}
      >
        <View
          style={{
            height: TOP_BAR,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingHorizontal: 8,
          }}
        >
          <Pressable onPress={onCancel} hitSlop={8} style={{ padding: 12 }}>
            <Text style={{ color: "#FFFFFF", fontSize: 16 }}>{t("취소")}</Text>
          </Pressable>
          <Text style={{ color: "#FFFFFF", fontSize: 17, fontWeight: "600" }}>{t("사진 편집")}</Text>
          <Pressable onPress={handleDone} disabled={busy || !work} hitSlop={8} style={{ padding: 12 }}>
            <Text
              style={{ color: "#FFFFFF", fontSize: 16, fontWeight: "700", opacity: busy || !work ? 0.4 : 1 }}
            >
              {t("완료")}
            </Text>
          </Pressable>
        </View>

        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          {work && (
            <View style={{ width: displayWidth + PAD * 2, height: displayHeight + PAD * 2 }}>
              <Image
                source={{ uri: work.uri }}
                style={{
                  position: "absolute",
                  left: PAD,
                  top: PAD,
                  width: displayWidth,
                  height: displayHeight,
                }}
                resizeMode="stretch"
              />

              <Animated.View
                pointerEvents="none"
                style={[
                  { position: "absolute", left: PAD, top: PAD, width: displayWidth, backgroundColor: DIM },
                  dimTopStyle,
                ]}
              />
              <Animated.View
                pointerEvents="none"
                style={[
                  { position: "absolute", left: PAD, width: displayWidth, backgroundColor: DIM },
                  dimBottomStyle,
                ]}
              />
              <Animated.View
                pointerEvents="none"
                style={[{ position: "absolute", left: PAD, backgroundColor: DIM }, dimLeftStyle]}
              />
              <Animated.View
                pointerEvents="none"
                style={[{ position: "absolute", backgroundColor: DIM }, dimRightStyle]}
              />

              <GestureDetector gesture={moveGesture}>
                <Animated.View
                  style={[
                    { position: "absolute", borderWidth: 2, borderColor: "#FFFFFF" },
                    cropStyle,
                  ]}
                >
                  {/* 3등분 안내선 */}
                  <View pointerEvents="none" style={{ flex: 1, flexDirection: "row" }}>
                    <View style={{ flex: 1, borderRightWidth: 1, borderColor: "rgba(255,255,255,0.4)" }} />
                    <View style={{ flex: 1, borderRightWidth: 1, borderColor: "rgba(255,255,255,0.4)" }} />
                    <View style={{ flex: 1 }} />
                  </View>
                  <View
                    pointerEvents="none"
                    style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }}
                  >
                    <View style={{ flex: 1, borderBottomWidth: 1, borderColor: "rgba(255,255,255,0.4)" }} />
                    <View style={{ flex: 1, borderBottomWidth: 1, borderColor: "rgba(255,255,255,0.4)" }} />
                    <View style={{ flex: 1 }} />
                  </View>
                </Animated.View>
              </GestureDetector>

              {(
                [
                  [topLeftGesture, topLeftStyle],
                  [topRightGesture, topRightStyle],
                  [bottomLeftGesture, bottomLeftStyle],
                  [bottomRightGesture, bottomRightStyle],
                ] as const
              ).map(([gesture, style], index) => (
                <GestureDetector key={index} gesture={gesture}>
                  <Animated.View
                    style={[
                      {
                        position: "absolute",
                        width: HANDLE,
                        height: HANDLE,
                        alignItems: "center",
                        justifyContent: "center",
                      },
                      style,
                    ]}
                  >
                    <View
                      style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: "#FFFFFF" }}
                    />
                  </Animated.View>
                </GestureDetector>
              ))}
            </View>
          )}

          {busy && (
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: 0,
                bottom: 0,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <ActivityIndicator color="#FFFFFF" size="large" />
            </View>
          )}
        </View>

        <View style={{ height: BOTTOM_BAR, justifyContent: "center" }}>
          {uri?.startsWith("http") && (
            <Text
              style={{ color: "rgba(255,255,255,0.7)", fontSize: 12, textAlign: "center", marginBottom: 8 }}
            >
              {t("글자가 흐리게 보이면 원본 사진으로 다시 올려주세요.")}
            </Text>
          )}
          <View style={{ flexDirection: "row", justifyContent: "center", gap: 12 }}>
            <Pressable
              onPress={handleRotate}
              disabled={busy || !work}
              style={{
                paddingHorizontal: 20,
                paddingVertical: 10,
                borderRadius: 20,
                backgroundColor: "rgba(255,255,255,0.16)",
              }}
            >
              <Text style={{ color: "#FFFFFF", fontSize: 15 }}>{t("90° 돌리기")}</Text>
            </Pressable>
            <Pressable
              onPress={handleReset}
              disabled={busy || !work}
              style={{
                paddingHorizontal: 20,
                paddingVertical: 10,
                borderRadius: 20,
                backgroundColor: "rgba(255,255,255,0.16)",
              }}
            >
              <Text style={{ color: "#FFFFFF", fontSize: 15 }}>{t("원래대로")}</Text>
            </Pressable>
          </View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}
