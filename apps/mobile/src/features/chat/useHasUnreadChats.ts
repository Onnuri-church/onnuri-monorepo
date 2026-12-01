import type { ChatRoomSummary } from "@onnuri/shared";
import { useQueries, useQuery } from "@tanstack/react-query";

import { apiClient } from "../../shared/api/client";
import { fetchMyGroupMeetings } from "../group-meeting/api";
import { useLeaderRooms } from "../leader-room/api";
import { useMe } from "../profile/useMe";

// 홈에서는 채팅 목록 화면(15초)보다 느리게 확인한다 — 홈은 오래 켜 두는 화면이라 요청을 아낀다.
const HOME_UNREAD_INTERVAL = 30000;

const fetchUnread = (path: string) =>
  apiClient.get<{ count: number }>(path).then((res) => res.data.count);

// 내가 들어가 있는 단톡방(팀·셀·취향 소그룹·리더) 중 안 읽은 메시지가 있는 방이 하나라도 있는지.
// 홈 헤더의 채팅 아이콘에 빨간 점을 찍는 데 쓴다 (SCRUM-329).
// 쿼리 키가 채팅 목록 화면(MyChatsScreen)과 같아서 캐시를 같이 쓴다 — 여기서 받아 둔 값으로
// 목록이 바로 그려지고, 목록에서 새로 받은 값이 이 점에도 반영된다.
// 게스트는 들어간 방이 없으므로 아무것도 묻지 않고 false다.
export function useHasUnreadChats(): boolean {
  const me = useMe();
  const signedIn = me !== undefined && me !== null;
  const teams = me?.teams ?? [];
  const cellId = me?.cell?.id ?? "";

  const teamRoomQueries = useQueries({
    queries: teams.map((team) => ({
      queryKey: ["chat-rooms", team.id],
      queryFn: () =>
        apiClient.get<ChatRoomSummary[]>(`/teams/${team.id}/chat-rooms`).then((res) => res.data),
      refetchInterval: HOME_UNREAD_INTERVAL,
    })),
  });

  const cellUnread = useQuery({
    queryKey: ["chat-unread", "cell", cellId],
    queryFn: () => fetchUnread(`/cells/${cellId}/unread`),
    enabled: cellId !== "",
    refetchInterval: HOME_UNREAD_INTERVAL,
  });

  const myGroups = useQuery({
    queryKey: ["group-meetings", "mine"],
    queryFn: fetchMyGroupMeetings,
    enabled: signedIn,
  });
  // 승인된 소그룹만 채팅에 들어갈 수 있다 (신청 대기 중인 모임은 뺀다).
  const groups = (myGroups.data ?? []).filter((meeting) => meeting.myStatus === "APPROVED");
  const groupUnreadQueries = useQueries({
    queries: groups.map((meeting) => ({
      queryKey: ["chat-unread", "group", meeting.id],
      queryFn: () => fetchUnread(`/group-meetings/${meeting.id}/unread`),
      refetchInterval: HOME_UNREAD_INTERVAL,
    })),
  });

  const leaderRooms = useLeaderRooms(me?.canUseLeaderRooms === true);

  return (
    teamRoomQueries.some((query) => (query.data ?? []).some((room) => room.unreadCount > 0)) ||
    (cellUnread.data ?? 0) > 0 ||
    groupUnreadQueries.some((query) => (query.data ?? 0) > 0) ||
    (leaderRooms.data ?? []).some((room) => room.unreadCount > 0)
  );
}
