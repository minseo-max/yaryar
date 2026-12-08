// 예시 데이터입니다. 실제 사람이나 기관의 기록이 아닙니다.
// 화면(app/page.tsx)이 이 목록을 읽어서 보여 줍니다.

// 기록 한 건의 모양
export type Activity = {
  id: string; // 기록마다 다른 번호
  title: string; // 제목
  date: string; // 날짜 (연-월-일)
  category: string; // 분류
  memo: string; // 메모
};

// 예시 기록 3건 (새 기록이 위에 오게 적었습니다)
export const sampleActivities: Activity[] = [
  {
    id: "3",
    title: "꿀잠",
    date: "2026-11-05",
    category: "모임",
    memo: "발표 순서를 정하고 자료를 나눠 맡았다.",
  },
  {
    id: "2",
    title: "맛있는 밥",
    date: "2026-11-03",
    category: "운동",
    memo: "강변을 한 바퀴 돌았다. 끝나고 스트레칭 10분.",
  },
  {
    id: "1",
    title: "새로운 아이디어 발생",
    date: "2026-11-02",
    category: "공부",
    memo: "3단원 문제를 풀었다. 틀린 다섯 문제는 내일 다시 본다.",
  },
];
