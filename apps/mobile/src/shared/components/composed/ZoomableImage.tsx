import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

const MIN_SCALE = 1;
const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.5;
// 확대·복귀는 손을 뗀 뒤 스프링으로 자리를 잡는다.
const ZOOM_SPRING = { damping: 20, stiffness: 220, mass: 0.8 };
// 사진은 화면 가장자리에 붙지 않게 영역의 이 비율만큼만 쓴다 (가로 92%, 세로 84%).
const FIT_WIDTH_RATIO = 0.92;
const FIT_HEIGHT_RATIO = 0.84;

interface ZoomableImageProps {
  uri: string;
  width: number;
  height: number;
  /** 지금 확대돼 있는지 — 확대 전에는 한 손가락 슬라이드를 바깥 목록(사진 넘기기)에 양보한다. */
  zoomed: boolean;
  /** 확대 상태가 바뀔 때 부른다 — 확대 중에는 바깥 가로 스크롤(사진 넘기기)을 멈추려고 쓴다. */
  onZoomChange?: (zoomed: boolean) => void;
}

// 두 손가락으로 확대·축소하고, 확대한 상태에서는 한 손가락으로 옮겨 보고, 두 번 탭하면 확대/원래대로.
// 확대는 손가락(또는 탭한 자리)을 기준으로 한다.
// 사진은 박스 안에 비율을 지켜 꽉 차게(contain) 가운데에 놓는다.
export function ZoomableImage({ uri, width, height, zoomed, onZoomChange }: ZoomableImageProps) {
  const imageWidth = width * FIT_WIDTH_RATIO;
  const imageHeight = height * FIT_HEIGHT_RATIO;
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);
  // 핀치를 시작할 때 두 손가락 사이 지점 (영역 가운데 기준) — 확대하는 동안 이 지점 아래의 사진이 따라온다.
  const pinchFocalX = useSharedValue(0);
  const pinchFocalY = useSharedValue(0);

  const notifyZoom = (zoomed: boolean) => onZoomChange?.(zoomed);

  // 확대한 만큼만 옮길 수 있게 가장자리를 제한한다 — 배율을 인자로 받아서, 아직 스프링으로 가는 중인
  // 목표 배율(두 번 탭)로도 계산할 수 있다.
  const clampX = (x: number, atScale: number) => {
    "worklet";
    const maxX = (imageWidth * (atScale - 1)) / 2;
    return Math.min(Math.max(x, -maxX), maxX);
  };
  const clampY = (y: number, atScale: number) => {
    "worklet";
    const maxY = (imageHeight * (atScale - 1)) / 2;
    return Math.min(Math.max(y, -maxY), maxY);
  };
  const clampOffsets = () => {
    "worklet";
    translateX.value = clampX(translateX.value, scale.value);
    translateY.value = clampY(translateY.value, scale.value);
  };

  const reset = () => {
    "worklet";
    scale.value = withSpring(1, ZOOM_SPRING);
    savedScale.value = 1;
    translateX.value = withSpring(0, ZOOM_SPRING);
    translateY.value = withSpring(0, ZOOM_SPRING);
    savedX.value = 0;
    savedY.value = 0;
    runOnJS(notifyZoom)(false);
  };

  // 두 손가락 사이 지점을 기준으로 확대한다. 사진 위의 점 p는 화면에서 (옮김 + 배율 × p)에 보이므로,
  // 시작할 때 손가락 아래에 있던 점이 계속 손가락 아래에 있으려면
  //   옮김 = 지금 손가락 위치 − (지금 배율 ÷ 시작 배율) × (시작 손가락 위치 − 시작 옮김)
  // 이어야 한다. 배율만 바꾸면 사진 가운데로만 커진다 (SCRUM-345).
  const pinch = Gesture.Pinch()
    .onStart((event) => {
      pinchFocalX.value = event.focalX - width / 2;
      pinchFocalY.value = event.focalY - height / 2;
      savedX.value = translateX.value;
      savedY.value = translateY.value;
    })
    .onUpdate((event) => {
      // 한 손가락을 먼저 떼면 기준점이 남은 손가락으로 튀어서 사진이 확 밀린다 — 두 손가락일 때만 따라간다.
      if (event.numberOfPointers !== 2) return;
      const nextScale = Math.min(Math.max(savedScale.value * event.scale, MIN_SCALE), MAX_SCALE);
      const ratio = nextScale / savedScale.value;
      const focalX = event.focalX - width / 2;
      const focalY = event.focalY - height / 2;
      scale.value = nextScale;
      translateX.value = clampX(focalX - ratio * (pinchFocalX.value - savedX.value), nextScale);
      translateY.value = clampY(focalY - ratio * (pinchFocalY.value - savedY.value), nextScale);
    })
    .onEnd(() => {
      if (scale.value <= 1.05) {
        reset();
        return;
      }
      savedScale.value = scale.value;
      clampOffsets();
      savedX.value = translateX.value;
      savedY.value = translateY.value;
      runOnJS(notifyZoom)(true);
    });

  // 확대하기 전의 한 손가락 슬라이드는 이 제스처가 가로채지 않는다 — 안 그러면 옆 사진으로 안 넘어간다.
  const pan = Gesture.Pan()
    .enabled(zoomed)
    .minPointers(1)
    .maxPointers(1)
    .onUpdate((event) => {
      if (scale.value <= 1) return;
      translateX.value = savedX.value + event.translationX;
      translateY.value = savedY.value + event.translationY;
      clampOffsets();
    })
    .onEnd(() => {
      savedX.value = translateX.value;
      savedY.value = translateY.value;
    });

  // 두 번 탭도 탭한 자리를 기준으로 확대한다 — 배율 1(옮김 0)에서 시작하므로 옮김 = 탭 위치 × (1 − 배율).
  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((event) => {
      if (scale.value > 1) {
        reset();
        return;
      }
      const targetX = clampX((event.x - width / 2) * (1 - DOUBLE_TAP_SCALE), DOUBLE_TAP_SCALE);
      const targetY = clampY((event.y - height / 2) * (1 - DOUBLE_TAP_SCALE), DOUBLE_TAP_SCALE);
      scale.value = withSpring(DOUBLE_TAP_SCALE, ZOOM_SPRING);
      translateX.value = withSpring(targetX, ZOOM_SPRING);
      translateY.value = withSpring(targetY, ZOOM_SPRING);
      savedScale.value = DOUBLE_TAP_SCALE;
      savedX.value = targetX;
      savedY.value = targetY;
      runOnJS(notifyZoom)(true);
    });

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ],
  }));

  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)}>
      <Animated.View
        style={{ width, height, alignItems: "center", justifyContent: "center", overflow: "hidden" }}
      >
        <Animated.Image
          source={{ uri }}
          style={[{ width: imageWidth, height: imageHeight }, animatedStyle]}
          resizeMode="contain"
        />
      </Animated.View>
    </GestureDetector>
  );
}
