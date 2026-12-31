import {Alert, ScrollView, Text, View} from "react-native";
import {useEffect, useState} from "react";
import {useTranslation} from "react-i18next";
import {useNavigation, useRoute, type RouteProp} from "@react-navigation/native";
import type {NativeStackNavigationProp} from "@react-navigation/native-stack";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {DateField, toDateString} from "../../shared/components/composed/DateField";
import {DateTimeField, formatDateTime} from "../../shared/components/composed/DateTimeField";
import {Field} from "../../shared/components/base/Field";
import {TextAreaField} from "../../shared/components/base/TextAreaField";
import {TextField} from "../../shared/components/base/TextField";
import {Button} from "../../shared/components/base/Button";
import {Toggle} from "../../shared/components/base/Toggle";
import {ImageUploadBoxSingle} from "../../shared/components/base/ImageUploadBoxSingle";
import {ImageUploadBoxMultiple} from "../../shared/components/base/ImageUploadBoxMultiple";
import {uploadImage} from "../../shared/api/upload";
import {useDiscardGuard, useFormDirty} from "../../shared/hooks/useDiscardGuard";
import {useSubmitLock} from "../../shared/hooks/useSubmitLock";
import type {RootStackParamList} from "../../shared/types/navigation";
import {createQtShare, fetchQtDetails, updateQtShare} from "./api";
import { KeyboardAvoidingContainer } from "../../shared/components/base/KeyboardAvoidingContainer";
import { useMe } from "../profile/useMe";
import { canStaff } from "../../shared/utils/staff";

// 오늘의 묵상을 켰을 때 빈 내용 칸에 채워 주는 틀 (SCRUM-336) — 목사님이 카톡방에 올리던 순서 그대로다.
const DEVOTION_TEMPLATE = "은혜받은 말씀\n\n\n은혜 받은 내용\n\n\n기도\n";

// 업로드 예약의 기본값 (SCRUM-341) — 내일 오전 6시. 전날 밤에 써 두고 아침에 올라가게 하는 쓰임이 대부분이다.
function defaultPublishDate(): Date {
    const date = new Date()
    date.setDate(date.getDate() + 1)
    date.setHours(6, 0, 0, 0)
    return date
}

export function QtBoardWriteScreen () {
    const {t} = useTranslation()
    const route = useRoute<RouteProp<RootStackParamList, "QtBoardWrite">>()
    // id가 있으면 수정 모드 — 기존 글을 불러와 필드를 채운 채 시작한다.
    const editingId = route.params?.id
    const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
    const queryClient = useQueryClient()

    const [selectDate, setSelectDate] = useState<string | null>(toDateString(new Date()))
    const [verse, setVerse] = useState("")
    const [title, setTitle] = useState("")
    const [content, setContent] = useState("")
    const [backgroundPhotoUri, setBackgroundPhotoUri] = useState<string | null>(null)
    const [bodyPhotoUris, setBodyPhotoUris] = useState<string[]>([])
    // 익명으로 쓰기 — 일반 회원에겐 "익명", 관리자·작성자 본인에겐 "익명(실명)"으로 보인다 (기도제목과 같은 규칙).
    const [anonymous, setAnonymous] = useState(false)
    // 오늘의 묵상(공식 묵상)으로 올리기 — 관리자와 임원에게만 스위치가 보인다 (SCRUM-336·342). 권한은 서버가 다시 본다.
    const isAdmin = canStaff(useMe(), "postDevotion")
    const [official, setOfficial] = useState(false)
    const handleOfficialChange = (next: boolean) => {
        setOfficial(next)
        if (!next) {
            setScheduled(false)
            return
        }
        // 공식 묵상은 익명으로 올리지 않는다. 내용이 비어 있을 때만 틀을 채운다 — 쓰던 글은 건드리지 않는다.
        setAnonymous(false)
        if (content.trim() === "") setContent(DEVOTION_TEMPLATE)
    }

    // 업로드 예약 (SCRUM-341) — 오늘의 묵상에만 쓴다. 켜면 그 시각에 공개되고 알림이 간다.
    const [scheduled, setScheduled] = useState(false)
    const [publishDate, setPublishDate] = useState(defaultPublishDate)
    // 이미 공개된 글을 고칠 때는 예약 줄을 숨긴다 — 공개된 글은 다시 예약할 수 없다 (서버가 400).
    const [alreadyPublic, setAlreadyPublic] = useState(false)
    // 예약 시각을 고르면 글의 날짜도 그날로 맞춘다 — 내일 아침 묵상을 오늘 밤에 쓸 때 날짜를 따로 안 고쳐도 되게.
    const applyPublishDate = (next: Date) => {
        setPublishDate(next)
        setSelectDate(toDateString(next))
    }
    const handleScheduledChange = (next: boolean) => {
        setScheduled(next)
        if (next) setSelectDate(toDateString(publishDate))
    }
    const willSchedule = official && scheduled && !alreadyPublic

    // 상세 화면과 같은 캐시 키라, 상세에서 들어오면 이미 받아둔 글로 바로 채워진다.
    const {data: editingPost} = useQuery({
        queryKey: ["qt-share", editingId],
        queryFn: () => fetchQtDetails(editingId as string),
        enabled: editingId !== undefined,
    })

    // 입력칸이 기존 글로 채워졌는지 — 나가기 확인의 "처음 상태"를 채워진 뒤에 잡으려고 둔다.
    const [prefilled, setPrefilled] = useState(false)

    useEffect(() => {
        if (!editingPost) return
        setSelectDate(editingPost.eventDate)
        setVerse(editingPost.passage ?? "")
        setTitle(editingPost.title)
        setContent(editingPost.content)
        setBackgroundPhotoUri(editingPost.coverImageUrl)
        setBodyPhotoUris(editingPost.imageUrls)
        setAnonymous(editingPost.isAnonymous)
        setOfficial(editingPost.isOfficial === true)
        if (editingPost.publishAt) {
            setScheduled(true)
            setPublishDate(new Date(editingPost.publishAt))
        } else {
            setAlreadyPublic(true)
        }
        setPrefilled(true)
    }, [editingPost])

    // isPending은 요청을 보낸 뒤에야 바뀐다 — 그 전의 연타는 goBack을 여러 번 불러 홈까지 빠져나간다.
    // 누르는 즉시 잠그고, 실패하면 푼다.
    const {locked, acquire, release} = useSubmitLock()

    // 쓰던 내용이 있는 채로 뒤로가기를 누르면 확인을 받는다. 등록에 성공해 화면이 닫힐 때는 막지 않는다(locked).
    const dirty = useFormDirty(
        {selectDate, verse, title, content, backgroundPhotoUri, bodyPhotoUris, anonymous, official, scheduled, publishAt: publishDate.getTime()},
        editingId === undefined || prefilled,
    )
    const discardDialog = useDiscardGuard({dirty, submitting: locked, mode: editingId ? "edit" : "write"})

    const {mutate: submit, isPending} = useMutation({
        mutationFn: async (eventDate: string) => {
            // 사진은 기기 경로(file://)라 글에 담기 전에 URL로 바꾼다. 한 장이라도 실패하면
            // 글을 저장하지 않는다 — 사진이 빠진 채 올라가면 올린 줄 알고 그냥 넘어간다.
            const [coverImageUrl, imageUrls] = await Promise.all([
                backgroundPhotoUri ? uploadImage(backgroundPhotoUri) : null,
                Promise.all(bodyPhotoUris.map(uploadImage)),
            ])

            const body = {
                eventDate,
                title: title.trim(),
                content: content.trim(),
                passage: verse.trim() || null,
                coverImageUrl,
                imageUrls,
                isAnonymous: anonymous,
                // 관리자만 보낸다 — 일반 회원이 보내면 서버가 403으로 막는다.
                ...(isAdmin && {isOfficial: official}),
                // 예약을 켰으면 그 시각, 껐으면 null(= 예약을 풀고 바로 공개). 이미 공개된 글은 보내지 않는다.
                ...(isAdmin && official && !alreadyPublic && {
                    publishAt: scheduled ? publishDate.toISOString() : null,
                }),
            }
            return editingId ? updateQtShare(editingId, body) : createQtShare(body)
        },

        onSuccess: (post) => {
            // 목록 카드의 날짜 문구·좋아요는 서버가 만드는 값이라 다시 받는다.
            // 상세는 방금 받은 글이 곧 최신이라 요청 없이 캐시에 바로 넣는다.
            void queryClient.invalidateQueries({queryKey: ["qt-shares"]})
            // 홈의 큐티 나눔 줄도 같은 글을 보여준다 — 같이 새로 받아야 방금 쓴 글이 바로 뜬다 (SCRUM-259).
            void queryClient.invalidateQueries({queryKey: ["home-posts"]})
            queryClient.setQueryData(["qt-share", post.id], post)
            navigation.goBack()
        },

        onError: () => {
            release()
            Alert.alert(
                editingId ? t("수정하지 못했어요") : t("등록하지 못했어요"),
                t("잠시 후 다시 시도해주세요."),
            )
        },
    })

    const canSubmit = selectDate !== null && title.trim().length > 0 && content.trim().length > 0

    const handleSubmitPress = () => {
        if (selectDate === null) return
        // 쓰는 사이에 예약 시각이 지나갔을 수 있다 — 서버에 보내기 전에 알려 준다.
        if (willSchedule && publishDate.getTime() <= Date.now()) {
            Alert.alert(t("예약 시각을 다시 골라주세요"), t("예약 시각은 지금보다 뒤여야 해요."))
            return
        }
        if (!acquire()) return
        submit(selectDate)
    }

    return (
        <View className="flex-1 bg-background-normal">
            {/* 키보드 높이만큼 아래 패딩을 넣어 입력이 가려지지 않게 한다. Android도 필요하다 —
                SDK 57은 edge-to-edge가 항상 켜져 있어 OS가 화면을 줄여주지 않는다(adjustResize 무력화).
                (ProfileSetupScreen은 iOS만 처리하고 있어 같은 문제가 있을 것.) */}
            <KeyboardAvoidingContainer>
                <ScrollView
                    className="flex-1 h-full"
                    contentContainerClassName="justify-start pt-8 pb-20 px-5 gap-8"
                    keyboardShouldPersistTaps="handled"
                >
                    {isAdmin && (
                        <View className="flex-row items-center justify-between">
                            <Text className="text-body-main text-text-normal">{t("오늘의 묵상으로 올리기")}</Text>
                            <Toggle value={official} onValueChange={handleOfficialChange}/>
                        </View>
                    )}

                    {/* 오늘의 묵상은 익명으로 올리지 않는다 — 켜져 있으면 익명 줄을 숨긴다. */}
                    {!official && (
                        <View className="flex-row items-center justify-between">
                            <Text className="text-body-main text-text-normal">{t("익명으로 작성")}</Text>
                            <Toggle value={anonymous} onValueChange={setAnonymous}/>
                        </View>
                    )}

                    <DateField label={t("날짜")} placeholder={t("날짜를 입력해주세요")} value={selectDate} onChange={setSelectDate}/>

                    <Field label={t("배경사진")}>
                        <ImageUploadBoxSingle imageUri={backgroundPhotoUri} onChange={setBackgroundPhotoUri}/>
                    </Field>

                    <Field label={t("본문사진(최대 10장)")}>
                        <ImageUploadBoxMultiple imageUris={bodyPhotoUris} onChange={setBodyPhotoUris}/>
                    </Field>

                    <TextField label={t("말씀")} placeholder={t("예) 룻기 1:8-10")} value={verse} onChangeText={setVerse}/>

                    <TextField label={t("제목")} placeholder={t("제목을 입력해주세요.")} value={title} onChangeText={setTitle}/>

                    <TextAreaField
                        label={t("내용")}
                        placeholder={t("오늘 은혜받은 말씀을 기록해보세요!\n욕설 및 비방은 예고 없이 삭제될 수 있어요.")}
                        value={content}
                        onChangeText={setContent}
                    />

                    {/* 업로드 예약 (SCRUM-341) — 오늘의 묵상을 켰을 때만 맨 아래에 보인다. */}
                    {official && !alreadyPublic && (
                        <View className="gap-4">
                            <View className="flex-row items-center justify-between">
                                <Text className="text-body-main text-text-normal">{t("업로드 예약")}</Text>
                                <Toggle value={scheduled} onValueChange={handleScheduledChange}/>
                            </View>
                            {scheduled && (
                                <DateTimeField
                                    label={t("공개할 날짜와 시간")}
                                    value={publishDate}
                                    onChange={applyPublishDate}
                                    minimumDate={new Date()}
                                />
                            )}
                        </View>
                    )}

                    <View className="mt-16">
                        {/* 등록 중에도 막는다 — 사진 업로드까지 끝나야 응답이 와서 두 번 눌리기 쉽다. */}
                        <Button label={willSchedule ? t("{{when}}에 올리기", {when: formatDateTime(publishDate)}) : editingId ? t("저장하기") : t("등록하기")} onPress={handleSubmitPress} disabled={!canSubmit} loading={isPending || locked}/>
                    </View>
                </ScrollView>
            </KeyboardAvoidingContainer>
            {discardDialog}
        </View>
    )
}
