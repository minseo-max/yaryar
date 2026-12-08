"use client";

// 맨 윗줄 "use client"는 이 화면이 브라우저에서 움직인다는 표시입니다.
// 입력 칸에 글자를 넣고 버튼을 누르는 것처럼 사용자의 행동에 반응하려면 필요합니다.

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import type { Activity } from "@/data/sample-activities";
import { siteDescription, siteTitle } from "@/data/site";

// 분류 칸을 누르면 나오는 키워드 목록
const categories = ["일상", "작업", "공부", "운동", "기타"];

// 기록에 붙인 사진·동영상 하나의 정보 (파일 내용은 따로 저장합니다)
type MediaInfo = {
  id: string; // 파일마다 다른 번호
  kind: "image" | "video"; // 사진인지 동영상인지
  name: string; // 원래 파일 이름
};

// 사진·동영상 정보까지 붙은 기록 한 건
type SavedActivity = Activity & { media?: MediaInfo[] };

// ── 글자 기록 저장 ───────────────────────────────────
// 글자 기록은 브라우저 안의 작은 저장 공간(localStorage)에 넣어 둡니다.
// 새로고침하거나 브라우저를 껐다 켜도 남아 있습니다.
// 단, 지금 쓰는 컴퓨터의 지금 쓰는 브라우저에만 저장됩니다.

const STORAGE_KEY = "yaryar-activities"; // 저장 공간 안에서 쓰는 이름표
const CHANGE_EVENT = "yaryar-activities-change"; // "저장 내용이 바뀌었다"는 신호

// 저장 내용이 바뀌면 화면에 알려 주도록 연결합니다.
function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange); // 다른 탭에서 바뀐 경우
  window.addEventListener(CHANGE_EVENT, onChange); // 이 탭에서 바뀐 경우
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

// 저장된 글자를 그대로 읽어 옵니다.
function readSaved() {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

// 서버에서 화면을 미리 만들 때는 저장 공간이 없으므로 "없음"으로 봅니다.
function readSavedOnServer() {
  return null;
}

// 저장된 글자를 기록 목록으로 바꿉니다. 망가진 값이면 빈 목록으로 봅니다.
function toActivities(saved: string | null): SavedActivity[] {
  if (!saved) return [];
  try {
    const parsed: unknown = JSON.parse(saved);
    return Array.isArray(parsed) ? (parsed as SavedActivity[]) : [];
  } catch {
    return [];
  }
}

// 기록 목록을 저장하고, 바뀌었다는 신호를 보냅니다.
function saveActivities(activities: SavedActivity[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(activities));
    window.dispatchEvent(new Event(CHANGE_EVENT));
    return true;
  } catch {
    return false;
  }
}

// ── 사진·동영상 저장 ─────────────────────────────────
// 사진과 동영상은 크기가 커서 localStorage에는 들어가지 않습니다.
// 그래서 브라우저에 있는 더 큰 저장 공간(IndexedDB)에 따로 넣어 둡니다.
// 이것도 지금 쓰는 브라우저에만 저장됩니다.

const DB_NAME = "yaryar"; // 큰 저장 공간의 이름
const MEDIA_STORE = "media"; // 그 안에서 사진·동영상을 넣는 칸

// 큰 저장 공간을 엽니다. 처음이면 칸을 만듭니다.
function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(MEDIA_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// 파일 여러 개를 한꺼번에 저장합니다.
async function saveMediaFiles(items: { id: string; file: File }[]) {
  const db = await openMediaDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE, "readwrite");
      const store = tx.objectStore(MEDIA_STORE);
      for (const item of items) store.put(item.file, item.id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// 저장해 둔 파일 하나를 지웁니다.
async function deleteMediaFile(id: string) {
  const db = await openMediaDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE, "readwrite");
      tx.objectStore(MEDIA_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// 저장해 둔 파일 하나를 꺼내 옵니다.
async function loadMediaFile(id: string): Promise<Blob | undefined> {
  const db = await openMediaDb();
  try {
    return await new Promise<Blob | undefined>((resolve, reject) => {
      const request = db
        .transaction(MEDIA_STORE, "readonly")
        .objectStore(MEDIA_STORE)
        .get(id);
      request.onsuccess = () => resolve(request.result as Blob | undefined);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}
// ─────────────────────────────────────────────────────

// 연·월·일을 "연-월-일" 모양 글자로 만듭니다. (월은 0부터 셉니다: 0 = 1월)
function dateKey(year: number, monthIndex: number, day: number) {
  const month = String(monthIndex + 1).padStart(2, "0");
  return `${year}-${month}-${String(day).padStart(2, "0")}`;
}

// 오늘 날짜를 "연-월-일" 모양으로 만듭니다.
function today() {
  const now = new Date();
  return dateKey(now.getFullYear(), now.getMonth(), now.getDate());
}

// "2026-12-08"을 "2026년 12월 8일 (화)"처럼 읽기 쉽게 바꿉니다.
function prettyDate(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  const weekday = "일월화수목금토"[new Date(year, month - 1, day).getDay()];
  return `${year}년 ${month}월 ${day}일 (${weekday})`;
}

// 오늘 날짜는 브라우저에서만 정확히 알 수 있습니다.
// 서버에서 화면을 미리 만들 때는 "아직 모름"(null)으로 두고, 브라우저에서 채웁니다.
function subscribeNothing() {
  return () => {};
}
function todayOnServer() {
  return null;
}

// 날짜를 누르면 펼쳐지는 달력
function Calendar({
  todayKey,
  recordDates,
  selected,
  onSelect,
}: {
  todayKey: string;
  recordDates: Set<string>; // 기록이 있는 날짜들
  selected: string | null; // 지금 골라 둔 날짜
  onSelect: (key: string) => void;
}) {
  // 지금 보고 있는 달 (처음에는 오늘이 있는 달)
  const [todayYear, todayMonth] = todayKey.split("-").map(Number);
  const [view, setView] = useState({ year: todayYear, month: todayMonth - 1 });

  // 앞·뒤 달로 넘깁니다.
  function moveMonth(step: number) {
    const next = new Date(view.year, view.month + step, 1);
    setView({ year: next.getFullYear(), month: next.getMonth() });
  }

  // 이 달의 1일이 무슨 요일인지, 이 달이 며칠까지 있는지
  const firstWeekday = new Date(view.year, view.month, 1).getDay();
  const daysInMonth = new Date(view.year, view.month + 1, 0).getDate();

  // 달력 칸: 1일 앞의 빈칸 + 1일부터 말일까지
  const cells: (number | null)[] = [
    ...Array<null>(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];

  return (
    <div className="mt-4 rounded-xl border border-stone-200 bg-white p-4 text-stone-900">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => moveMonth(-1)}
          aria-label="이전 달"
          className="rounded-md px-3 py-1 text-stone-600 hover:bg-stone-100"
        >
          ◀
        </button>
        <p className="font-semibold">
          {view.year}년 {view.month + 1}월
        </p>
        <button
          type="button"
          onClick={() => moveMonth(1)}
          aria-label="다음 달"
          className="rounded-md px-3 py-1 text-stone-600 hover:bg-stone-100"
        >
          ▶
        </button>
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1 text-center text-sm">
        {["일", "월", "화", "수", "목", "금", "토"].map((name) => (
          <div key={name} className="py-1 text-stone-500">
            {name}
          </div>
        ))}

        {cells.map((day, index) => {
          if (day === null) return <div key={`empty-${index}`} />;

          const key = dateKey(view.year, view.month, day);
          const hasRecord = recordDates.has(key);
          const isSelected = selected === key;
          const isToday = todayKey === key;

          // 기록이 있는 날은 초록 동그라미, 골라 둔 날은 초록으로 칠합니다.
          let look = "border-2 border-transparent hover:bg-stone-100";
          if (hasRecord) look = "border-2 border-green-500 hover:bg-green-50";
          if (isSelected) look = "border-2 border-green-600 bg-green-600 text-white";

          return (
            <div key={key} className="flex justify-center">
              <button
                type="button"
                onClick={() => onSelect(key)}
                aria-label={`${prettyDate(key)}${hasRecord ? ", 기록 있음" : ""}`}
                aria-pressed={isSelected}
                className={`flex h-9 w-9 items-center justify-center rounded-full ${look} ${isToday ? "font-bold" : ""}`}
              >
                {day}
              </button>
            </div>
          );
        })}
      </div>

      <p className="mt-3 text-sm text-stone-600">
        초록 동그라미가 있는 날은 기록이 있는 날입니다. 날짜를 누르면 그날
        기록만 보여 줍니다.
      </p>
    </div>
  );
}

// "사진 2 · 동영상 1" 같은 짧은 안내 글을 만듭니다.
function mediaSummary(media: MediaInfo[]) {
  const images = media.filter((item) => item.kind === "image").length;
  const videos = media.length - images;
  const parts = [];
  if (images > 0) parts.push(`사진 ${images}`);
  if (videos > 0) parts.push(`동영상 ${videos}`);
  return parts.join(" · ");
}

// 저장해 둔 사진·동영상을 꺼내서, 화면에 띄울 수 있는 임시 주소로 바꿔 줍니다.
// (미리보기와 펼쳐 보기에서 함께 씁니다)
function useMediaUrls(media: MediaInfo[]) {
  // 파일마다 화면에 띄울 수 있는 임시 주소. 아직 못 불러왔으면 비어 있습니다.
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let closed = false; // 다 불러오기 전에 닫혔는지
    const made: string[] = []; // 만든 임시 주소들 (닫을 때 정리합니다)

    Promise.all(media.map((item) => loadMediaFile(item.id)))
      .then((files) => {
        if (closed) return;
        const next: Record<string, string> = {};
        files.forEach((file, index) => {
          if (!file) return;
          const url = URL.createObjectURL(file);
          made.push(url);
          next[media[index].id] = url;
        });
        setUrls(next);
        if (Object.keys(next).length < media.length) setFailed(true);
      })
      .catch(() => {
        if (!closed) setFailed(true);
      });

    // 화면에서 사라지면 임시 주소를 정리해서 메모리를 돌려줍니다.
    return () => {
      closed = true;
      made.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [media]);

  return { urls, failed };
}

// 기록 칸 오른쪽에 보이는 작은 미리보기 (최대 4개)
// 1개면 큰 네모 하나, 2개 이상이면 작은 네모를 2줄 × 2칸으로 놓습니다.
const PREVIEW_COUNT = 4;

function MediaPreview({ media }: { media: MediaInfo[] }) {
  const { urls } = useMediaUrls(media);
  const shown = media.slice(0, PREVIEW_COUNT);
  const more = media.length - shown.length; // 미리보기에 다 못 보여 준 개수
  const single = shown.length === 1;

  return (
    <div
      className={`shrink-0 self-start ${single ? "" : "grid grid-cols-2 gap-1"}`}
    >
      {shown.map((item, index) => {
        const url = urls[item.id];
        const isLast = index === shown.length - 1;
        return (
          <div
            key={item.id}
            data-preview
            className={`relative overflow-hidden rounded-lg border border-stone-200 bg-stone-100 ${single ? "h-24 w-24" : "h-12 w-12"}`}
          >
            {url &&
              (item.kind === "image" ? (
                // eslint-disable-next-line @next/next/no-img-element -- 브라우저에 저장된 사진이라 일반 img를 씁니다.
                <img
                  src={url}
                  alt={item.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                // 동영상은 첫 장면을 멈춘 채로 보여 줍니다.
                <video
                  src={`${url}#t=0.1`}
                  muted
                  playsInline
                  preload="metadata"
                  className="h-full w-full object-cover"
                />
              ))}
            {item.kind === "video" && (
              <span
                className={`absolute inset-0 flex items-center justify-center text-white drop-shadow ${single ? "text-2xl" : "text-base"}`}
              >
                ▶
              </span>
            )}
            {isLast && more > 0 && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-sm font-semibold text-white">
                +{more}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

// 기록을 눌렀을 때 펼쳐지는 사진·동영상 보기
function MediaViewer({ media }: { media: MediaInfo[] }) {
  const { urls, failed } = useMediaUrls(media);

  return (
    <div className="mt-3 space-y-3">
      {media.map((item) => {
        const url = urls[item.id];
        if (!url) return null;
        return item.kind === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element -- 브라우저에 저장된 사진이라 일반 img를 씁니다.
          <img
            key={item.id}
            src={url}
            alt={item.name}
            className="w-full rounded-lg border border-stone-200"
          />
        ) : (
          <video
            key={item.id}
            src={url}
            controls
            autoPlay
            playsInline
            className="w-full rounded-lg border border-stone-200 bg-black"
          />
        );
      })}
      {Object.keys(urls).length === 0 && !failed && (
        <p className="text-sm text-stone-600">불러오는 중…</p>
      )}
      {failed && (
        <p className="text-sm text-stone-600">
          일부 사진·동영상을 불러오지 못했습니다.
        </p>
      )}
    </div>
  );
}

// ── 배경 ─────────────────────────────────────────────
// 기본 배경은 흰색이고, 컴퓨터가 다크 모드이면 검은색입니다.
// 좋아하는 색, 사진, 동영상으로 바꿀 수 있고, 고른 배경은 이 브라우저에 저장됩니다.

type Background =
  | { kind: "default" } // 기본 (흰색 / 다크 모드는 검은색)
  | { kind: "color"; color: string } // 좋아하는 색
  | { kind: "image" | "video"; name: string; version: number }; // 사진·동영상

const BACKGROUND_KEY = "yaryar-background"; // 배경 설정을 넣는 이름표
const BACKGROUND_FILE_ID = "background"; // 배경 사진·동영상을 큰 저장 공간에 넣는 이름표

function readBackground() {
  try {
    return localStorage.getItem(BACKGROUND_KEY);
  } catch {
    return null;
  }
}

function toBackground(saved: string | null): Background {
  if (!saved) return { kind: "default" };
  try {
    const parsed = JSON.parse(saved) as Background;
    return parsed && typeof parsed.kind === "string"
      ? parsed
      : { kind: "default" };
  } catch {
    return { kind: "default" };
  }
}

function saveBackground(background: Background) {
  try {
    localStorage.setItem(BACKGROUND_KEY, JSON.stringify(background));
    window.dispatchEvent(new Event(CHANGE_EVENT));
    return true;
  } catch {
    return false;
  }
}

// 색이 어두운지 밝은지 알아봅니다. (어두우면 글자를 하얗게 바꿉니다)
function isDarkColor(hex: string) {
  const value = parseInt(hex.replace("#", ""), 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b < 140;
}

// 화면 뒤에 깔리는 배경
function BackgroundLayer({ background }: { background: Background }) {
  if (background.kind === "color") {
    return (
      <div
        className="fixed inset-0 -z-10"
        style={{ backgroundColor: background.color }}
      />
    );
  }
  if (background.kind === "image" || background.kind === "video") {
    return (
      <BackgroundMedia
        key={background.version}
        kind={background.kind}
        name={background.name}
      />
    );
  }
  // 기본: 흰색, 다크 모드에서는 검은색
  return <div className="fixed inset-0 -z-10 bg-white dark:bg-black" />;
}

// 배경 사진·동영상을 저장 공간에서 꺼내 화면 가득 깔아 줍니다.
function BackgroundMedia({
  kind,
  name,
}: {
  kind: "image" | "video";
  name: string;
}) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let closed = false;
    let made: string | null = null;
    loadMediaFile(BACKGROUND_FILE_ID)
      .then((file) => {
        if (closed || !file) return;
        made = URL.createObjectURL(file);
        setUrl(made);
      })
      .catch(() => {});
    return () => {
      closed = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, []);

  return (
    <div className="fixed inset-0 -z-10 bg-black">
      {url &&
        (kind === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element -- 브라우저에 저장된 사진이라 일반 img를 씁니다.
          <img src={url} alt={name} className="h-full w-full object-cover" />
        ) : (
          <video
            src={url}
            autoPlay
            muted
            loop
            playsInline
            className="h-full w-full object-cover"
          />
        ))}
      {/* 글자가 잘 보이도록 사진·동영상 위를 살짝 어둡게 덮습니다. */}
      <div className="absolute inset-0 bg-black/40" />
    </div>
  );
}

// "배경" 버튼을 누르면 펼쳐지는 배경 고르기 칸
function BackgroundPanel({ background }: { background: Background }) {
  const [busy, setBusy] = useState(false); // 사진·동영상을 저장하는 중인지
  const fileInput = useRef<HTMLInputElement>(null);

  // 예전 배경 사진·동영상이 있으면 지워서 저장 공간을 돌려줍니다.
  function forgetOldFile() {
    if (background.kind === "image" || background.kind === "video") {
      deleteMediaFile(BACKGROUND_FILE_ID).catch(() => {});
    }
  }

  function chooseDefault() {
    forgetOldFile();
    saveBackground({ kind: "default" });
  }

  function chooseColor(color: string) {
    forgetOldFile();
    saveBackground({ kind: "color", color });
  }

  async function chooseFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      await saveMediaFiles([{ id: BACKGROUND_FILE_ID, file }]);
      saveBackground({
        kind: file.type.startsWith("video/") ? "video" : "image",
        name: file.name,
        version: Date.now(),
      });
    } catch {
      alert(
        "배경을 저장하지 못했습니다. 파일이 너무 크거나 저장 공간이 부족할 수 있습니다.",
      );
    }
    setBusy(false);
    if (fileInput.current) fileInput.current.value = "";
  }

  let current = "기본 (흰색 · 다크 모드에서는 검은색)";
  if (background.kind === "color") current = `색상 ${background.color}`;
  if (background.kind === "image") current = `사진 ${background.name}`;
  if (background.kind === "video") current = `동영상 ${background.name}`;

  return (
    <div className="mt-4 space-y-4 rounded-xl border border-stone-200 bg-white p-4 text-stone-900">
      <p className="text-sm text-stone-600">
        지금 배경: <span className="font-medium text-stone-900">{current}</span>
      </p>

      <button
        type="button"
        onClick={chooseDefault}
        className="w-full rounded-md border border-stone-300 px-4 py-2 text-left hover:bg-stone-100"
      >
        기본 배경으로 (흰색 · 다크 모드에서는 검은색)
      </button>

      <div className="flex items-center justify-between gap-3">
        <label htmlFor="bg-color" className="text-sm font-medium">
          좋아하는 색
        </label>
        <input
          id="bg-color"
          type="color"
          value={background.kind === "color" ? background.color : "#a7f3d0"}
          onChange={(event) => chooseColor(event.target.value)}
          className="h-10 w-20 cursor-pointer rounded-md border border-stone-300 bg-white"
        />
      </div>

      <div>
        <label htmlFor="bg-file" className="text-sm font-medium">
          사진·동영상
        </label>
        <input
          id="bg-file"
          ref={fileInput}
          type="file"
          accept="image/*,video/*"
          disabled={busy}
          onChange={(event) => chooseFile(event.target.files?.[0])}
          className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm text-stone-600 file:mr-3 file:rounded-md file:border-0 file:bg-teal-50 file:px-3 file:py-1 file:font-medium file:text-teal-800"
        />
        {busy && <p className="mt-1 text-sm text-stone-600">저장하는 중…</p>}
      </div>
    </div>
  );
}
// ─────────────────────────────────────────────────────

export default function Home() {
  // 배경 설정 (저장된 배경을 읽어 옵니다)
  const savedBackground = useSyncExternalStore(
    subscribe,
    readBackground,
    readSavedOnServer,
  );
  const background = useMemo(
    () => toBackground(savedBackground),
    [savedBackground],
  );
  const [backgroundOpen, setBackgroundOpen] = useState(false);

  // "새 기록", "최근 기록"을 보일지 숨길지
  const [showForm, setShowForm] = useState(true);
  const [showList, setShowList] = useState(true);

  // 배경 위에 바로 놓이는 글자 색: 배경이 어두우면 하얗게, 밝으면 검게
  let textMain = "text-stone-900 dark:text-stone-100"; // 기본 배경: 다크 모드를 따라감
  let textSub = "text-stone-600 dark:text-stone-300";
  if (background.kind === "color") {
    const dark = isDarkColor(background.color);
    textMain = dark ? "text-white" : "text-stone-900";
    textSub = dark ? "text-stone-200" : "text-stone-700";
  }
  if (background.kind === "image" || background.kind === "video") {
    textMain = "text-white";
    textSub = "text-stone-200";
  }

  // 화면에 보여 줄 기록 목록 (저장된 기록을 읽어 옵니다)
  const saved = useSyncExternalStore(subscribe, readSaved, readSavedOnServer);
  const activities = useMemo(() => toActivities(saved), [saved]);

  // 입력 칸에 지금 들어 있는 값
  const [title, setTitle] = useState("");
  const [memo, setMemo] = useState("");
  const [category, setCategory] = useState("");
  const [files, setFiles] = useState<File[]>([]); // 고른 사진·동영상
  const fileInput = useRef<HTMLInputElement>(null);

  const [saving, setSaving] = useState(false); // 저장하는 중인지
  const [openId, setOpenId] = useState<string | null>(null); // 펼쳐 본 기록

  // 달력
  const todayKey = useSyncExternalStore(subscribeNothing, today, todayOnServer);
  const [calendarOpen, setCalendarOpen] = useState(false); // 달력이 펼쳐졌는지
  const [selectedDate, setSelectedDate] = useState<string | null>(null); // 골라 둔 날짜
  const listSection = useRef<HTMLElement>(null);

  // 기록이 있는 날짜 모음 (달력의 초록 동그라미용)
  const recordDates = useMemo(
    () => new Set(activities.map((activity) => activity.date)),
    [activities],
  );

  // 날짜를 골랐으면 그날 기록만, 아니면 전체 기록을 보여 줍니다.
  const shownActivities = selectedDate
    ? activities.filter((activity) => activity.date === selectedDate)
    : activities;

  // 달력에서 날짜를 눌렀을 때: 그날 기록만 보이게 하고, 목록으로 화면을 내립니다.
  function handleSelectDate(key: string) {
    setSelectedDate(key);
    setShowList(true); // 목록을 숨겨 두었으면 다시 보여 줍니다.
    listSection.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // "삭제" 버튼을 눌렀을 때
  function handleDelete(target: SavedActivity) {
    // 실수로 지우지 않도록 한 번 더 묻습니다.
    const sure = confirm(
      `'${target.title}' 기록을 삭제할까요?\n삭제한 기록은 되돌릴 수 없습니다.`,
    );
    if (!sure) return;

    const ok = saveActivities(
      activities.filter((activity) => activity.id !== target.id),
    );
    if (!ok) {
      alert("기록을 삭제하지 못했습니다. 브라우저 설정을 확인해 주세요.");
      return;
    }

    // 이 기록에 붙어 있던 사진·동영상도 저장 공간에서 지웁니다.
    for (const item of target.media ?? []) {
      deleteMediaFile(item.id).catch(() => {});
    }
    if (openId === target.id) setOpenId(null);
  }

  // 수정: 지금 고치고 있는 기록과, 고치는 중인 내용
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: "", memo: "", category: "" });

  // "수정" 버튼을 눌렀을 때: 그 기록의 지금 내용을 수정 칸에 채웁니다.
  function handleEditStart(target: SavedActivity) {
    setEditingId(target.id);
    setDraft({
      title: target.title,
      memo: target.memo,
      category: target.category,
    });
    setOpenId(null);
  }

  // 수정 칸에서 "저장"을 눌렀을 때
  function handleEditSave(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault(); // 페이지가 새로고침되지 않게 막습니다.

    // 띄어쓰기만 넣은 경우에는 저장하지 않습니다.
    if (!draft.title.trim() || !draft.memo.trim()) return;

    const ok = saveActivities(
      activities.map((activity) =>
        activity.id === id
          ? {
              ...activity,
              title: draft.title.trim(),
              memo: draft.memo.trim(),
              category: draft.category,
            }
          : activity,
      ),
    );
    if (!ok) {
      alert("기록을 저장하지 못했습니다. 브라우저 설정을 확인해 주세요.");
      return; // 실패하면 수정 칸을 닫지 않습니다.
    }
    setEditingId(null);
  }

  // "기록 추가" 버튼을 눌렀을 때
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); // 페이지가 새로고침되지 않게 막습니다.

    // 띄어쓰기만 넣은 경우에는 추가하지 않습니다.
    if (!title.trim() || !memo.trim()) return;

    setSaving(true);
    const id = String(Date.now());

    // 고른 파일마다 번호를 붙입니다.
    const items = files.map((file, index) => ({
      id: `${id}-${index}`,
      file,
    }));
    const media: MediaInfo[] = items.map(({ id, file }) => ({
      id,
      kind: file.type.startsWith("video/") ? "video" : "image",
      name: file.name,
    }));

    // 1) 사진·동영상을 먼저 저장합니다.
    if (items.length > 0) {
      try {
        await saveMediaFiles(items);
      } catch {
        setSaving(false);
        alert(
          "사진·동영상을 저장하지 못했습니다. 파일이 너무 크거나 저장 공간이 부족할 수 있습니다.",
        );
        return; // 실패하면 입력한 내용을 지우지 않습니다.
      }
    }

    // 2) 글자 기록을 목록 맨 위에 붙여서 저장합니다.
    const newActivity: SavedActivity = {
      id,
      title: title.trim(),
      memo: memo.trim(),
      category,
      date: today(),
      media,
    };
    const ok = saveActivities([newActivity, ...activities]);
    setSaving(false);
    if (!ok) {
      alert("기록을 저장하지 못했습니다. 브라우저 설정을 확인해 주세요.");
      return; // 저장에 실패하면 입력한 내용을 지우지 않습니다.
    }

    // 입력 칸을 비웁니다.
    setTitle("");
    setMemo("");
    setCategory("");
    setFiles([]);
    if (fileInput.current) fileInput.current.value = "";
  }

  return (
    <main className={`mx-auto w-full max-w-xl px-4 py-10 ${textMain}`}>
      <BackgroundLayer background={background} />

      <header>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold tracking-tight">{siteTitle}</h1>
          {todayKey && (
            <button
              type="button"
              onClick={() => setCalendarOpen(!calendarOpen)}
              aria-expanded={calendarOpen}
              className="rounded-full border border-stone-300 bg-white px-3 py-1 text-sm text-stone-600 hover:bg-stone-100"
            >
              {prettyDate(todayKey)} {calendarOpen ? "▲" : "▼"}
            </button>
          )}
          <button
            type="button"
            onClick={() => setBackgroundOpen(!backgroundOpen)}
            aria-expanded={backgroundOpen}
            className="rounded-full border border-stone-300 bg-white px-3 py-1 text-sm text-stone-600 hover:bg-stone-100"
          >
            배경 {backgroundOpen ? "▲" : "▼"}
          </button>
        </div>
        <p className={`mt-2 ${textSub}`}>{siteDescription}</p>

        {backgroundOpen && <BackgroundPanel background={background} />}

        {calendarOpen && todayKey && (
          <Calendar
            todayKey={todayKey}
            recordDates={recordDates}
            selected={selectedDate}
            onSelect={handleSelectDate}
          />
        )}
      </header>

      <section className="mt-8">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">새 기록</h2>
          <button
            type="button"
            onClick={() => setShowForm(!showForm)}
            aria-expanded={showForm}
            className="shrink-0 rounded-full border border-stone-300 bg-white px-3 py-1 text-sm text-stone-600 hover:bg-stone-100"
          >
            {showForm ? "숨기기 ▲" : "추가 ▼"}
          </button>
        </div>

        {showForm && (
        <form
          onSubmit={handleSubmit}
          className="mt-4 space-y-3 rounded-xl border border-stone-200 bg-white p-4 text-stone-900"
        >
          <div>
            <label htmlFor="category" className="text-sm font-medium">
              분류
            </label>
            <select
              id="category"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              required
              className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2"
            >
              <option value="" disabled>
                분류를 고르세요
              </option>
              {categories.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="title" className="text-sm font-medium">
              핵심 문장
            </label>
            <input
              id="title"
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="예: 꿀잠"
              required
              className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2"
            />
          </div>

          <div>
            <label htmlFor="memo" className="text-sm font-medium">
              한 줄 설명
            </label>
            <input
              id="memo"
              type="text"
              value={memo}
              onChange={(event) => setMemo(event.target.value)}
              placeholder="예: 알람 없이 푹 자고 개운하게 일어났다."
              required
              className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2"
            />
          </div>

          <div>
            <label htmlFor="media" className="text-sm font-medium">
              사진·동영상 <span className="text-stone-500">(선택)</span>
            </label>
            <input
              id="media"
              ref={fileInput}
              type="file"
              accept="image/*,video/*"
              multiple
              onChange={(event) =>
                setFiles(Array.from(event.target.files ?? []))
              }
              className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm text-stone-600 file:mr-3 file:rounded-md file:border-0 file:bg-teal-50 file:px-3 file:py-1 file:font-medium file:text-teal-800"
            />
            {files.length > 0 && (
              <p className="mt-1 text-sm text-stone-600">
                {files.map((file) => file.name).join(", ")}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-md bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800 disabled:opacity-60"
          >
            {saving ? "저장하는 중…" : "기록 추가"}
          </button>
        </form>
        )}
      </section>

      <section ref={listSection} className="mt-8 scroll-mt-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">
            {selectedDate ? `${prettyDate(selectedDate)} 기록` : "최근 기록"}
          </h2>
          <div className="flex shrink-0 gap-2">
            {selectedDate && showList && (
              <button
                type="button"
                onClick={() => setSelectedDate(null)}
                className="rounded-full border border-stone-300 bg-white px-3 py-1 text-sm text-stone-600 hover:bg-stone-100"
              >
                전체 보기
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowList(!showList)}
              aria-expanded={showList}
              className="rounded-full border border-stone-300 bg-white px-3 py-1 text-sm text-stone-600 hover:bg-stone-100"
            >
              {showList ? "숨기기 ▲" : "보기 ▼"}
            </button>
          </div>
        </div>

        {showList && (
        <>
        {activities.length === 0 && (
          <p className={`mt-4 ${textSub}`}>
            아직 기록이 없습니다. 위에서 첫 기록을 추가해 보세요.
          </p>
        )}

        {activities.length > 0 && shownActivities.length === 0 && (
          <p className={`mt-4 ${textSub}`}>이 날에는 기록이 없습니다.</p>
        )}

        <ul className="mt-4 space-y-3">
          {shownActivities.map((activity) => {
            const media = activity.media ?? [];
            const hasMedia = media.length > 0;
            const isOpen = openId === activity.id;

            const content = (
              // 왼쪽에는 글자, 오른쪽에는 미리보기
              <div className="flex gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm text-stone-600">
                    <span className="rounded-md bg-teal-50 px-2 py-0.5 font-medium text-teal-800">
                      {activity.category}
                    </span>
                    <time dateTime={activity.date}>{activity.date}</time>
                    {hasMedia && (
                      <span className="ml-auto">
                        {mediaSummary(media)} {isOpen ? "▲ 접기" : "▼ 보기"}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-2 font-semibold">{activity.title}</h3>
                  <p className="mt-1 text-stone-600">{activity.memo}</p>
                </div>
                {/* 접혀 있을 때는 작은 미리보기를 보여 줍니다. 누르면 크게 펼쳐집니다. */}
                {hasMedia && !isOpen && <MediaPreview media={media} />}
              </div>
            );

            // 수정 중인 기록은 수정 칸으로 바꿔서 보여 줍니다.
            if (editingId === activity.id) {
              return (
                <li
                  key={activity.id}
                  className="rounded-xl border border-stone-200 bg-white p-4 text-stone-900"
                >
                  <form
                    onSubmit={(event) => handleEditSave(event, activity.id)}
                    className="space-y-3"
                  >
                    <div>
                      <label
                        htmlFor={`edit-category-${activity.id}`}
                        className="text-sm font-medium"
                      >
                        분류
                      </label>
                      <select
                        id={`edit-category-${activity.id}`}
                        value={draft.category}
                        onChange={(event) =>
                          setDraft({ ...draft, category: event.target.value })
                        }
                        required
                        className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2"
                      >
                        {/* 예전 분류가 지금 목록에 없으면 그것도 고를 수 있게 넣어 둡니다. */}
                        {!categories.includes(activity.category) && (
                          <option value={activity.category}>
                            {activity.category}
                          </option>
                        )}
                        {categories.map((item) => (
                          <option key={item} value={item}>
                            {item}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor={`edit-title-${activity.id}`}
                        className="text-sm font-medium"
                      >
                        핵심 문장
                      </label>
                      <input
                        id={`edit-title-${activity.id}`}
                        type="text"
                        value={draft.title}
                        onChange={(event) =>
                          setDraft({ ...draft, title: event.target.value })
                        }
                        required
                        className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`edit-memo-${activity.id}`}
                        className="text-sm font-medium"
                      >
                        한 줄 설명
                      </label>
                      <input
                        id={`edit-memo-${activity.id}`}
                        type="text"
                        value={draft.memo}
                        onChange={(event) =>
                          setDraft({ ...draft, memo: event.target.value })
                        }
                        required
                        className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2"
                      />
                    </div>

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-md border border-stone-300 px-4 py-2 text-sm hover:bg-stone-100"
                      >
                        취소
                      </button>
                      <button
                        type="submit"
                        className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
                      >
                        저장
                      </button>
                    </div>
                  </form>
                </li>
              );
            }

            return (
              <li
                key={activity.id}
                className="rounded-xl border border-stone-200 bg-white p-4 text-stone-900"
              >
                {hasMedia ? (
                  // 사진·동영상이 있는 기록은 눌러서 펼치거나 접을 수 있습니다.
                  <button
                    type="button"
                    onClick={() => setOpenId(isOpen ? null : activity.id)}
                    aria-expanded={isOpen}
                    className="block w-full text-left"
                  >
                    {content}
                  </button>
                ) : (
                  content
                )}
                {isOpen && <MediaViewer media={media} />}
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleDelete(activity)}
                    aria-label={`'${activity.title}' 기록 삭제`}
                    className="rounded-md px-2 py-1 text-sm text-red-700 hover:bg-red-50"
                  >
                    삭제
                  </button>
                  <button
                    type="button"
                    onClick={() => handleEditStart(activity)}
                    aria-label={`'${activity.title}' 기록 수정`}
                    className="rounded-md px-2 py-1 text-sm text-teal-800 hover:bg-teal-50"
                  >
                    수정
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        </>
        )}
      </section>

      <p className={`mt-8 text-sm ${textSub}`}>
        기록은 추가하는 순간 이 브라우저에 자동으로 저장됩니다. 다른 컴퓨터나
        다른 브라우저에서는 보이지 않습니다.
      </p>
    </main>
  );
}
