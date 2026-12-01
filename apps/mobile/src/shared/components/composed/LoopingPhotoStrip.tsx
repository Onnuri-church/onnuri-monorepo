import { useEffect, useRef } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";

interface LoopingPhotoStripProps {
  urls: string[];
  /** 사진 한 장의 폭 — 스크롤뷰의 폭과 같아야 한 장씩 딱 떨어져 멈춘다. */
  width: number;
  /** 가로 ÷ 세로. 모든 장을 이 비율의 칸에 자르지 않고 넣는다(contain). */
  ratio: number;
  /** 사진을 눌렀을 때 — 몇 번째 사진인지(0부터) 넘긴다. */
  onPressPhoto?: (index: number) => void;
  /** 지금 보이는 사진이 바뀔 때마다 — 아래 점(PageIndicator)에 쓴다. */
  onIndexChange?: (index: number) => void;
  className?: string;
  style?: StyleProp<ViewStyle>;
  /** 사진이 뜨기 전·남는 자리의 배경색 클래스. */
  imageClassName?: string;
}

// 글 상세의 사진 묶음 — 한 장씩 옆으로 넘겨 본다. 마지막 장에서 한 번 더 넘기면 첫 장으로,
// 첫 장에서 거꾸로 넘기면 마지막 장으로 이어진다 (SCRUM-327).
// 방법: [마지막, 1, 2, …, 마지막, 1]처럼 양 끝에 반대쪽 사진을 한 장씩 더 붙여 두고, 덧붙인 장에서
// 멈추면 같은 사진이 있는 진짜 자리로 움직임 없이 옮긴다. 같은 사진이라 옮긴 티가 나지 않는다.
// 사진이 한 장이면 넘길 게 없으니 그대로 한 장만 그린다.
export function LoopingPhotoStrip({
  urls,
  width,
  ratio,
  onPressPhoto,
  onIndexChange,
  className,
  style,
  imageClassName,
}: LoopingPhotoStripProps) {
  const scrollRef = useRef<ScrollView>(null);
  const count = urls.length;
  const loop = count > 1;
  const pages = loop ? [urls[count - 1], ...urls, urls[0]] : urls;
  const height = width / ratio;

  // 화면 위치(덧붙인 장 포함)를 실제 사진 번호로 바꾼다.
  const toIndex = (page: number) => (loop ? (page - 1 + count) % count : page);

  // 처음에는 덧붙인 "마지막" 장이 아니라 진짜 첫 장을 보여준다. 폭은 사진 비율을 받은 뒤 바뀔 수
  // 있어 그때도 다시 맞춘다 (contentOffset만으로는 폭이 바뀐 뒤를 못 따라간다).
  useEffect(() => {
    if (loop && width > 0) scrollRef.current?.scrollTo({ x: width, animated: false });
  }, [loop, width, count]);

  // 덧붙인 장에서 멈췄으면 같은 사진의 진짜 자리로 옮긴다.
  const settle = (offsetX: number) => {
    if (!loop || width <= 0) return;
    const page = Math.round(offsetX / width);
    if (page === 0) scrollRef.current?.scrollTo({ x: count * width, animated: false });
    else if (page === count + 1) scrollRef.current?.scrollTo({ x: width, animated: false });
  };

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width <= 0) return;
    onIndexChange?.(toIndex(Math.round(event.nativeEvent.contentOffset.x / width)));
  };

  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      pagingEnabled
      showsHorizontalScrollIndicator={false}
      className={className}
      style={style}
      contentOffset={loop ? { x: width, y: 0 } : undefined}
      // 관성이 안 붙는 느린 스와이프에도 점이 따라오도록 onScroll로 현재 장을 계산한다.
      scrollEventThrottle={16}
      onScroll={handleScroll}
      onMomentumScrollEnd={(event) => settle(event.nativeEvent.contentOffset.x)}
      // 손을 뗀 자리가 이미 장의 경계면 관성 이벤트가 오지 않는다 — 그때도 자리를 옮긴다.
      onScrollEndDrag={(event) => {
        const offsetX = event.nativeEvent.contentOffset.x;
        if (width > 0 && Math.abs(offsetX - Math.round(offsetX / width) * width) < 1) settle(offsetX);
      }}
    >
      {pages.map((url, page) => (
        <Pressable key={`${page}-${url}`} onPress={() => onPressPhoto?.(toIndex(page))}>
          <Image
            source={{ uri: url }}
            className={imageClassName}
            style={{ width, height }}
            resizeMode="contain"
          />
        </Pressable>
      ))}
    </ScrollView>
  );
}
