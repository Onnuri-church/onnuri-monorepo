import type { PostComment, PostReactionSummary, TeamActivityDetail } from "@onnuri/shared";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  addComment,
  deleteComment,
  deleteTeamActivity,
  fetchTeamActivity,
  toggleReaction,
  updateComment,
} from "./api";
import { CommentThread } from "../../shared/components/composed/CommentThread";
import { useCommentScroll } from "../../shared/hooks/useCommentScroll";
import { useNewItems } from "../../shared/hooks/useNewItems";
import {
  flattenCommentIds,
  insertComment,
  usePendingComments,
} from "../../shared/hooks/usePendingComments";
import { PendingCommentItem } from "../../shared/components/composed/CommentThread";
import { ChatImageViewer } from "../chat/components/ChatImageViewer";
import { PostAuthor } from "./components/PostAuthor";
import { ReactionBar } from "./components/ReactionBar";
import { ReactorsSheet, type ReactorsSheetRef } from "./components/ReactorsSheet";
import { AppDialog, type AppDialogRef } from "../../shared/components/base/AppDialog";
import { PageIndicator } from "../../shared/components/base/PageIndicator";
import { Header } from "../../shared/components/base/Header";
import { Icon } from "../../shared/components/base/Icon";
import { Skeleton } from "../../shared/components/base/Skeleton";
import { CommentEmpty } from "../../shared/components/composed/CommentEmpty";
import { useKeyboardHeight } from "../../shared/hooks/useKeyboardHeight";
import { CommentInput } from "../../shared/components/composed/CommentInput";
import { useAuthStore } from "../../shared/store/useAuthStore";
import { useThemeColors } from "../../shared/theme/useThemeColors";
import type { RootStackParamList } from "../../shared/types/navigation";
import { toTimeAgo } from "../../shared/utils/date";
import { useBlockConfirm } from "../block/useBlockConfirm";
import { useReport } from "../report/useReport";
import { usePostViewerMenu } from "../report/usePostViewerMenu";
import { LinkifiedText } from "../team-space/components/LinkifiedText";
import { usePhotoRatio } from "../../shared/hooks/usePhotoRatio";
import { showLoginRequired } from "../../shared/utils/loginRequired";
import { LoopingPhotoStrip } from "../../shared/components/composed/LoopingPhotoStrip";

// 첨부 파일 크기 표기 — 팀 게시판 상세와 같은 규칙 (1MB 미만은 KB).
function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

// 이모지를 눌렀을 때의 결과를 서버 응답 전에 미리 계산한다 — 내가 이미 단 이모지면 하나 줄이고
// (0이 되면 칩을 없앤다), 아니면 하나 늘린다. 순서는 서버 응답이 오면 그쪽으로 맞춰진다.
function toggleReactionLocally(
  reactions: PostReactionSummary[],
  emoji: string,
): PostReactionSummary[] {
  const target = reactions.find((reaction) => reaction.emoji === emoji);
  if (!target) return [...reactions, { emoji, count: 1, reactedByMe: true }];
  if (!target.reactedByMe) {
    return reactions.map((reaction) =>
      reaction.emoji === emoji
        ? { ...reaction, count: reaction.count + 1, reactedByMe: true }
        : reaction,
    );
  }
  return reactions
    .map((reaction) =>
      reaction.emoji === emoji
        ? { ...reaction, count: reaction.count - 1, reactedByMe: false }
        : reaction,
    )
    .filter((reaction) => reaction.count > 0);
}

export function DepartmentActivityDetailScreen() {
  const { t } = useTranslation();
  // 남의 댓글 "차단" (SCRUM-198) — 차단하면 캐시를 다시 받아 그 사람 댓글이 빠진다.
  const { requestBlock, dialog: blockDialog, canBlock } = useBlockConfirm();
  // 남의 글·댓글 "신고" (SCRUM-199)
  const { openReport, sheet: reportSheet } = useReport();
  const themeColors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { id, commentId } =
    useRoute<RouteProp<RootStackParamList, "DepartmentActivityDetail">>().params;
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const queryClient = useQueryClient();
  const dialogRef = useRef<AppDialogRef>(null);
  const reactorsSheetRef = useRef<ReactorsSheetRef>(null);

  const [draft, setDraft] = useState("");
  const [photoIndex, setPhotoIndex] = useState(0);
  // 사진을 누르면 그 사진부터 전체 화면 뷰어(좌우 슬라이드)로 연다. null이면 닫힘.
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  // 사진 폭 = 화면 폭 - 좌우 여백(px-5 = 20씩)
  const { width } = useWindowDimensions();
  const photoWidth = width - 40;
  // 답글 대상. null이면 일반 댓글이고, 값이 있으면 그 댓글의 대댓글로 달린다.
  const [replyTo, setReplyTo] = useState<PostComment | null>(null);
  // 수정 중인 댓글 — 있으면 아래 입력줄이 수정 모드가 된다 (등록 대신 저장).
  const [editing, setEditing] = useState<PostComment | null>(null);

  // 입력줄 왼쪽에 내 프로필 사진이 붙는다. 게스트는 user 필드 자체가 없어서 회색 원으로 남는다.
  const myAvatarUrl = useAuthStore((state) =>
    state.session.status === "authenticated" ? state.session.user.avatarUrl : null,
  );

  // 키보드가 가린 높이를 직접 받아 입력줄 아래 패딩으로 넣는다.
  // KeyboardAvoidingView를 쓰지 않는 이유: SDK 57은 edge-to-edge가 항상 켜져 있어 창이
  // 키보드만큼 줄어들지 않는다(매니페스트의 adjustResize가 무력화된다). 창 크기로 키보드를
  // 역산하는 KeyboardAvoidingView는 이 상태에서 올려야 할 높이를 0으로 계산한다.
  const keyboardHeight = useKeyboardHeight();

  const { data, isPending, isError } = useQuery({
    queryKey: ["team-activity", id],
    queryFn: () => fetchTeamActivity(id),
  });
  // 사진 칸은 첫 사진의 실제 비율을 따르고 사진은 자르지 않는다 (SCRUM-312 — usePhotoRatio 주석 참고).
  const photoRatio = usePhotoRatio(data?.imageUrls[0] ?? data?.coverImageUrl);
  // 댓글 즉시 표시·등장 효과·알림 진입 강조 (SCRUM-215)
  const pendingComments = usePendingComments();
  const { isNew, markSeen } = useNewItems(data ? flattenCommentIds(data.comments) : undefined);
  const scrollRef = useRef<ScrollView>(null);
  const commentScroll = useCommentScroll(scrollRef, commentId, data?.comments);

  // 상세를 다시 받아 좋아요 수·댓글을 서버 값으로 맞춘다. 목록도 함께 새로고침한다 —
  // 조회수·댓글 수·좋아요가 카드에 그대로 보이기 때문이다.
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["team-activity", id] });
    void queryClient.invalidateQueries({ queryKey: ["team-activities"] });
  };

  // 이모지는 누르는 즉시 화면에 반영하고(SCRUM-282), 서버 응답이 오면 그 값으로 맞춘다 —
  // 응답을 기다렸다가 상세를 다시 받으면 누른 뒤 한참 있다가 바뀌어 안 눌린 것처럼 보인다.
  const { mutate: react } = useMutation({
    mutationFn: (emoji: string) => toggleReaction(id, emoji),
    onMutate: async (emoji: string) => {
      await queryClient.cancelQueries({ queryKey: ["team-activity", id] });
      const previous = queryClient.getQueryData<TeamActivityDetail>(["team-activity", id]);
      if (previous) {
        queryClient.setQueryData<TeamActivityDetail>(["team-activity", id], {
          ...previous,
          reactions: toggleReactionLocally(previous.reactions, emoji),
        });
      }
      return { previous };
    },
    onError: (_error, _emoji, context) => {
      if (context?.previous) {
        queryClient.setQueryData(["team-activity", id], context.previous);
      }
    },
    onSuccess: (reactions) => {
      queryClient.setQueryData<TeamActivityDetail>(["team-activity", id], (current) =>
        current ? { ...current, reactions } : current,
      );
      void queryClient.invalidateQueries({ queryKey: ["team-activities"] });
    },
  });

  // 게스트는 이모지를 달 수 없다 — 눌러도 아무 일이 없으면 고장처럼 보여서 로그인 안내를 띄운다 (SCRUM-295).
  const isGuest = useAuthStore((state) => state.session.status !== "authenticated");
  const handleReact = (emoji: string) => {
    if (isGuest) {
      showLoginRequired(t("이모지는 로그인 후 남길 수 있어요."));
      return;
    }
    react(emoji);
  };

  // 이모지 칩을 꾹 누르면 누가 눌렀는지 보여 준다 (SCRUM-319). 성도 이름이 나오는 목록이라 로그인한 사람만 본다.
  const handleShowReactors = (emoji: string) => {
    if (isGuest) {
      showLoginRequired(t("누가 눌렀는지는 로그인 후 볼 수 있어요."));
      return;
    }
    reactorsSheetRef.current?.open(emoji);
  };

  const { mutate: removePost } = useMutation({
    mutationFn: () => deleteTeamActivity(id),
    onSuccess: () => {
      // 지운 글의 상세 캐시는 버린다 — 남겨두면 뒤로 간 화면에서 잠깐 다시 보인다.
      void queryClient.invalidateQueries({ queryKey: ["team-activities"] });
      void queryClient.invalidateQueries({ queryKey: ["home-posts"] });
      queryClient.removeQueries({ queryKey: ["team-activity", id] });
      navigation.goBack();
    },
    onError: () => {
      Alert.alert(t("삭제하지 못했어요"), t("잠시 후 다시 시도해주세요."));
    },
  });

  // 누르는 즉시 흐린 댓글을 먼저 그리고 입력칸을 비운다 — 서버가 받으면 같은 자리에서 진짜 댓글로
  // 바뀌고, 실패하면 쓴 내용을 입력칸에 되돌린다 (SCRUM-215).
  const submitComment = async () => {
    const content = draft.trim();
    const parentId = replyTo?.id ?? null;
    const localId = pendingComments.add(content, parentId);
    setDraft("");
    setReplyTo(null);
    commentScroll.scrollToNew(parentId);
    try {
      const created = await addComment(id, content, parentId ?? undefined);
      markSeen(created.id);
      queryClient.setQueryData<typeof data>(["team-activity", id], (prev) =>
        prev ? { ...prev, comments: insertComment(prev.comments, created, parentId) } : prev,
      );
      pendingComments.remove(localId);
      // 목록 카드의 댓글 수를 맞춘다
      void queryClient.invalidateQueries({ queryKey: ["team-activities"] });
    } catch {
      pendingComments.remove(localId);
      setDraft((prev) => prev || content);
      Alert.alert(t("댓글을 남기지 못했어요"), t("잠시 후 다시 시도해주세요."));
    }
  };

  const { mutate: saveComment, isPending: isSavingComment } = useMutation({
    mutationFn: (input: { commentId: string; content: string }) =>
      updateComment(id, input.commentId, input.content),
    onSuccess: () => {
      setDraft("");
      setEditing(null);
      refresh();
    },
    onError: () => {
      Alert.alert(t("댓글을 수정하지 못했어요"), t("잠시 후 다시 시도해주세요."));
    },
  });

  const { mutate: removeComment } = useMutation({
    mutationFn: (commentId: string) => deleteComment(id, commentId),
    onSuccess: refresh,
    onError: () => {
      Alert.alert(t("댓글을 지우지 못했어요"), t("잠시 후 다시 시도해주세요."));
    },
  });

  // ⋮는 관리 권한(작성자·그 팀 팀장·관리자)일 때만 보이고 항목이 화면 데이터에 의존하므로,
  // 등록부(RootNavigator)가 아니라 화면이 헤더를 단독 등록한다 (큐티나눔 상세와 같은 방식).
  const canManage = data?.canManage ?? false;
  // 남의 글 ⋮ — 신고하기·작성자 차단하기 (SCRUM-201)
  const { items: viewerItems, sheets: viewerSheets } = usePostViewerMenu(data);
  useLayoutEffect(() => {
    navigation.setOptions({
      header: () => (
        <Header
          variant="sub"
          title={t("온누리 소식")}
          rightAction={canManage || viewerItems.length > 0 ? "more" : "none"}
          menuItems={
            !canManage
              ? viewerItems
              : [
                  {
                    icon: "edit",
                    label: t("수정하기"),
                    onPress: () => navigation.navigate("DepartmentActivityMeta", { postId: id }),
                  },
                  {
                    icon: "trash-can",
                    label: t("삭제하기"),
                    onPress: () => dialogRef.current?.open(),
                  },
                ]
          }
        />
      ),
    });
  }, [navigation, canManage, id, t, viewerItems]);

  const confirmDelete = () => {
    dialogRef.current?.close();
    removePost();
  };

  const handleDeletePress = (comment: PostComment) => {
    Alert.alert(t("댓글을 삭제할까요?"), t("삭제한 댓글은 되돌릴 수 없어요."), [
      { text: t("취소"), style: "cancel" },
      {
        text: t("삭제"),
        style: "destructive",
        onPress: () => removeComment(comment.id),
      },
    ]);
  };

  const handleSubmit = () => {
    if (draft.trim().length === 0 || isSavingComment) return;
    if (editing) {
      saveComment({ commentId: editing.id, content: draft.trim() });
      return;
    }
    void submitComment();
  };

  const handleEditPress = (comment: PostComment) => {
    setEditing(comment);
    setReplyTo(null);
    setDraft(comment.content);
  };

  if (isPending) {
    return (
      <View className="flex-1 bg-background-normal">
        <View className="gap-4 px-5 py-5">
          <Skeleton className="h-80 rounded-2xl" />
          <Skeleton className="h-6 w-40 rounded" />
          <Skeleton className="h-20 rounded" />
        </View>
      </View>
    );
  }

  if (isError) {
    return (
      <View className="flex-1 items-center justify-center bg-background-normal">
        <Text className="text-body-medium text-text-alternative">
          {t("글을 불러오지 못했어요")}
        </Text>
      </View>
    );
  }

  // 작성 화면에서 올린 사진이 우선이고, 없으면 시드로 넣은 대표 이미지를 한 장 쓴다.
  const photos =
    data.imageUrls.length > 0 ? data.imageUrls : data.coverImageUrl ? [data.coverImageUrl] : [];

  return (
    <View className="flex-1 bg-background-normal">
      {/* h-full(height:100%)을 주지 않는다 — 아래 입력줄과 형제라, 높이를 100%로 박으면
          ScrollView가 화면 전체를 차지해 입력줄이 화면 밖으로 밀린다. flex-1만 주면
          입력줄이 쓰고 남은 높이를 가져가서 키보드가 올라와도 같이 줄어든다. */}
      <ScrollView
        ref={scrollRef}
        onLayout={commentScroll.onScrollLayout}
        className="flex-1"
        contentContainerClassName="justify-start py-5 px-5"
        keyboardShouldPersistTaps="handled"
      >
        {photos.length > 0 ? (
          <View>
            {/* 마지막 장에서 더 넘기면 첫 장으로 이어진다 (SCRUM-327) */}
            <LoopingPhotoStrip
              urls={photos}
              width={photoWidth}
              ratio={photoRatio}
              imageClassName="bg-background-assistive"
              onIndexChange={setPhotoIndex}
              onPressPhoto={setViewerIndex}
            />
            {photos.length > 1 && (
              <PageIndicator className="mt-2.5" count={photos.length} current={photoIndex} />
            )}
          </View>
        ) : (
          <View className="w-full h-90 bg-background-assistive" />
        )}
        <PostAuthor
          authorName={data.authorName}
          department={data.department}
          categoryName={data.teamName}
          date={`${data.dateLabel} · ${toTimeAgo(data.createdAt)}`}
        />
        {/* 내용 */}
        <View className="flex justify-start">
          <Text className="mt-2 text-heading-medium text-text-normal">{data.title}</Text>
          {/* 본문 속 주소는 눌러서 열 수 있다 (SCRUM-294) */}
          <LinkifiedText text={data.content} className="mt-2 text-body-medium text-text-neutral" />
          {/* 첨부 파일 (SCRUM-347) — 누르면 기기의 기본 뷰어·브라우저로 연다. 서버 배포 전에 캐시된 글은 files가 없다 */}
          {(data.files ?? []).length > 0 && (
            <View className="mt-4 gap-2">
              {(data.files ?? []).map((file) => (
                <Pressable
                  key={file.url}
                  className="flex-row items-center gap-2 rounded-xl bg-background-muted px-3 py-3 active:opacity-60"
                  onPress={() => void Linking.openURL(file.url)}
                >
                  <Icon name="note" size={20} />
                  <Text className="flex-1 text-body-small text-text-normal" numberOfLines={1}>
                    {file.name}
                  </Text>
                  <Text className="text-caption-main text-text-alternative">{formatFileSize(file.size)}</Text>
                </Pressable>
              ))}
            </View>
          )}
          {/* 이모지 반응 — 달린 이모지는 "👍 2" 칩으로, + 버튼으로 새 이모지를 고른다 */}
          <ReactionBar
            reactions={data.reactions}
            onReact={handleReact}
            onLongPressReaction={handleShowReactors}
          />
        </View>
        <View
          className="mt-5 border-t border-t-text-assistive"
          onLayout={commentScroll.onSectionLayout}
        >
          {/* 대댓글은 수에서 뺀다 — 서버가 최상위만 세서 목록 카드와 같은 값이 된다. */}
          <Text className="my-4 text-body-main text-text-normal">
            {t("댓글 {{count}}", { count: data.comments.length + pendingComments.topLevel.length })}
          </Text>
          {data.comments.length + pendingComments.topLevel.length === 0 ? (
            <CommentEmpty />
          ) : (
            data.comments.map((comment) => (
              <View key={comment.id} onLayout={commentScroll.onThreadLayout(comment.id)}>
                <CommentThread
                  comment={comment}
                  isNew={isNew}
                  pendingReplies={pendingComments.repliesOf(comment.id)}
                  highlightId={commentScroll.highlightId}
                  onReplyPress={(target) => {
                    setEditing(null);
                    setReplyTo(target);
                  }}
                  onEditPress={handleEditPress}
                  onDeletePress={handleDeletePress}
                  onBlockPress={
                    canBlock
                      ? (target) =>
                          requestBlock({ userId: target.authorId, name: target.authorName })
                      : undefined
                  }
                  onReportPress={
                    canBlock
                      ? (target) => openReport({ targetType: "COMMENT", targetId: target.id })
                      : undefined
                  }
                />
              </View>
            ))
          )}
          {pendingComments.topLevel.map((item) => (
            <PendingCommentItem key={item.localId} content={item.content} />
          ))}
          {blockDialog}
          {reportSheet}
          {viewerSheets}
        </View>
      </ScrollView>
      {/* 키보드가 올라오면 그 높이만큼 아래를 띄운다. 이때 내비게이션 바 인셋은 더하지
          않는다 — 키보드가 그 자리를 이미 덮고 있어서 두 번 띄우면 입력줄이 떠 보인다.
          여백·테두리를 className이 아니라 style로 주는 이유: 같은 View에 className과
          style을 같이 걸면 NativeWind가 만든 스타일이 이겨서 style의 paddingBottom이
          무시된다 (CommentInput의 함수형 style 주석과 같은 문제). 키보드 높이는 매번
          달라지는 값이라 className으로 만들 수 없으므로, 이 컨테이너는 전부 style로 준다.
          셀 소식 상세도 여백·테두리를 style로 주고 있다. */}
      <View
        style={{
          paddingHorizontal: 20,
          paddingTop: 8,
          paddingBottom: (keyboardHeight || insets.bottom) + 8,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: themeColors.text.assistive,
          backgroundColor: themeColors.background.normal,
        }}
      >
        {/* 답글 모드일 때만 누구에게 다는 중인지 보여주고 빠져나갈 길을 준다. */}
        {editing && (
          <View className="mb-2 flex-row items-center justify-between">
            <Text className="text-body-small text-text-alternative">{t("댓글 수정 중")}</Text>
            <Pressable
              onPress={() => {
                setEditing(null);
                setDraft("");
              }}
              hitSlop={8}
            >
              <Text className="text-body-small text-text-alternative">{t("취소")}</Text>
            </Pressable>
          </View>
        )}
        {replyTo && !editing && (
          <View className="mb-2 flex-row items-center justify-between">
            <Text className="text-body-small text-text-alternative">
              {t("{{name}}님에게 답글", { name: replyTo.authorName })}
            </Text>
            <Pressable onPress={() => setReplyTo(null)} hitSlop={8}>
              <Text className="text-body-small text-text-alternative">{t("취소")}</Text>
            </Pressable>
          </View>
        )}
        <CommentInput
          value={draft}
          onChangeText={setDraft}
          onSubmit={handleSubmit}
          avatarUrl={myAvatarUrl}
          placeholder={replyTo ? t("답글을 입력하세요") : t("댓글을 입력하세요")}
        />
      </View>

      <ChatImageViewer
        urls={photos}
        startIndex={viewerIndex}
        onClose={() => setViewerIndex(null)}
      />

      <ReactorsSheet ref={reactorsSheetRef} postId={id} />

      <AppDialog
        ref={dialogRef}
        title={t("정말 삭제하시겠습니까?")}
        description={t("삭제된 데이터는 복구할 수 없습니다.")}
        confirmLabel={t("확인")}
        cancelLabel={t("취소")}
        onConfirm={confirmDelete}
      />
    </View>
  );
}
