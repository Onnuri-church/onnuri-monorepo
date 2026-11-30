import { useState } from "react";
import { Image, Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ChatImageViewer } from "../../../features/chat/components/ChatImageViewer";
import { PageIndicator } from "./PageIndicator";

interface ImagePagerProps {
  /** 넘겨 볼 이미지들. 순서대로 한 장씩 보여준다. */
  images: { id: string; url: string }[];
  className?: string;
}

// 이미지를 한 장씩 가로로 넘겨 보는 뷰어. 아래에 현재 위치를 점으로 찍는다.
// 도메인을 모르고 이미지 목록만 받는다 — 주보와 나눔지가 같은 걸 쓴다.
// 한 장이 화면에 통째로 들어오게 맞춘다 (SCRUM-326) — 예전에는 가로 폭에 맞추고 세로로 스크롤해서,
// 세로로 긴 주보는 위아래가 헤더에 잘린 것처럼 보였다. 글씨가 작으면 눌러서 크게 본다.
// 이미지를 누르면 검정 배경 전체화면 뷰어가 열려 확대·축소하고 좌우로 넘겨 볼 수 있다.
export function ImagePager({ images, className }: ImagePagerProps) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [pageIndex, setPageIndex] = useState(0);
  // 이미지가 쓸 수 있는 높이 — 헤더와 아래 점 사이에 남는 만큼. 재기 전에는 0이라 아무것도 안 그린다.
  const [areaHeight, setAreaHeight] = useState(0);
  // 비율은 박지 않고 불러온 뒤 실제 크기에서 받아온다 — 이미지마다 비율이 달라도 찌그러지지 않는다.
  const [ratios, setRatios] = useState<Record<string, number>>({});
  // 확대 뷰어 — null이면 닫힘, 숫자면 그 장부터 연다.
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  return (
    <View className={["flex-1", className].filter(Boolean).join(" ")}>
      <ScrollView
        className="flex-1"
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onLayout={(event) => setAreaHeight(event.nativeEvent.layout.height)}
        // onMomentumScrollEnd는 천천히 끌어서 놓으면(관성이 안 붙으면) 오지 않아서 점이 안 따라온다.
        // 스크롤 중 계속 오는 onScroll로 현재 장을 계산한다.
        scrollEventThrottle={16}
        onScroll={(event) => setPageIndex(Math.round(event.nativeEvent.contentOffset.x / width))}
      >
        {images.map((image, index) => {
          const ratio = ratios[image.id];
          // 가로를 꽉 채웠을 때 높이가 남는 공간보다 크면 높이에 맞추고 좌우를 비운다.
          // 비율을 받기 전에는 남는 공간 전체 크기로 (안 보이게) 그려 둔다 — 1x1처럼 작게 그렸다가
          // 키우면 iOS가 작은 크기로 풀어 둔 그림을 늘려서 뿌옇게 보인다.
          const height = ratio ? Math.min(areaHeight, width / ratio) : areaHeight;
          const imageWidth = ratio ? height * ratio : width;
          return (
            <View key={image.id} style={{ width, height: areaHeight }} className="items-center">
              <Pressable onPress={() => setViewerIndex(index)}>
                <Image
                  source={{ uri: image.url }}
                  style={{ width: imageWidth, height, opacity: ratio ? 1 : 0 }}
                  resizeMode="contain"
                  onLoad={(event) => {
                    const { width: sourceWidth, height: sourceHeight } = event.nativeEvent.source;
                    setRatios((prev) => ({ ...prev, [image.id]: sourceWidth / sourceHeight }));
                  }}
                />
              </Pressable>
            </View>
          );
        })}
      </ScrollView>
      {/* 점은 사진 아래에 둔다 — 위에 두면 헤더와 사진 사이를 차지해 사진이 쓸 높이가 줄어든다.
          한 장뿐이면 넘길 게 없으니 그리지 않는다. 바닥은 홈 인디케이터만큼 띄운다. */}
      <View style={{ paddingBottom: 12 + insets.bottom }} className="pt-3">
        {images.length > 1 && <PageIndicator count={images.length} current={pageIndex} />}
      </View>
      <ChatImageViewer
        urls={images.map((image) => image.url)}
        startIndex={viewerIndex}
        onClose={() => setViewerIndex(null)}
      />
    </View>
  );
}
