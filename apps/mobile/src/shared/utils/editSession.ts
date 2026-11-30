import { useFocusEffect } from "@react-navigation/native";
import { useCallback } from "react";

// 목록의 편집 모드(헤더 ⋮ > 편집하기)에서 한 건을 수정해 저장하면, 목록으로 돌아왔을 때 편집 모드를
// 자동으로 끝낸다 (SCRUM-323). 수정은 보통 하나만 고치고 끝나는데 "완료"를 한 번 더 눌러야 했다.
// 수정 화면과 목록은 서로 다른 화면이라, 수정 화면이 저장에 성공하면 표시만 남기고(markEditSaved)
// 목록이 다시 보일 때 그 표시를 가져가며 편집 모드를 끈다(useExitEditingAfterSave).
// - 저장에 실패하거나 그냥 뒤로 나오면 표시가 없으니 편집 모드가 그대로 남는다.
// - 삭제는 여러 개를 이어서 지우는 일이 많아 표시를 남기지 않는다 (편집 모드 유지).
export type EditScope = "team" | "cell" | "banner" | "bulletin";

const saved = new Set<EditScope>();

/** 수정 화면이 "기존 항목 수정"을 저장하는 데 성공했을 때 부른다 (새로 만들기에는 부르지 않는다). */
export function markEditSaved(scope: EditScope): void {
  saved.add(scope);
}

/** 목록 화면에서 쓴다 — 수정 저장 뒤 이 화면으로 돌아오면 편집 모드를 끈다. */
export function useExitEditingAfterSave(
  scope: EditScope,
  setEditing: (editing: boolean) => void,
): void {
  useFocusEffect(
    useCallback(() => {
      if (saved.delete(scope)) setEditing(false);
    }, [scope, setEditing]),
  );
}
