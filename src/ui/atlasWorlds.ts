import { BODIES, type Lang } from '../data/bodies';

type Copy = Record<Lang, string>;
interface World {
  id: string;
  base: string | null;
  name: Copy;
  description: Copy;
  diameter: string;
  au: string;
}

// Keep labels and measurements in sync with the science cards. For the Moon,
// orbitAU is the mean distance of its parent planet from the Sun.
function world(id: string, base: string | null, en: string, ja: string, my: string): World {
  const body = BODIES.find(b => b.id === id)!;
  return {
    id, base, name: body.name, description: { en, ja, my },
    diameter: body.facts.diameterKm.toLocaleString('en-US'),
    au: body.orbitAU.toFixed(2),
  };
}

// The outer giants route to their moons. Null entries are for inspection only.
export const worlds: readonly World[] = [
  world('mercury', null, 'A year lasts just 88 Earth days.', '公転周期は地球のわずか88日。', 'တစ်နှစ်မှာ ကမ္ဘာရက် ၈၈ ရက်ပဲ ရှိပါတယ်။'),
  world('venus', null, 'The hottest planet in our solar system.', '太陽系で最も熱い惑星。', 'နေအဖွဲ့အစည်းမှာ အပူဆုံးဂြိုဟ်ပါ။'),
  world('earth', 'cape', 'Oceans cover about 71% of Earth.', '表面の約71%は海。', 'မျက်နှာပြင် ၇၁% ခန့်ကို သမုဒ္ဒရာတွေ ဖုံးထားပါတယ်။'),
  world('moon', 'tranquility', 'The same side always faces Earth.', 'いつも同じ面を地球に向けます。', 'ကမ္ဘာဘက်ကို အမြဲတမ်း တစ်ဖက်တည်း လှည့်ထားပါတယ်။'),
  world('mars', 'jezero', 'Home to the giant volcano Olympus Mons.', '巨大な火山、オリンポス山があります。', 'အိုလံပတ်စ် မီးတောင်ကြီး ရှိပါတယ်။'),
  world('jupiter', 'conamara', 'The Great Red Spot is a vast storm.', '大赤斑の正体は巨大な嵐。', 'အနီကွက်ကြီးဟာ မုန်တိုင်းကြီးတစ်ခုပါ။'),
  world('saturn', 'kraken', 'Saturn is less dense than water.', '平均密度は水よりも小さい。', 'ပျမ်းမျှသိပ်သည်းဆက ရေထက် နည်းပါတယ်။'),
  world('uranus', null, 'Uranus spins on its side.', '横倒しの姿勢で自転します。', 'ဘေးစောင်းလျက် လည်ပတ်ပါတယ်။'),
  world('neptune', null, 'Winds race past 2,000 km/h.', '風速は時速2,000kmを超えます。', 'လေတိုက်နှုန်း တစ်နာရီ ကီလိုမီတာ ၂,၀၀၀ ကျော်ပါတယ်။'),
];
