// Localised copy tables and map-label helpers for the 3D destination picker.
import type { Lang } from '../data/bodies';

export const WORDS = {
  en: { studioTitle: 'Choose a destination', studioReady: 'Ready for departure', none: 'Point 👆 at a destination', holding: 'Keep holding 👍…', release: 'Lower your thumb while keeping your hand visible, then show 👍 again.', selected: 'selected', loading: 'loading',
    gesture: '👆 point to choose · 👍 hold to confirm · or tap', keyboard: 'Tab to a destination or Confirm · Enter',
    all: 'All destinations', back: '← Back to spaceport', backBase: '← Back to base', open: '🪐 Choose a destination',
    scanHint: '☝️ Point to scan · ✊ Hold to lock', fistHold: 'Keep holding ✊…', fistRelease: 'Open your hand', departHint: '👍 Hold to launch · ✋ Wave to go back',
    step: 'Step {n} of 3', selectedLabel: 'Selected —', confirmDest: '✊ Confirm destination', change: '← Change destination',
    confirmed: '✓ Destination confirmed', led: 'Thank you for travelling with us.', from: 'From', to: 'To',
    release3: 'Release 👍, then hold again to launch', hint3: '👍 hold to launch · or tap', keyboard3: 'Tab to Launch · Enter',
    refused: 'This destination can’t be confirmed right now.', view: 'View journey —', saved: 'Saved destination —',
    savedNote: 'Confirm this destination again before launch.',
    map: 'Surface map', mapGenerated: 'Colour illustration', details: 'Details', see: 'What you’ll see', close: 'Close',
    paused: 'While you view the details, hand selection and confirmation are paused.' },
  ja: { studioTitle: '行き先を選ぶ', studioReady: '出発準備', none: '👆 で行き先を指してください', holding: '👍 をそのままキープ…', release: '手をカメラに映したまま親指を下ろし、もう一度👍を見せてください。', selected: '選択中', loading: '読み込み中',
    gesture: '👆 で選択 · 👍 キープで確認 · タップも可', keyboard: 'Tab で行き先か確認へ · Enter',
    all: 'すべての行き先', back: '← 宇宙港に戻る', backBase: '← 基地に戻る', open: '🪐 行き先を選ぶ',
    scanHint: '☝️ 指さしでスキャン · ✊ 握って確定', fistHold: '✊ そのままキープ…', fistRelease: '手を開いてください', departHint: '👍 キープで出発 · ✋ 手を振って戻る',
    step: 'ステップ {n}/3', selectedLabel: '選択中 —', confirmDest: '✊ 行き先を確定', change: '← 行き先を選び直す',
    confirmed: '✓ 行き先が確定しました', led: 'ご利用ありがとうございます。', from: '出発', to: '到着',
    release3: '👍 を一度戻してから、もう一度キープで打ち上げ', hint3: '👍 キープで打ち上げ・タップも可', keyboard3: 'Tab で打ち上げへ · Enter',
    refused: '今はこの行き先を確定できません。', view: '旅程を確認 —', saved: '保存された行き先 —',
    savedNote: '出発前に行き先をもう一度確認してください。',
    map: '表面マップ', mapGenerated: '色による表現', details: '詳細', see: '見どころ', close: '閉じる',
    paused: '詳細を見ている間、ハンドでの選択と確定は一時停止します。' },
  my: { studioTitle: 'သွားမည့်နေရာ ရွေးရန်', studioReady: 'ထွက်ခွာရန် အသင့်', none: '👆 ဖြင့် သွားမည့်နေရာကို ညွှန်ပါ', holding: '👍 ဆက်ကိုင်ထားပါ…', release: 'လက်ကို ကင်မရာမြင်ကွင်းထဲမှာထားပြီး လက်မကို အရင်ချပါ။ ပြီးမှ 👍 ပြန်ပြပါ။', selected: 'ရွေးထားပါတယ်', loading: 'ပုံ ဖွင့်နေသည်',
    gesture: '👆 ညွှန်ပြီး ရွေးပါ · 👍 ကိုင်ထားပြီး အတည်ပြုပါ · နှိပ်လည်း ရပါတယ်', keyboard: 'Tab ဖြင့် နေရာ သို့မဟုတ် အတည်ပြုခလုတ် · Enter',
    all: 'နေရာအားလုံး', back: '← အာကာသဆိပ်ကမ်းသို့ ပြန်ရန်', backBase: '← စခန်းသို့ ပြန်ရန်', open: '🪐 သွားမည့်နေရာ ရွေးရန်',
    scanHint: '☝️ ထိုးပြပြီး ✊ လက်သီးဆုပ်ပါ', fistHold: '✊ ဆက်ဆုပ်ထားပါ…', fistRelease: 'လက်ဖြန့်ပါ', departHint: '👍 ထွက်ရန် · ✋ ပြန်ရွေးရန် လက်ဝှေ့ပါ',
    step: 'အဆင့် {n}/၃', selectedLabel: 'ရွေးထားသည့်နေရာ —', confirmDest: '✊ အတည်ပြုရန်', change: '← သွားမည့်နေရာ ပြန်ရွေးရန်',
    confirmed: '✓ သွားမည့်နေရာ အတည်ပြုပြီးပါပြီ', led: 'အသုံးပြုသည့်အတွက် ကျေးဇူးတင်ပါတယ်။', from: 'ထွက်ခွာရာ', to: 'သွားမည့်နေရာ',
    release3: '👍 ကို အရင်ဖြုတ်ပါ။ ပြန်ပြပြီး လွှတ်တင်နိုင်ပါတယ်။', hint3: '👍 ကိုင်ထားပြီး လွှတ်တင်ပါ · နှိပ်လည်း ရပါတယ်', keyboard3: 'Tab ဖြင့် လွှတ်တင်ရန်ခလုတ် · Enter',
    refused: 'ဒီနေရာကို အခု အတည်ပြုလို့ မရသေးပါ။', view: 'ခရီးစဉ်ကြည့်ရန် —', saved: 'သိမ်းထားသည့်နေရာ —',
    savedNote: 'လွှတ်တင်မီ သွားမည့်နေရာကို ထပ်မံအတည်ပြုပါ။',
    map: 'မျက်နှာပြင်မြေပုံ', mapGenerated: 'အရောင်ဖြင့် သရုပ်ဖော်ပုံ', details: 'အသေးစိတ်', see: 'ဘာတွေမြင်ရမလဲ', close: 'ပိတ်ရန်',
    paused: 'အသေးစိတ်ကြည့်နေစဉ် လက်ဟန်ဖြင့် ရွေးချယ်ခြင်းနှင့် အတည်ပြုခြင်းကို ခဏရပ်ထားပါသည်။' },
} satisfies Record<Lang, Record<string, string>>;
export const DOCK_WORDS = {
  en: { browse: 'Choose a world', chooseHelp: 'Select a planet or moon below to explore its destination.', confirm: 'Confirm destination', plan: 'Plan a trip', explore: 'Back to exploring', expand: 'Show details', collapse: 'Hide details', manual: 'Select a world below · Drag to orbit', close: '← Spaceport', inspect: 'View site up close', orbit: '← Back to orbit', hand: '👆 Hold to select · ✋ Move to orbit · 🤏 Move to zoom' },
  my: { browse: 'ဂြိုဟ် သို့မဟုတ် လ ရွေးပါ', chooseHelp: 'သွားကြည့်မယ့်နေရာကို အောက်ကတန်းမှာ ရွေးပါ။', confirm: 'ခရီးဆုံးနေရာ အတည်ပြုရန်', plan: 'ခရီးစဉ် စီစဉ်ရန်', explore: '← ပြန်လည်စူးစမ်းရန်', expand: 'အသေးစိတ်ပြရန်', collapse: 'အသေးစိတ်ပိတ်ရန်', manual: 'အောက်က ဂြိုဟ်ကို ရွေးပါ · ဆွဲပြီး လှည့်ပါ', close: '← စခန်းသို့', inspect: 'နေရာကို အနီးကပ်ကြည့်ရန်', orbit: '← ဂြိုဟ်မြင်ကွင်းသို့ ပြန်ရန်', hand: '👆 ညွှန်ထားပြီး ရွေးပါ · ✋ လက်ရွှေ့ပြီး လှည့်ပါ · 🤏 အနီးအဝေး ချိန်ပါ' },
  ja: { browse: '惑星・衛星を選択', chooseHelp: '下の一覧から探索する天体を選んでください。', confirm: '行き先を確定', plan: '旅程を計画', explore: '探索に戻る', expand: '詳細を表示', collapse: '詳細を閉じる', manual: '下から天体を選択 · ドラッグで旋回', close: '← 基地へ', inspect: '地点を拡大', orbit: '← 軌道から見る', hand: '👆 指して選択 · ✋ 手を動かして旋回 · 🤏 ズーム' },
} satisfies Record<Lang, Record<string, string>>;
export const PORT_WORDS = {
  en: { group: 'Explorer view', worlds: 'Worlds', spaceport: 'Tanegashima Spaceport' },
  my: { group: 'မြင်ကွင်း ရွေးရန်', worlds: 'ဂြိုဟ်များ', spaceport: 'Tanegashima စခန်း' },
  ja: { group: '表示の切り替え', worlds: '惑星・衛星', spaceport: '種子島宇宙港' },
} satisfies Record<Lang, Record<string, string>>;
export const myDigits = (s: string) => s.replace(/\d/g, (d) => '၀၁၂၃၄၅၆၇၈၉'[Number(d)]);

/**
 * Where a shipped colour map comes from, by the file actually shown (public/textures/LICENSE.txt): the USGS global
 * mosaics made from NASA mission data. Every other map (Solar System Scope's) is described neutrally.
 */
const MISSION_MOSAICS = new Set(['io.jpg', 'europa.jpg', 'ganymede.jpg', 'callisto.jpg', 'titan.jpg', 'pluto.jpg']);
export type MapKind = 'mission' | 'illustration' | 'generated';
export const mapKind = (file: string | undefined, fellBack: boolean): MapKind => fellBack || !file ? 'generated' : MISSION_MOSAICS.has(file) ? 'mission' : 'illustration';
/** The thumbnail's accessible name: what the image is (never a photo of the base). */
export const MAP_ALT: Record<Lang, (body: string, kind: MapKind) => string> = {
  en: (b, k) => k === 'mission' ? `${b} surface map: a mosaic made from spacecraft data (colours approximate), not a photo of the base`
    : k === 'illustration' ? `${b} surface illustration, not a photo of the base` : `${b}: a colour illustration (its surface map is unavailable), not a photo of the base`,
  ja: (b, k) => k === 'mission' ? `${b}の表面マップ：探査機のデータから作ったモザイク（色は近似）。基地の写真ではありません`
    : k === 'illustration' ? `${b}の表面の図。基地の写真ではありません` : `${b}：色による表現（表面マップを読み込めません）。基地の写真ではありません`,
  my: (b, k) => k === 'mission' ? `${b} ရဲ့ မျက်နှာပြင်မြေပုံ — အာကာသယာဉ် ဒေတာကနေ ပြုလုပ်ထားတဲ့ ပုံ (အရောင် ခန့်မှန်း)၊ စခန်းဓာတ်ပုံ မဟုတ်ပါ`
    : k === 'illustration' ? `${b} — ဂြိုလ်မျက်နှာပြင် သရုပ်ဖော်ပုံ — စခန်းဓာတ်ပုံ မဟုတ်ပါ` : `${b} — အရောင်ဖြင့် သရုပ်ဖော်ပုံ (မျက်နှာပြင်မြေပုံ မရပါ)၊ စခန်းဓာတ်ပုံ မဟုတ်ပါ`,
};

/** Thumbnail caption when a body’s shipped surface map is shown (never a photo of the base). */
export const THUMB_CAPTION: Record<Lang, string> = { en: 'Surface illustration · not a photo of the base', ja: '表面のイメージ · 基地の写真ではありません', my: 'မျက်နှာပြင် သရုပ်ဖော်ပုံ · စခန်းဓာတ်ပုံ မဟုတ်ပါ' } as const;
