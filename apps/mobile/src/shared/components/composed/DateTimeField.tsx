import DateTimePicker, {
  DateTimePickerAndroid,
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Keyboard, Platform, Pressable, Text, View } from "react-native";

import { AppSheet, type AppSheetRef } from "../base/AppSheet";
import { Button } from "../base/Button";
import { Field } from "../base/Field";
import { Icon } from "../base/Icon";
import { colors } from "../../theme/tokens";

// 분은 5분 간격으로 고른다 (카카오톡 메시지 예약과 같게).
const MINUTE_STEP = 5;

interface DateTimeFieldProps {
  label: string;
  value: Date;
  onChange: (value: Date) => void;
  /** 이 시각 이전은 고를 수 없다. */
  minimumDate?: Date;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** "12월 11일 (금) 오전 6:00" — 입력 칸과 등록 버튼이 같은 문구를 쓴다. */
export function formatDateTime(date: Date): string {
  const hour = date.getHours();
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `${date.getMonth() + 1}월 ${date.getDate()}일 (${WEEKDAYS[date.getDay()]}) ${
    hour < 12 ? "오전" : "오후"
  } ${hour12}:${minute}`;
}

// 날짜 + 시간 한 줄 (SCRUM-341, 업로드 예약). DateField와 같은 모양의 트리거 줄을 쓴다.
// iOS는 날짜·시간을 한 번에 돌려서 고르는 휠을 시트에 담고, "확인"을 눌러야 값이 바뀐다 —
// 휠은 돌리는 동안 계속 값이 바뀌어서 바로 반영하면 화면이 따라 흔들린다.
// 안드로이드는 한 번에 고르는 방식이 OS에 없어서 날짜 창 다음에 시간 창을 이어서 띄운다.
export function DateTimeField({ label, value, onChange, minimumDate }: DateTimeFieldProps) {
  const { t } = useTranslation();
  const sheetRef = useRef<AppSheetRef>(null);
  const [draft, setDraft] = useState(value);

  const handleFieldPress = () => {
    Keyboard.dismiss();
    if (Platform.OS !== "android") {
      setDraft(value);
      sheetRef.current?.open();
      return;
    }
    DateTimePickerAndroid.open({
      value,
      mode: "date",
      minimumDate,
      onChange: (event: DateTimePickerEvent, date?: Date) => {
        if (event.type !== "set" || !date) return;
        DateTimePickerAndroid.open({
          value,
          mode: "time",
          display: "spinner",
          minuteInterval: MINUTE_STEP,
          is24Hour: false,
          onChange: (timeEvent: DateTimePickerEvent, time?: Date) => {
            if (timeEvent.type !== "set" || !time) return;
            const next = new Date(date);
            next.setHours(time.getHours(), time.getMinutes(), 0, 0);
            onChange(next);
          },
        });
      },
    });
  };

  return (
    <View>
      <Field label={label}>
        <Pressable
          onPress={handleFieldPress}
          className="h-12 flex-row items-center justify-between border-b border-background-assistive px-2"
          style={({ pressed }) => (pressed ? { opacity: 0.6 } : null)}
        >
          <Text className="text-heading-small text-text-normal">{formatDateTime(value)}</Text>
          <Icon name="arrow-drop-down" color={colors.icon.accent} />
        </Pressable>
      </Field>

      {Platform.OS !== "android" && (
        <AppSheet ref={sheetRef}>
          <View className="items-center px-4 py-2">
            <DateTimePicker
              value={draft}
              mode="datetime"
              display="spinner"
              minuteInterval={MINUTE_STEP}
              minimumDate={minimumDate}
              locale="ko-KR"
              onChange={(_event: DateTimePickerEvent, date?: Date) => {
                if (date) setDraft(date);
              }}
              style={{ alignSelf: "stretch" }}
            />
          </View>
          <View className="px-5 pb-4">
            <Button
              label={t("확인")}
              onPress={() => {
                onChange(draft);
                sheetRef.current?.close();
              }}
            />
          </View>
        </AppSheet>
      )}
    </View>
  );
}
