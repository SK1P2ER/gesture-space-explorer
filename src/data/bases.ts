import type { Lang } from './bodies';

// Space bases (v2.0). Fictional stations at real places: each sits at a real
// latitude/longitude on its body (east-positive longitude, like the texture
// maps), next to something worth visiting.

export type BaseTheme = 'launch' | 'crater' | 'dome' | 'ice' | 'shore';

export interface Base {
  id: string;
  /** The planet or moon it stands on. */
  body: string;
  /** Degrees; longitude east-positive, as on the texture maps. */
  lat: number;
  lon: number;
  theme: BaseTheme;
  name: Record<Lang, string>;
  blurb: Record<Lang, string>;
}

export const BASES: Base[] = [
  {
    // Stable save/route key: this Earth port moved from Cape Canaveral to Japan.
    id: 'cape',
    body: 'earth',
    // Fictional port near Tanegashima Space Center, rounded from the real site.
    lat: 30.4,
    lon: 131.0,
    theme: 'launch',
    name: { en: 'Tanegashima Spaceport', my: 'Tanegashima အာကာသဆိပ်ကမ်း', ja: '種子島宇宙港' },
    blurb: {
      en: 'Start your journey at a fictional spaceport on Japan’s Pacific coast, near the real Tanegashima Space Center in Kagoshima.',
      my: 'ခရီးစဉ်ကို ဂျပန်နိုင်ငံ Tanegashima ကျွန်းရဲ့ ပစိဖိတ်ကမ်းခြေက စိတ်ကူးယဉ် အာကာသဆိပ်ကမ်းမှာ စတင်ပါ။ Kagoshima ရှိ တကယ့် Tanegashima အာကာသစင်တာအနီးမှာပါ။',
      ja: '日本の太平洋に面した種子島から出発する、架空の宇宙港です。鹿児島県の実在する種子島宇宙センターの近くにあります。',
    },
  },
  {
    id: 'tranquility',
    body: 'moon',
    lat: 0.67,
    lon: 23.47,
    theme: 'crater',
    name: { en: 'Tranquility Base', my: 'Tranquility စခန်း', ja: '静かの基地' },
    blurb: {
      en: 'An observation deck and linked habitats stand near the 1969 Apollo 11 landing site. Visit the deck to see Earth above the lunar plain.',
      my: '၁၉၆၉ ခုနှစ် Apollo 11 ဆင်းသက်ခဲ့တဲ့ နေရာအနီးမှာ ရှုခင်းကြည့်စင်နဲ့ ဆက်သွယ်ထားတဲ့ နေထိုင်ခန်းတွေ ရှိပါတယ်။ ကြည့်စင်ကနေ လမျက်နှာပြင်အထက်က ကမ္ဘာကို ကြည့်နိုင်ပါတယ်။',
      ja: '1969年のアポロ11号着陸地点の近くに、展望デッキと連結された居住棟があります。デッキから月面の上に浮かぶ地球を眺められます。',
    },
  },
  {
    id: 'jezero',
    body: 'mars',
    lat: 18.4,
    lon: 77.6,
    theme: 'dome',
    name: { en: 'Jezero Dome', my: 'Jezero အမိုးခုံး', ja: 'ジェゼロ・ドーム' },
    blurb: {
      en: 'Linked pressurized habitats and a greenhouse stand on the ancient delta explored by Perseverance. A marked path connects the habitats to the rover garage.',
      my: 'Perseverance စူးစမ်းခဲ့တဲ့ မြစ်ဝကျွန်းပေါ်ဟောင်းမှာ လေဖိအားထိန်း နေထိုင်ခန်းတွေနဲ့ အပင်စိုက်ခန်း ရှိပါတယ်။ လမ်းအမှတ်အသားတွေက နေထိုင်ခန်းနဲ့ စူးစမ်းယာဉ်ရုံကို ဆက်ပေးထားပါတယ်။',
      ja: 'パーサヴィアランスが探査した古い三角州に、連結された与圧居住棟と温室があります。案内標識のある通路が居住棟とローバー車庫を結びます。',
    },
  },
  {
    id: 'conamara',
    body: 'europa',
    lat: 9.7,
    lon: 86,
    theme: 'ice',
    name: { en: 'Conamara Ice Station', my: 'Conamara ရေခဲစခန်း', ja: 'コナマラ氷上ステーション' },
    blurb: {
      en: 'At Conamara Chaos, a drilling gantry lowers instruments into the ice. Sealed corridors connect the drill to the crew habitats, beside a separate rover service yard.',
      my: 'Conamara Chaos မှာ တူးဖော်ရေးစင်က တိုင်းတာကိရိယာတွေကို ရေခဲထဲ ချပါတယ်။ လေလုံစင်္ကြံက တူးဖော်ရေးစင်နဲ့ နေထိုင်ခန်းတွေကို ဆက်ထားပြီး စူးစမ်းယာဉ်ဝင်းက သီးသန့်ရှိပါတယ်။',
      ja: 'コナマラ・カオスでは掘削やぐらが観測機器を氷の中へ降ろします。気密通路が掘削区画と居住棟を結び、ローバーの整備区画は別にあります。',
    },
  },
  {
    id: 'kraken',
    body: 'titan',
    lat: 68,
    lon: 50,
    theme: 'shore',
    name: { en: 'Kraken Shore', my: 'Kraken ကမ်းခြေ', ja: 'クラーケン海岸基地' },
    blurb: {
      en: 'A raised terminal serves crews surveying the coast of Kraken Mare. The sheltered entrance and marked approach stay visible under Titan’s amber haze.',
      my: 'Kraken Mare ကမ်းရိုးတန်းကို လေ့လာတဲ့အဖွဲ့တွေက မြှင့်တင်ထားတဲ့ terminal ကို သုံးပါတယ်။ Titan ရဲ့ ပယင်းရောင် မြူထဲမှာ အမိုးပါတဲ့ ဝင်ပေါက်နဲ့ လမ်းအမှတ်အသားတွေကို မြင်နိုင်ပါတယ်။',
      ja: '高床式のターミナルがクラーケン海沿岸を調査する乗員を迎えます。タイタンの琥珀色のもやの中でも、屋根付きの入口と誘導標識が目印になります。',
    },
  },
];

export const baseOn = (bodyId: string) => BASES.find((b) => b.body === bodyId) ?? null;
export const baseById = (id: string) => BASES.find((b) => b.id === id)!;

/**
 * A point on the unit sphere for a latitude/longitude, in the body mesh's own
 * frame: the sphere's texture puts longitude 0 at +x (u = 0.5), east toward
 * +z… matching three's SphereGeometry, and north at +y.
 */
export function surfacePoint(latDeg: number, lonDeg: number): [number, number, number] {
  const lat = (latDeg * Math.PI) / 180;
  const phi = 2 * Math.PI * (0.5 + lonDeg / 360);
  return [-Math.cos(phi) * Math.cos(lat), Math.sin(lat), Math.sin(phi) * Math.cos(lat)];
}

/** Where on the texture map a latitude/longitude is (u, v; v = 0 at the north pole). */
export const mapUv = (latDeg: number, lonDeg: number): [number, number] => [(((0.5 + lonDeg / 360) % 1) + 1) % 1, 0.5 - latDeg / 180];
