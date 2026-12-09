import { Linking, Text } from "react-native";

// 본문 속 http(s) 주소를 눌러서 열 수 있게 파랗게 그린다 (밴드 글처럼).
// 주소 끝에 붙은 문장부호(마침표, 쉼표, 닫는 괄호 등)는 주소에 넣지 않는다 — "…/abc)." 처럼 적어도 링크가 깨지지 않게.
const URL_PATTERN = /(https?:\/\/[^\s<>"']*[^\s<>"'.,!?)\]}])/g;

interface LinkifiedTextProps {
  text: string;
  className?: string;
}

/** 본문에서 http(s) 주소만 뽑아낸다 (중복 제거, 순서 유지). */
export function extractUrls(text: string): string[] {
  return Array.from(new Set(text.match(URL_PATTERN) ?? []));
}

export function LinkifiedText({ text, className }: LinkifiedTextProps) {
  const parts = text.split(URL_PATTERN);
  return (
    <Text className={className}>
      {parts.map((part, index) =>
        /^https?:\/\//.test(part) ? (
          <Text
            key={index}
            className="text-primary-normal underline"
            onPress={() => void Linking.openURL(part)}
          >
            {part}
          </Text>
        ) : (
          part
        ),
      )}
    </Text>
  );
}
