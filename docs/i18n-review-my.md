# Burmese strings (v1.2 – v2.2)

**Status: reviewed by a native speaker on 2026-10-24 — all strings confirmed correct, no changes needed.** New strings added after v2.2 go below and need a new review.

Every Burmese (my) string added or changed since v1.1.1, for a native speaker to check. They were written by Claude, not a native speaker.

**How to review:** correct the Burmese column in place (or add a note after it). Keep anything in `{braces}` exactly as it is: the app fills in a name, number or date there. Keys are where the string lives (`src/ui/i18n.ts` for UI strings, `src/data/bodies.ts` for planet and moon text).

**On purpose, and worth a second opinion:**

- Technical terms stay in English (Hand tracking, texture, Watermark, public domain, data, kg), as Burmese software UIs often do. Say if any of these read better in Burmese.
- Numbers are written with Myanmar digits by the app (၂၆.၄ kg, ၂၀၂၆), not in these strings, except where a number is part of the text itself.
- Dates in Burmese use the format `၂၀၂၆ အောက် ၂၃` (year, short month, day) and 24-hour time `၁၄:၀၅`, following CLDR's Burmese data. Month names are in the last table.

## UI strings (64)

| Key | English | Burmese | Since |
|---|---|---|---|
| `help` | ← → switch · ↑ ↓ zoom · drag rotate · Enter select · Space pause · [ ] speed · B reverse · N now · M moons · P photo · G weight · L language · D debug | ← → ဂြိုဟ်ပြောင်း · ↑ ↓ zoom · drag လှည့် · Enter ရွေး · Space ရပ် · [ ] အမြန်နှုန်း · B နောက်ပြန် · N ယခု · M လများ · P ဓာတ်ပုံ · G ကိုယ်အလေးချိန် · L ဘာသာ · D debug | changed in 1.3 |
| `credits.hand` | Hand tracking | Hand tracking | new in 1.3 |
| `credits.graphics` | 3D graphics | 3D ဂရပ်ဖစ် | new in 1.3 |
| `credits.planetTextures` | Planet textures and the Moon | ဂြိုဟ်တွေနဲ့ လ ရဲ့ texture | new in 1.3 |
| `credits.moonTextures` | Io, Europa, Ganymede, Callisto, Titan and Pluto | အိုင်အို၊ ယူရိုပါ၊ ဂန်နီမိဒ်၊ ကယ်လစ်စတို၊ တိုက်တန်နဲ့ ပလူတို | new in 1.3 |
| `credits.sky` | The Milky Way and the stars | နဂါးငွေ့တန်းနဲ့ ကြယ်တွေ | new in 1.3 |
| `credits.positions` | Orbits, positions and rotation | ပတ်လမ်း၊ တည်နေရာနဲ့ လည်ပတ်မှု | new in 1.3 |
| `credits.facts` | Facts and surface gravity | အချက်အလက်နဲ့ မျက်နှာပြင် ဆွဲအား | new in 1.3 |
| `credits.resized` | resized and converted | အရွယ်အစားပြောင်းပြီး ပုံစံပြောင်းထားပါတယ် | new in 1.3 |
| `credits.publicDomain` | public domain | public domain | new in 1.3 |
| `credits.data` | published data | ထုတ်ပြန်ထားတဲ့ data | new in 1.3 |
| `credits.privacy` | Hand tracking runs on this device. No video is uploaded or stored. | Hand tracking ကို ဒီစက်ပေါ်မှာပဲ လုပ်ပါတယ်။ ဗီဒီယိုကို upload မလုပ်သလို မသိမ်းလည်း မသိမ်းပါဘူး။ | new in 1.3 |
| `on` | On | ဖွင့် | new in 1.2 |
| `off` | Off | ပိတ် | new in 1.2 |
| `photo` | Photo | ဓာတ်ပုံ | new in 1.2 |
| `solarSystem` | Solar System | နေအဖွဲ့အစည်း | new in 1.2 |
| `watermark` | Watermark | Watermark | new in 1.2 |
| `photoSaved` | 📸 Photo saved | 📸 ဓာတ်ပုံ သိမ်းပြီးပါပြီ | new in 1.2 |
| `photoReady` | 📸 Photo ready | 📸 ဓာတ်ပုံ ရပါပြီ | new in 1.2 |
| `share` | Share | မျှဝေရန် | new in 1.2 |
| `now` | Now | ယခု | new in 1.2 |
| `realTime` | 1× (real time) | ၁× (အချိန်အမှန်) | new in 1.2 |
| `timeSpeed` | Time speed | အချိန်အမြန်နှုန်း | new in 1.2 |
| `pauseTime` | Pause | ရပ်ရန် | new in 1.2 |
| `resumeTime` | Resume | ပြန်စရန် | new in 1.2 |
| `timeLimit` | That’s the edge of the supported dates (1000–3000) | ထောက်ပံ့ထားတဲ့ ရက်စွဲ (၁၀၀၀–၃၀၀၀) ရဲ့ အစွန်းကို ရောက်ပါပြီ | new in 1.2 |
| `unit.second.one` | {n} second/s | {n} စက္ကန့်/စက္ကန့် | new in 1.2 |
| `unit.second.other` | {n} seconds/s | {n} စက္ကန့်/စက္ကန့် | new in 1.2 |
| `unit.minute.one` | {n} minute/s | {n} မိနစ်/စက္ကန့် | new in 1.2 |
| `unit.minute.other` | {n} minutes/s | {n} မိနစ်/စက္ကန့် | new in 1.2 |
| `unit.hour.one` | {n} hour/s | {n} နာရီ/စက္ကန့် | new in 1.2 |
| `unit.hour.other` | {n} hours/s | {n} နာရီ/စက္ကန့် | new in 1.2 |
| `unit.day.one` | {n} day/s | {n} ရက်/စက္ကန့် | new in 1.2 |
| `unit.day.other` | {n} days/s | {n} ရက်/စက္ကန့် | new in 1.2 |
| `unit.week.one` | {n} week/s | {n} ပတ်/စက္ကန့် | new in 1.2 |
| `unit.week.other` | {n} weeks/s | {n} ပတ်/စက္ကန့် | new in 1.2 |
| `unit.month.one` | {n} month/s | {n} လ/စက္ကန့် | new in 1.2 |
| `unit.month.other` | {n} months/s | {n} လ/စက္ကန့် | new in 1.2 |
| `unit.year.one` | {n} year/s | {n} နှစ်/စက္ကန့် | new in 1.2 |
| `unit.year.other` | {n} years/s | {n} နှစ်/စက္ကန့် | new in 1.2 |
| `save` | Save | သိမ်းရန် | new in 1.2 |
| `weightButton` | Weight | ကိုယ်အလေးချိန် | new in 1.2 |
| `weightTitle` | Your weight on other worlds | တခြားကမ္ဘာတွေပေါ်မှာ သင့်ကိုယ်အလေးချိန် | new in 1.2 |
| `weightInput` | Your weight on Earth | ကမ္ဘာပေါ်မှာ သင့်ကိုယ်အလေးချိန် | new in 1.2 |
| `weightInvalid` | Enter a number from 1 to 500 | ၁ မှ ၅၀၀ အထိ ဂဏန်း ထည့်ပါ | new in 1.2 |
| `weightHint` | What a bathroom scale would read there. The gas giants have no surface, so theirs is at the cloud tops. Saved only in this browser. | အဲဒီမှာ ကိုယ်အလေးချိန်စက်က ပြမယ့် တန်ဖိုးပါ။ ဓာတ်ငွေ့ဂြိုဟ်ကြီးတွေမှာ မြေပြင် မရှိလို့ တိမ်ထိပ်မှာ တွက်ထားပါတယ်။ ဒီ browser ထဲမှာပဲ သိမ်းထားပါတယ်။ | new in 1.2 |
| `close` | Close | ပိတ်ရန် | new in 1.2 |
| `sheet.toggle` | Show or hide details | အသေးစိတ်ကို ပြရန် သို့မဟုတ် ဝှက်ရန် | new in 1.3 |
| `yourWeight` | Your weight | သင့်ကိုယ်အလေးချိန် | new in 1.2 |
| `enterWeight` | Enter yours | ထည့်ရန် | new in 1.2 |
| `lightFromSun` | Sunlight travel time | နေရောင် ရောက်ရန်ကြာချိန် | new in 1.2 |
| `duration.minSec` | {m} min {s} s | {m} မိနစ် {s} စက္ကန့် | new in 1.2 |
| `duration.hourMin` | {h} h {m} min | {h} နာရီ {m} မိနစ် | new in 1.2 |
| `kind.moon` | moon of {parent} | {parent} ရဲ့ လ | new in 1.3 |
| `kind.dwarf` | dwarf planet | ဂြိုဟ်ပု | new in 1.3 |
| `kind.comet` | comet | ကြယ်တံခွန် | new in 1.3 |
| `nextVisit` | Next visit ({date}) | နောက်တစ်ကြိမ် ({date}) | new in 1.3 |
| `orbitsIn` | Orbits {parent} in | {parent} ကို တစ်ပတ်ပတ်ချိန် | new in 1.3 |
| `visitMoons` | Its moons here | ဒီမှာ ပြထားတဲ့ လများ | new in 1.3 |
| `noMoons` | {name}: no moons to visit | {name}: သွားကြည့်စရာ လ မရှိပါ | new in 1.3 |
| `flash.switch` | ✌️ detected → switching to {name} | ✌️ → {name} သို့ ပြောင်းနေပါတယ် | new in 1.2 |
| `flash.select` | ☝️ selected → {name} | ☝️ ရွေးပြီး → {name} | new in 1.2 |
| `flash.paused` | ✊ → paused | ✊ → ရပ်ထား | new in 1.2 |
| `flash.resumed` | ✊ → resumed | ✊ → ပြန်စ | new in 1.2 |

## Planets, moons, Pluto and Halley's Comet (32)

`name` is shown on labels and cards, `day` and `year` in the facts (for a moon, `year` is how long it takes to go round its planet), `blurb` is the one-line description.

| Key | English | Burmese | Since |
|---|---|---|---|
| `moon.name` | Moon | လ | new in 1.3 |
| `moon.day` | 27.3 days | ၂၇.၃ ရက် | new in 1.3 |
| `moon.year` | 27.3 days | ၂၇.၃ ရက် | new in 1.3 |
| `moon.blurb` | The only other world people have walked on. It always shows Earth the same face. | လူသားတွေ လမ်းလျှောက်ဖူးတဲ့ တစ်ခုတည်းသော တခြားကမ္ဘာပါ။ ကမ္ဘာကို မျက်နှာတစ်ဖက်တည်းကိုပဲ အမြဲ ပြပါတယ်။ | new in 1.3 |
| `io.name` | Io | အိုင်အို | new in 1.3 |
| `io.day` | 1.8 days | ၁.၈ ရက် | new in 1.3 |
| `io.year` | 1.8 days | ၁.၈ ရက် | new in 1.3 |
| `io.blurb` | The most volcanic world in the Solar System, kneaded by Jupiter’s gravity. | ကြာသပတေးရဲ့ ဆွဲအားကြောင့် နေအဖွဲ့အစည်းမှာ မီးတောင် အများဆုံး ကမ္ဘာပါ။ | new in 1.3 |
| `europa.name` | Europa | ယူရိုပါ | new in 1.3 |
| `europa.day` | 3.6 days | ၃.၆ ရက် | new in 1.3 |
| `europa.year` | 3.6 days | ၃.၆ ရက် | new in 1.3 |
| `europa.blurb` | Under its ice lies a salty ocean holding more water than all of Earth’s oceans. | ရေခဲအောက်မှာ ကမ္ဘာ့ သမုဒ္ဒရာအားလုံးထက် ရေပိုများတဲ့ ဆားငန်ရေ သမုဒ္ဒရာ ရှိပါတယ်။ | new in 1.3 |
| `ganymede.name` | Ganymede | ဂန်နီမိဒ် | new in 1.3 |
| `ganymede.day` | 7.2 days | ၇.၂ ရက် | new in 1.3 |
| `ganymede.year` | 7.2 days | ၇.၂ ရက် | new in 1.3 |
| `ganymede.blurb` | The largest moon in the Solar System: bigger than Mercury, with its own magnetic field. | နေအဖွဲ့အစည်းမှာ အကြီးဆုံး လပါ။ ဗုဒ္ဓဟူးထက် ကြီးပြီး ကိုယ်ပိုင် သံလိုက်စက်ကွင်း ရှိပါတယ်။ | new in 1.3 |
| `callisto.name` | Callisto | ကယ်လစ်စတို | new in 1.3 |
| `callisto.day` | 16.7 days | ၁၆.၇ ရက် | new in 1.3 |
| `callisto.year` | 16.7 days | ၁၆.၇ ရက် | new in 1.3 |
| `callisto.blurb` | One of the most cratered surfaces known, barely changed in 4 billion years. | သိထားသမျှထဲမှာ ချိုင့်ခွက် အများဆုံး မျက်နှာပြင်တွေထဲက တစ်ခုပါ။ နှစ်ပေါင်း သန်း ၄,၀၀၀ လောက် မပြောင်းလဲသေးပါ။ | new in 1.3 |
| `titan.name` | Titan | တိုက်တန် | new in 1.3 |
| `titan.day` | 15.9 days | ၁၅.၉ ရက် | new in 1.3 |
| `titan.year` | 15.9 days | ၁၅.၉ ရက် | new in 1.3 |
| `titan.blurb` | The only moon with a thick atmosphere, and lakes of liquid methane under its orange haze. | လေထုထူတဲ့ တစ်ခုတည်းသော လဖြစ်ပြီး လိမ္မော်ရောင် မြူအောက်မှာ အရည် မီသိန်း ရေကန်တွေ ရှိပါတယ်။ | new in 1.3 |
| `pluto.name` | Pluto | ပလူတို | new in 1.3 |
| `pluto.day` | 6.4 days | ၆.၄ ရက် | new in 1.3 |
| `pluto.year` | 248 years | ၂၄၈ နှစ် | new in 1.3 |
| `pluto.blurb` | Called a dwarf planet since 2006. Its heart-shaped plain is a glacier of nitrogen ice. | ၂၀၀၆ ခုနှစ်ကစပြီး ဂြိုဟ်ပုလို့ ခေါ်ပါတယ်။ နှလုံးပုံ လွင်ပြင်က နိုက်ထရိုဂျင် ရေခဲ ရေခဲမြစ်ပါ။ | new in 1.3 |
| `halley.name` | Halley’s Comet | ဟေလီ ကြယ်တံခွန် | new in 1.3 |
| `halley.day` | ~2.2 days | ~၂.၂ ရက် | new in 1.3 |
| `halley.year` | ~76 years | ~၇၆ နှစ် | new in 1.3 |
| `halley.blurb` | Seen every ~76 years since at least 240 BC. Next close to the Sun in July 2061. | ဘီစီ ၂၄၀ ကတည်းက နှစ် ၇၆ နှစ်လောက်မှာ တစ်ခါ မြင်ခဲ့ကြပါတယ်။ နောက်တစ်ခါ ၂၀၆၁ ဇူလိုင်မှာ နေနားကို ပြန်ရောက်ပါမယ်။ | new in 1.3 |

## Month names in dates (12)

Abbreviated, from CLDR's Burmese data (`src/ui/timeFormat.ts`, `MY_MONTHS`); used in the time bar (`၂၀၂၆ အောက် ၂၃`) and the comet's "Next visit" button.

| Month | English | Burmese |
|---|---|---|
| 1 | Jan | ဇန် |
| 2 | Feb | ဖေ |
| 3 | Mar | မတ် |
| 4 | Apr | ဧ |
| 5 | May | မေ |
| 6 | Jun | ဇွန် |
| 7 | Jul | ဇူ |
| 8 | Aug | ဩ |
| 9 | Sep | စက် |
| 10 | Oct | အောက် |
| 11 | Nov | နို |
| 12 | Dec | ဒီ |

## v2.0 – v2.0.1: bases, rockets, landing

### UI strings (39)

| Key | English | Burmese | Since |
|---|---|---|---|
| `visitBase` | Visit {name} | {name} ကို သွားရန် | new in 2.0 |
| `leaveBase` | Back to orbit | ပတ်လမ်းကို ပြန်ရန် | new in 2.0 |
| `baseOn` | On {body} | {body} ပေါ်မှာ | new in 2.0 |
| `gravityHere` | Surface gravity | မျက်နှာပြင် ဆွဲအား | new in 2.0 |
| `theme.launch` | launch center | လွှတ်တင်ရေးစခန်း | new in 2.0 |
| `theme.crater` | surface habitat | မျက်နှာပြင် နေထိုင်ရာ | new in 2.0 |
| `theme.dome` | dome base | အမိုးခုံးစခန်း | new in 2.0 |
| `theme.ice` | under-ice station | ရေခဲအောက် စခန်း | new in 2.0 |
| `theme.shore` | shore base | ကမ်းခြေစခန်း | new in 2.0 |
| `flyTo` | Fly to | ပျံသန်းမည့်နေရာ | new in 2.0 |
| `launch` | Launch | လွှတ်တင်ရန် | new in 2.0 |
| `chooseFirst` | Choose where to fly first | ဘယ်ကို ပျံမလဲ အရင်ရွေးပါ | new in 2.0 |
| `noBaseThere` | {name}: no base to fly to | {name}: ပျံသွားစရာ စခန်း မရှိပါ | new in 2.0 |
| `countdownByHand` | Now 2 fingers, then 1 · Esc aborts | အခု လက်ချောင်း ၂ ချောင်း၊ ပြီးရင် ၁ ချောင်း · Esc ဖျက်ရန် | new in 2.0 |
| `countdownAbort` | Esc aborts | Esc ဖျက်ရန် | new in 2.0 |
| `launchAborted` | Launch aborted | လွှတ်တင်မှု ဖျက်လိုက်ပါပြီ | new in 2.0 |
| `liftoff` | 🚀 Liftoff! | 🚀 လွှတ်တင်ပြီ! | new in 2.0 |
| `flyingTo` | Flying to {name} | {name} ကို ပျံသန်းနေပါတယ် | new in 2.0 |
| `skip` | Skip ⏭ | ကျော်ရန် ⏭ | new in 2.0 |
| `dockHint` | Steer onto the pad: move your hand, the mouse, or ← → ↑ ↓ · Enter: land for me | ပြင်ပေါ်သို့ ထိန်းပါ- လက်၊ မောက်စ် သို့မဟုတ် ← → ↑ ↓ · Enter: အလိုအလျောက် ဆင်းရန် | new in 2.0 |
| `currentBase` | Base | စခန်း | new in 2.0 |
| `fuel` | Fuel | လောင်စာ | new in 2.0 |
| `distance` | Distance | အကွာအဝေး | new in 2.0 |
| `eta` | ETA | ရောက်ရန် | new in 2.0 |
| `miniMap` | Map of the Solar System | နေအဖွဲ့အစည်း မြေပုံ | new in 2.0 |
| `passport` | Passport | ပတ်စ်ပို့ | new in 2.0 |
| `notYet` | Not yet visited | မရောက်ဖူးသေး | new in 2.0 |
| `passportCount` | {n} of {total} bases visited | စခန်း {total} ခုအနက် {n} ခု ရောက်ဖူးပြီ | new in 2.0 |
| `newStamp` | 🛂 New passport stamp: {name}! | 🛂 ပတ်စ်ပို့ တံဆိပ်အသစ်- {name}! | new in 2.0 |
| `steerSensitivity` | Hand steering | လက်ဖြင့် ထိန်းမှု | new in 2.0 |
| `sens.low` | Low | နိမ့် | new in 2.0 |
| `sens.normal` | Normal | ပုံမှန် | new in 2.0 |
| `sens.high` | High | မြင့် | new in 2.0 |
| `autoLand` | Auto-land | အလိုအလျောက် ဆင်းသက် | new in 2.0 |
| `altitude` | Altitude | အမြင့် | new in 2.0 |
| `missedPad` | Missed the pad — try again | ပြင်ကို လွဲသွားပါပြီ — ထပ်ကြိုးစားပါ | new in 2.0 |
| `landedOn` | Touchdown at {name}! | {name} တွင် ဆင်းသက်ပြီ! | new in 2.0 |
| `arrived` | Arrived at {name} | {name} ကို ရောက်ပါပြီ | new in 2.0 |
| `help` | ← → switch · ↑ ↓ zoom · drag rotate · Enter select · Space pause · [ ] speed · B reverse · N now · M moons · V base · A auto-land · J passport · S hand steering · P photo · T true scale · G weight · L language · D debug | ← → ဂြိုဟ်ပြောင်း · ↑ ↓ zoom · drag လှည့် · Enter ရွေး · Space ရပ် · [ ] အမြန်နှုန်း · B နောက်ပြန် · N ယခု · M လများ · V စခန်း · A အလိုအလျောက်ဆင်း · J ပတ်စ်ပို့ · S လက်ဖြင့်ထိန်းမှု · P ဓာတ်ပုံ · T အမှန်အရွယ် · G ကိုယ်အလေးချိန် · L ဘာသာ · D debug | changed in 2.0 |

### Bases (`src/data/bases.ts`, 10)

| Key | English | Burmese |
|---|---|---|
| `cape name` | Cape Launch Center | Cape ဒုံးပျံလွှတ်စခန်း |
| `cape blurb` | Where every trip starts: a launch pad on Florida’s Atlantic coast, near Cape Canaveral. | ခရီးတိုင်း ဒီကစပါတယ်။ Florida ရဲ့ အတ္တလန္တိတ်ကမ်းခြေ Cape Canaveral အနီးက လွှတ်တင်ရေးကွင်းပါ။ |
| `tranquility name` | Tranquility Base | Tranquility စခန်း |
| `tranquility blurb` | A few modules beside the spot where Apollo 11 landed in 1969, on the Sea of Tranquility. | ၁၉၆၉ မှာ Apollo 11 ဆင်းသက်ခဲ့တဲ့ ငြိမ်သက်ခြင်းပင်လယ်ပြင်နားက modules လေးတွေပါ။ |
| `jezero name` | Jezero Dome | Jezero အမိုးခုံး |
| `jezero blurb` | A pressurized dome on the old river delta where the Perseverance rover looks for signs of ancient life. | Perseverance rover က ရှေးဟောင်း သက်ရှိလက္ခဏာ ရှာနေတဲ့ မြစ်ဝကျွန်းပေါ်ဟောင်းပေါ်က လေဖိအားထိန်း အမိုးခုံးပါ။ |
| `conamara name` | Conamara Ice Station | Conamara ရေခဲစခန်း |
| `conamara blurb` | Drills down through the ice shell of Conamara Chaos toward the ocean beneath. | Conamara Chaos ရဲ့ ရေခဲအခွံကို ဖောက်ပြီး အောက်က သမုဒ္ဒရာဆီ တူးနေပါတယ်။ |
| `kraken name` | Kraken Shore | Kraken ကမ်းခြေ |
| `kraken blurb` | On the shore of Kraken Mare, the largest sea of liquid methane on Titan. | တိုက်တန်ပေါ်က အကြီးဆုံး အရည်မီသိန်း ပင်လယ် Kraken Mare ရဲ့ ကမ်းခြေမှာပါ။ |

## v2.0.2: mobile layout

| Key | English | Burmese | Since |
|---|---|---|---|
| `showTimeControls` | Time controls | အချိန် ထိန်းချုပ်မှု | new in 2.0.2 |
| `menu` | Menu | မီနူး | new in 2.0.2 |
| `language` | Language: English | ဘာသာ: မြန်မာ | new in 2.0.2 |
| `shortcuts` | Keyboard shortcuts | ကီးဘုတ် ဖြတ်လမ်းများ | new in 2.0.2 |
| `hidePreview` | Hide camera preview | ကင်မရာ အစမ်းကြည့် ဖျောက်ရန် | new in 2.0.2 |
| `showPreview` | Show camera preview | ကင်မရာ အစမ်းကြည့် ပြရန် | new in 2.0.2 |
| `help` | ← → switch · ↑ ↓ zoom · drag rotate · Enter select · Space pause · [ ] speed · B reverse · N now · M moons · V base · A auto-land · J passport · S hand steering · C camera preview · ? shortcuts · P photo · T true scale · G weight · L language · D debug | ← → ဂြိုဟ်ပြောင်း · ↑ ↓ zoom · drag လှည့် · Enter ရွေး · Space ရပ် · [ ] အမြန်နှုန်း · B နောက်ပြန် · N ယခု · M လများ · V စခန်း · A အလိုအလျောက်ဆင်း · J ပတ်စ်ပို့ · S လက်ဖြင့်ထိန်းမှု · C ကင်မရာ အစမ်းကြည့် · ? ဖြတ်လမ်းများ · P ဓာတ်ပုံ · T အမှန်အရွယ် · G ကိုယ်အလေးချိန် · L ဘာသာ · D debug | changed in 2.0.2 |

## v2.1: Mars showcase base — sky and local time

| Key | English | Burmese | Since |
|---|---|---|---|
| `localTime` | Local solar time | ဒေသ နေအချိန် | new in 2.1 |
| `sunriseSunset` | Sunrise {rise} · Sunset {set} | နေထွက် {rise} · နေဝင် {set} | new in 2.1 |
| `polarDay` | The Sun stays up all day | နေ တစ်နေကုန် မဝင်ပါ | new in 2.1 |
| `polarNight` | The Sun stays down all day | နေ တစ်နေကုန် မထွက်ပါ | new in 2.1 |
| `inTheSky` | In the sky | ကောင်းကင်မှာ | new in 2.1 |
| `skyItem` | {name} {deg}° up | {name} {deg}° အမြင့် | new in 2.1 |
| `horizonView` | Horizon view | မိုးကုပ်စက်ဝိုင်း မြင်ကွင်း | new in 2.1 |
| `leaveHorizon` | Back up | အပေါ်ပြန်တက်ရန် | new in 2.1 |
| `horizonHint` | Drag or move your open hand to look around · ↑ ↓ closer / farther · Esc or O to go back up | ပတ်ကြည့်ရန် ဆွဲပါ (သို့) လက်ဖဝါးကို ရွှေ့ပါ · ↑ ↓ နီး / ဝေး · ပြန်တက်ရန် Esc (သို့) O | new in 2.1 |
| `help` | ← → switch · ↑ ↓ zoom · drag rotate · Enter select · Space pause · [ ] speed · B reverse · N now · M moons · V base · O horizon · A auto-land · J passport · S hand steering · C camera preview · ? shortcuts · P photo · T true scale · G weight · L language · D debug | ← → ဂြိုဟ်ပြောင်း · ↑ ↓ zoom · drag လှည့် · Enter ရွေး · Space ရပ် · [ ] အမြန်နှုန်း · B နောက်ပြန် · N ယခု · M လများ · V စခန်း · O မိုးကုပ်စက်ဝိုင်း · A အလိုအလျောက်ဆင်း · J ပတ်စ်ပို့ · S လက်ဖြင့်ထိန်းမှု · C ကင်မရာ အစမ်းကြည့် · ? ဖြတ်လမ်းများ · P ဓာတ်ပုံ · T အမှန်အရွယ် · G ကိုယ်အလေးချိန် · L ဘာသာ · D debug | changed in 2.1 |
| `skyMoons phobos (src/data/skyMoons.ts)` | Phobos | ဖိုဘော့စ် | new in 2.1 |
| `skyMoons deimos (src/data/skyMoons.ts)` | Deimos | ဒိုင်မို့စ် | new in 2.1 |
| `approximate` | approximate | ခန့်မှန်းခြေ | new in 2.1 |

## v2.1: base building (prototype, ?flags=build)

| Key | English | Burmese | Since |
|---|---|---|---|
| `build` | Build | တည်ဆောက်ရန် | new in 2.1 |
| `buildTitle` | Build (prototype) | တည်ဆောက်ခြင်း (စမ်းသပ်ဗားရှင်း) | new in 2.1 |
| `buildHint` | Tap a cell to preview, tap again to place (or pinch and hold) · drag a module to move it · drag the ground to pan · Q/E turn · Del remove | ကွက်ကို နှိပ်ပြီး ကြိုကြည့်ပါ၊ ထပ်နှိပ်ပြီး ချပါ (သို့) ညှပ်ပြီး ကိုင်ထားပါ · ရွှေ့ရန် module ကို ဆွဲပါ · မြေပြင်ကို ဆွဲပြီး ရွှေ့ကြည့်ပါ · Q/E လှည့် · Del ဖယ် | new in 2.1 |
| `build.habitat` | Habitat | နေထိုင်ရာ | new in 2.1 |
| `build.solar` | Solar array | နေရောင်ခြည်ပြား | new in 2.1 |
| `build.battery` | Battery | ဘက်ထရီ | new in 2.1 |
| `build.oxygen` | Oxygen plant | အောက်ဆီဂျင် စက်ရုံ | new in 2.1 |
| `build.greenhouse` | Greenhouse | ဖန်လုံအိမ် | new in 2.1 |
| `buildInfo.habitat` | Home for the crew: uses 1 kW and 1 O₂. | အဖွဲ့သားများ နေထိုင်ရာ- 1 kW နှင့် O₂ 1 သုံးသည်။ | new in 2.1 |
| `buildInfo.solar` | Up to 4 kW in full sunlight; none at night, less in dusty weather. | နေရောင်အပြည့်တွင် 4 kW အထိ၊ ညတွင် မရ၊ ဖုန်ထူချိန် လျော့သည်။ | new in 2.1 |
| `buildInfo.battery` | Stores 20 kWh of daytime power for the night. | နေ့ဘက် လျှပ်စစ် 20 kWh ကို ညအတွက် သိုလှောင်သည်။ | new in 2.1 |
| `buildInfo.oxygen` | Makes 2 O₂ from the CO₂ air (like MOXIE): uses 1.5 kW. | CO₂ လေထုမှ O₂ 2 ထုတ်သည် (MOXIE ကဲ့သို့)- 1.5 kW သုံးသည်။ | new in 2.1 |
| `buildInfo.greenhouse` | Grows food and makes 1 O₂ with a habitat within 2 cells: uses 0.5 kW. | ကွက် ၂ ကွက်အတွင်း နေထိုင်ရာ ရှိလျှင် အစားအစာ စိုက်ပြီး O₂ 1 ထုတ်သည်- 0.5 kW သုံးသည်။ | new in 2.1 |
| `turn` | Turn | လှည့်ရန် | new in 2.1 |
| `remove` | Remove | ဖယ်ရှားရန် | new in 2.1 |
| `undo` | Undo | နောက်ပြန် | new in 2.1 |
| `redo` | Redo | ပြန်လုပ် | new in 2.1 |
| `reset` | Reset | အစမှ ပြန်စ | new in 2.1 |
| `done` | Done | ပြီးပြီ | new in 2.1 |
| `power` | Power | လျှပ်စစ် | new in 2.1 |
| `poweredAllSol` | ✅ Powered all sol | ✅ တစ်ရက်လုံး လျှပ်စစ် ရှိသည် | new in 2.1 |
| `powerShort` | ⚠️ Power runs out {hours} | ⚠️ {hours} တွင် လျှပ်စစ် ကုန်သည် | new in 2.1 |
| `oxygenOk` | ✅ +{n} to spare | ✅ +{n} ပိုသည် | new in 2.1 |
| `oxygenShort` | ⚠️ Not enough ({n}) | ⚠️ မလုံလောက်ပါ ({n}) | new in 2.1 |
| `greenhouseIdle` | ⚠️ A greenhouse needs a habitat within 2 cells | ⚠️ ဖန်လုံအိမ်သည် ကွက် ၂ ကွက်အတွင်း နေထိုင်ရာ လိုသည် | new in 2.1 |
| `levelLabel` | Level | အဆင့် | new in 2.1 |
| `levelNow` | {now} now · {best} kept | ယခု {now} · သိမ်းထား {best} | new in 2.1 |
| `levelReached` | 🏅 Jezero reached level {n}! | 🏅 Jezero အဆင့် {n} ရောက်ပြီ! | new in 2.1 |
| `baseLevel` | Level {n} | အဆင့် {n} | new in 2.1 |
| `baseFull` | The base is full ({n} modules) | စခန်း ပြည့်နေပြီ (module {n} ခု) | new in 2.1 |
| `cantBuild` | Can't build here: {why} | ဒီမှာ မဆောက်နိုင်ပါ- {why} | new in 2.1 |
| `blocked.outside` | too far out | အလွန် ဝေးသည် | new in 2.1 |
| `blocked.pad` | too close to the landing pad | ဆင်းသက်ပြင်နှင့် နီးလွန်းသည် | new in 2.1 |
| `blocked.building` | a building is there | အဆောက်အအုံ ရှိနေသည် | new in 2.1 |
| `blocked.path` | on a rover or walking path | ရိုဗာ (သို့) လမ်းလျှောက်လမ်းပေါ်တွင် | new in 2.1 |
| `blocked.occupied` | already taken | နေရာ ယူထားပြီး | new in 2.1 |
| `withThis` | With this | ဒါထည့်လျှင် | new in 2.1 |
| `sunlightToday` | Sunlight today: {pct}% | ယနေ့ နေရောင်- {pct}% | new in 2.1 |
| `dustSeason` |  (dust season) |  (ဖုန်ရာသီ) | new in 2.1 |
| `chartLabel` | Battery charge over one sol | တစ်ရက်အတွင်း ဘက်ထရီ အားသွင်းမှု | new in 2.1 |
| `buildTouchHint` | Tap to preview, tap again to place, drag to move | ကြိုကြည့်ရန် နှိပ်ပါ၊ ချရန် ထပ်နှိပ်ပါ၊ ရွှေ့ရန် ဆွဲပါ | new in 2.1 |
| `modelNote` | Simplified game model | ရိုးရှင်းစေထားသော ဂိမ်း မော်ဒယ် | new in 2.1 |
| `modelNoteDetail` | The power, storage and oxygen numbers are chosen to make a fair puzzle, not engineering values. The Sun's daily path, the seasons and the dust season are real. | လျှပ်စစ်၊ သိုလှောင်မှုနှင့် အောက်ဆီဂျင် ကိန်းဂဏန်းများသည် ဂိမ်းအတွက် ရွေးထားခြင်းဖြစ်ပြီး အင်ဂျင်နီယာ တန်ဖိုးများ မဟုတ်ပါ။ နေ၏ နေ့စဉ်လမ်းကြောင်း၊ ရာသီများနှင့် ဖုန်ရာသီမှာ အမှန်ဖြစ်သည်။ | new in 2.1 |

## v2.2: visuals

| Key | English | Burmese | Since |
|---|---|---|---|
| `qualityUltra` | Ultra | အမြင့်ဆုံး | new in 2.2 |
| `ultraTooSlow` | Ultra was too slow here: back to High | Ultra သည် ဤနေရာတွင် နှေးလွန်းသဖြင့် High သို့ ပြန်ပြောင်းပါပြီ | new in 2.2 |

## v2.3 (new, not yet reviewed)

| Key | English | Burmese | Since |
|---|---|---|---|
| `goldenHour` | Golden hour | ရွှေရောင်နာရီ | new in 2.3 |
| `noSunset` | The Sun doesn’t set here in the next few days | နောက်ရက်အနည်းငယ်အတွင်း ဒီမှာ နေမဝင်ပါ | new in 2.3 |

## UI track `ui/p1-layout`: launch preview

The owner's own Burmese strings for the preview (views, phases, Previous/Next, Cancel, Home, Reset, the coach and home tips) are used as given and are not listed here. The rows below were drafted by Claude. The first three were replaced or confirmed in the Item 3 review (2026-11-21); later rows say "draft" until reviewed:

| Key | English | Burmese (owner) | Since |
|---|---|---|---|
| `sp.gesture.hold` | 👍 Hold thumbs-up to choose | အတည်ပြုရန် 👍 ကို ခဏထောင်ထားပါ | Launch Preview pass; owner wording 2026-11-21 |
| `sp.gesture.release` | Lower your thumb to choose again | ဆက်လုပ်ရန် လက်မကို ချပါ | Launch Preview pass; owner wording 2026-11-21 |
| `sp.details` | Details | အသေးစိတ် | Item 3; confirmed by the owner 2026-11-21 |
| `sp.complete` | Sequence complete | လွှတ်တင်မှု ပြီးဆုံးပါပြီ (wording given in the review of 2026-11-21) | Completion pass, 2026-11-21 |
| `sp.assembly` | Passenger terminal | ခရီးသည်ဂိတ် (wording given in the P2.5 review, 2026-11-21) | P2.5 |
| `sp.assemblyInfo` | Space Line's passenger terminal. Departure lounges sit under its swept, wave-like roof. | Space Line ရဲ့ ခရီးသည်ဂိတ်ပါ။ လှိုင်းပုံအမိုးအောက်မှာ ထွက်ခွာမယ့် ခရီးသည်တွေအတွက် နားနေခန်းတွေ ရှိပါတယ်။ (wording given in the P2.5 review) | P2.5 |
| `sp.control` | Control tower | ထိန်းချုပ်ရေးမျှော်စင် (wording given in the P2.5 review) | P2.5 |
| `sp.controlInfo` | The slender control tower watches the pad from its glass observation ring. | မှန်ကာကြည့်ရှုခန်းကနေ လွှတ်တင်စင်ကို စောင့်ကြည့်နိုင်ပါတယ်။ (wording given in the P2.5 review) | P2.5 |

## Sprint 2: SPCE-LINE Orbital Journey status (Tanegashima → Jezero), drafts

Drafted by Claude, not yet reviewed. {from} is "Tanegashima" ("種子島" in Japanese), {body} the world, {name} the base. The Japanese strings are drafts too.

| Key | English | Burmese (draft) | Japanese (draft) |
|---|---|---|---|
| `journey.departing` | Launching from {from} | {from} မှ လွှတ်တင်နေသည် | {from}から打ち上げ中 |
| `journey.transit` | En route to {body} | {body} သို့ ခရီးဆက်နေသည် | {body}へ航行中 |
| `journey.preparing` | Preparing {name} | {name} ကို ပြင်ဆင်နေသည် | {name}を準備中 |
| `journey.failed` | Couldn’t prepare {name} | {name} ကို ပြင်ဆင်၍ မရပါ | {name}を準備できませんでした |
| `journey.arrived` | Arrived at {name} | {name} သို့ ရောက်ရှိပြီ | {name}に到着 |
| `journey.explore` | Explore {name} | {name} ကို လေ့လာရန် | {name}を探索 |
| `journey.route` | {from} → {to} (Tanegashima → Jezero Dome) | {from} → {to} (no words; uses the base names) | {from} → {to} |
| `goldenHourNote` | Changes local time to near sunset | ဒေသစံတော်ချိန်ကို နေဝင်ခါနီးသို့ ပြောင်းပါမည် | 現地時刻を日没前に進めます |

The arrival heading reuses the existing base and world names ("Jezero အမိုးခုံး · အင်္ဂါ"), and Try again reuses `sp.retry` (ပြန်စမ်းရန်).

## Jezero Dome — First Exploration, drafts

Drafted by Claude, not yet reviewed (Burmese and Japanese). Codex's arrival badge key is listed here too.

| Key | English | Burmese (draft) | Japanese (draft) |
|---|---|---|---|
| `journey.arrivalBadge` | Arrived | ရောက်ရှိပြီ | 到着 |
| `returnOrbit` | Return to orbit | ပတ်လမ်းသို့ ပြန်ရန် | 軌道に戻る |
| `horizonSky` | Sky and local time | ကောင်းကင်နှင့် ဒေသစံတော်ချိန် | 空と現地時刻 |
| `horizonLook.touch` | Drag to look around | ပတ်ကြည့်ရန် ဆွဲပါ | ドラッグして見回す |
| `horizonLook.mouse` | Drag to look around · scroll to step closer or back | ပတ်ကြည့်ရန် ဆွဲပါ · နီး/ဝေး ရန် scroll လှိမ့်ပါ | ドラッグで見回す・スクロールで近く／遠く |
| `horizonLook.keyboard` | ↑ ↓ step closer or back · Esc returns to orbit | ↑ ↓ နီး / ဝေး · Esc ဖြင့် ပတ်လမ်းသို့ ပြန်ရန် | ↑ ↓ で近く／遠く・Esc で軌道に戻る |
| `horizonLook.hand` | Move your open hand to look around | ပတ်ကြည့်ရန် လက်ဖဝါးကို ရွှေ့ပါ | 開いた手を動かして見回す |
| `restoreTime` | Restore previous time | ယခင်အချိန်သို့ ပြန်ထားရန် | 元の時刻に戻す |
| `restoreTimeLabel` | Restore previous time: {date} | ယခင်အချိန်သို့ ပြန်ထားရန်: {date} | 元の時刻に戻す: {date} |
| `timeRestored` | Previous time restored | ယခင်အချိန်သို့ ပြန်ထားပြီးပါပြီ | 元の時刻に戻しました |
| `latestStamp` | Latest (Passport tag on the newest stamp) | နောက်ဆုံးရ | 最新 |

## Jezero Dome — Day / Golden Hour / Night presets, drafts

Drafted by Claude, not yet reviewed (Burmese and Japanese). The group is labelled with the existing `localTime` string; Restore reuses `restoreTime` / `timeRestored`.

| Key | English | Burmese (draft) | Japanese (draft) |
|---|---|---|---|
| `preset.day` | Day | နေ့ခင်း | 昼 |
| `preset.golden` | Golden Hour | နေဝင်ခါနီး | ゴールデンアワー |
| `preset.night` | Night | ညအချိန် | 夜 |
| `presetNote` | Changes the local time at Jezero | Jezero ရှိ ဒေသစံတော်ချိန်ကို ပြောင်းပါမည် | ジェゼロの現地時刻を変更します |
| `presetApplied` | {preset} · {time} local time (announced) | {preset} · ဒေသစံတော်ချိန် {time} | {preset}・現地時刻 {time} |

## Jezero Dome — Landmarks, drafts

Drafted by Claude, not yet reviewed (Burmese and Japanese). The Explore card's Landmarks list (Habitat Dome, Landing Pad, Communications Dish), Back to overview (camera only; Return to orbit is unchanged) and the short "Local" word kept beside the clock on phones once Restore shows. {name} is one of the three landmark names.

| Key | English | Burmese (draft) | Japanese (draft) |
|---|---|---|---|
| `localTimeShort` | Local (beside the clock when Restore shows) | ဒေသ | 現地 |
| `landmark.title` | Landmarks | ထင်ရှားသောနေရာများ | ランドマーク |
| `landmark.habitat` | Habitat Dome | နေထိုင်ရာ အမိုးခုံး | 居住ドーム |
| `landmark.pad` | Landing Pad | ဆင်းသက်စင် | 着陸パッド |
| `landmark.dish` | Communications Dish | ဆက်သွယ်ရေး အင်တာနာ | 通信アンテナ |
| `landmark.habitatInfo` | The pressurised dome where the crew lives and works. | အဖွဲ့သားများ နေထိုင်ပြီး အလုပ်လုပ်ရာ လေဖိအားထိန်း အမိုးခုံး ဖြစ်ပါသည်။ | 乗組員が暮らし、働く与圧ドームです。 |
| `landmark.padInfo` | Landers touch down and lift off here. | ဆင်းသက်ယာဉ်များ ဤနေရာတွင် ဆင်းသက်ပြီး ပြန်လည်ပျံတက်ပါသည်။ | 着陸機はここで離着陸します。 |
| `landmark.dishInfo` | Keeps the base in touch with Earth and spacecraft in orbit. | စခန်းကို ကမ္ဘာနှင့် ပတ်လမ်းရှိ အာကာသယာဉ်များနှင့် ဆက်သွယ်ပေးပါသည်။ | 基地と地球や周回中の宇宙機をつなぎます。 |
| `landmark.viewing` | Viewing {name} (announced, followed by " · " and the landmark's line) | {name} ကို ကြည့်နေသည် | {name}を表示中 |
| `landmark.overview` | Back to overview | အပြည့်မြင်ကွင်းသို့ ပြန်ရန် | 全景に戻る |
| `landmark.overviewShown` | Back at the overview (announced) | အပြည့်မြင်ကွင်းသို့ ပြန်ရောက်ပါပြီ | 全景に戻りました |

Worth a second opinion: "ဆက်သွယ်ရေး အင်တာနာ" for the dish (ဂြိုဟ်တုစလောင်း is the everyday word for a satellite dish), and "အပြည့်မြင်ကွင်း" reused from the launch preview's Overview view (owner wording).

## v2.7.0: everything new or changed since 2.6.0 (not yet reviewed)

Taken from the code at 2.7.0, so it is the current wording. Where it overlaps the draft tables above (launch preview, SPCE-LINE, Jezero), this table wins. 318 strings. They were written by Claude and by other agents, not by a native speaker, except the launch preview's own strings above, which the owner wrote.

**Style:** decision 19 asks for the spoken polite style (…ပါတယ် / …ပါ) in sentences, with short labels as plain nouns. ⚠️ marks the 51 strings that end in the written style (…သည် / …မည်). Say whether to change them, or whether some of them (status lines, for example) should stay written.

**How to review:** correct the Burmese column in place, or add a note. Keep `{braces}` and `${...}` as they are. "Where" is the file under `src/`.

### Camera and hand control (4)

Everyone sees these.

| Key | English | Burmese | Where |
|---|---|---|---|
| `waitingForCamera` | Waiting for camera… | ကင်မရာကို စောင့်နေပါတယ်… | `ui/i18n.ts` |
| `cameraOff` | Turn off camera | ကင်မရာ ပိတ်ရန် | `ui/i18n.ts` |
| `handControlOff` | Camera turned off | ကင်မရာ ပိတ်ထားပါတယ် | `ui/i18n.ts` |
| `err.camera-timeout` | Camera did not respond | ကင်မရာ တုံ့ပြန်မှု မရပါ | `ui/i18n.ts` |

### Tanegashima, the launch preview and the landing readout (73)

Everyone sees these. The launch preview's views, phases, Previous / Next, Cancel, Home, Reset and the coach and home tips are the owner's own wording (see "UI track `ui/p1-layout`" above), listed only so the table is complete.

| Key | English | Burmese | Where |
|---|---|---|---|
| `photo subject (Japan spaceport)` | Japan spaceport | ဂျပန်အာကာသစခန်း | `main.ts` |
| `sp.entry` | Launch preview · 3D | လွှတ်တင်မှု ကြည့်ရန် · 3D | `ui/i18n.ts` |
| `sp.opening` | Opening spaceport… | စခန်းကို ဖွင့်နေပါသည်… ⚠️ | `ui/i18n.ts` |
| `sp.title` | Tanegashima · Coastal spaceport | တနီဂါရှီမာ · ကမ်းရိုးတန်း အာကာသစခန်း | `ui/i18n.ts` |
| `sp.close` | Back to mission | မစ်ရှင်သို့ ပြန်ရန် | `ui/i18n.ts` |
| `sp.cancel` | Cancel launch | လွှတ်တင်မှု ပယ်ဖျက်ရန် | `ui/i18n.ts` |
| `sp.skip` | Skip launch | လွှတ်တင်မှု ကျော်ရန် | `ui/i18n.ts` |
| `sp.departure` | Launching to | ပျံသန်းမည့်နေရာ | `ui/i18n.ts` |
| `sp.resume` | Resume launch | လွှတ်တင်မှု ဆက်ကြည့်ရန် | `ui/i18n.ts` |
| `sp.missionHint` | Your selected flight continues after liftoff. Skip to depart now, or cancel to stay at the spaceport. | လွှတ်တင်မှုအပြီး ရွေးထားသောနေရာသို့ ဆက်ပျံသန်းပါမည်။ ချက်ချင်းသွားရန် ကျော်နိုင်ပြီး စခန်းမှာနေရန် ပယ်ဖျက်နိုင်ပါသည်။ ⚠️ | `ui/i18n.ts` |
| `sp.play` | Play launch · 20s | လွှတ်တင်မှု ကြည့်ရန် · ၂၀ စက္ကန့် | `ui/i18n.ts` |
| `sp.pause` | Pause | ခေတ္တရပ်ရန် | `ui/i18n.ts` |
| `sp.replay` | Replay launch | လွှတ်တင်မှု ပြန်ကြည့်ရန် | `ui/i18n.ts` |
| `sp.timeline` | Launch timeline | လွှတ်တင်မှု အချိန် | `ui/i18n.ts` |
| `sp.loading` | Loading spaceport… | စခန်းကို ဖွင့်နေပါသည်… ⚠️ | `ui/i18n.ts` |
| `sp.failed` | Could not load the 3D scene. Try again. | 3D မြင်ကွင်း ဖွင့်မရပါ။ ပြန်စမ်းပါ။ | `ui/i18n.ts` |
| `sp.retry` | Try again | ပြန်စမ်းရန် | `ui/i18n.ts` |
| `sp.hint` | Drag to orbit · scroll or pinch to zoom. This launch preview keeps your mission in place. | ဆွဲ၍ လှည့်ကြည့်ပါ · scroll သို့မဟုတ် လက်နှစ်ချောင်းဖြင့် ချုံ့ချဲ့ပါ။ မစ်ရှင်ကို ခေတ္တရပ်ထားပါသည်။ ⚠️ | `ui/i18n.ts` |
| `sp.parked` | Parked launch vehicle · your active vehicle remains in the mission view. | လွှတ်တင်ရန် ရပ်ထားသောယာဉ် · သင့်ယာဉ်ကို မစ်ရှင်မြင်ကွင်းတွင် ကြည့်နိုင်ပါသည်။ ⚠️ | `ui/i18n.ts` |
| `sp.reset` | Reset view | မြင်ကွင်း ပြန်စရန် | `ui/i18n.ts` |
| `sp.assembly` | Passenger terminal | ခရီးသည်ဂိတ် | `ui/i18n.ts` |
| `sp.control` | Control tower | ထိန်းချုပ်ရေးမျှော်စင် | `ui/i18n.ts` |
| `sp.pad` | Launch complex | လွှတ်တင်ရေး နေရာ | `ui/i18n.ts` |
| `sp.landing` | Landing zone | ဆင်းသက်ရေး နေရာ | `ui/i18n.ts` |
| `sp.assemblyInfo` | Space Line's passenger terminal. Departure lounges sit under its swept, wave-like roof. | Space Line ရဲ့ ခရီးသည်ဂိတ်ပါ။ လှိုင်းပုံအမိုးအောက်မှာ ထွက်ခွာမယ့် ခရီးသည်တွေအတွက် နားနေခန်းတွေ ရှိပါတယ်။ | `ui/i18n.ts` |
| `sp.controlInfo` | The control tower's glass observation ring overlooks the launch apron. | ထိန်းချုပ်ရေးမျှော်စင်ရဲ့ မှန်ကာကြည့်ရှုခန်းကနေ လွှတ်တင်ကွင်းကို မြင်ရပါတယ်။ | `ui/i18n.ts` |
| `sp.padInfo` | The gantry services the Shuttle before launch. Its two arms retract before engine ignition. | Gantry မှ Shuttle ကို လွှတ်တင်ရန် ပြင်ဆင်ပေးပြီး အင်ဂျင်မနှိုးမီ service arms နှစ်ချောင်းကို ပြန်ခေါက်ပါသည်။ ⚠️ | `ui/i18n.ts` |
| `sp.landingInfo` | A separate 32-metre-radius landing zone stays clear of buildings and landscaping. | အချင်းဝက် ၃၂ မီတာရှိသော ဆင်းသက်ရေးနေရာကို အဆောက်အအုံနှင့် သစ်ပင်များ ကင်းရှင်းစွာ ထားရှိပါသည်။ ⚠️ | `ui/i18n.ts` |
| `sp.performance` | Performance | စွမ်းဆောင်ရည် | `ui/i18n.ts` |
| `sp.saveReport` | Save performance report | စွမ်းဆောင်ရည် အစီရင်ခံစာ သိမ်းရန် | `ui/i18n.ts` |
| `sp.view.overview` | Overview | အပြည့်မြင်ကွင်း | `ui/i18n.ts` |
| `sp.view.terminal` | Terminal | ခရီးသည်ဂိတ် | `ui/i18n.ts` |
| `sp.view.boarding` | Boarding detail | ယာဉ်တက်ရာ အနီးကပ် | `ui/i18n.ts` |
| `sp.view.deck` | Observation deck | ရှုခင်းကြည့်စင် | `ui/i18n.ts` |
| `sp.light.day` | Day | နေ့ခင်း | `ui/i18n.ts` |
| `sp.light.sunset` | Sunset | နေဝင်ချိန် | `ui/i18n.ts` |
| `sp.light.night` | Night | ညဘက် | `ui/i18n.ts` |
| `sp.credits` | Asset notices | အသုံးပြုထားသောပစ္စည်းများ၏ မှတ်တမ်း | `ui/i18n.ts` |
| `sp.view.pad` | Launch pad | လွှတ်တင်စင် | `ui/i18n.ts` |
| `sp.view.follow` | Follow | လိုက်ကြည့် | `ui/i18n.ts` |
| `sp.phase.ready` | Ready | ပြင်ဆင်ခြင်း | `ui/i18n.ts` |
| `sp.phase.arms` | Arms retract | လက်တံ ပြန်ရုပ်ခြင်း | `ui/i18n.ts` |
| `sp.phase.ignition` | Ignition | မီးမွှေးခြင်း | `ui/i18n.ts` |
| `sp.phase.ascent` | Liftoff | ပျံတက်ခြင်း | `ui/i18n.ts` |
| `sp.gesture.prev` | Previous | ယခင် | `ui/i18n.ts` |
| `sp.gesture.next` | Next | နောက်တစ်ခု | `ui/i18n.ts` |
| `sp.gesture.cancel` | Cancel | ပယ်ဖျက်ရန် | `ui/i18n.ts` |
| `sp.gesture.home` | Home view | မူလမြင်ကွင်း | `ui/i18n.ts` |
| `sp.gesture.coach` | 👆 Point to choose → 👍 to confirm | 👆 ညွှန်ပြီး ရွေးပါ → 👍 ဖြင့် အတည်ပြုပါ | `ui/i18n.ts` |
| `sp.gesture.hold` | 👍 Hold thumbs-up to choose | အတည်ပြုရန် 👍 ကို ခဏထောင်ထားပါ | `ui/i18n.ts` |
| `sp.gesture.release` | Lower your thumb to choose again | ဆက်လုပ်ရန် လက်မကို ချပါ | `ui/i18n.ts` |
| `sp.gesture.homeHint` | ✋ Show for 1 s → home view | ✋ ကို ၁ စက္ကန့် ပြပါ → မူလမြင်ကွင်း | `ui/i18n.ts` |
| `sp.kiosk.prompt` | ✋ Raise your hand to start | ✋ လက်ပြပြီး စတင်ပါ | `ui/i18n.ts` |
| `sp.noCamera` | No camera? Use the mouse or keyboard. | ကင်မရာမပါဘဲလည်း မောက်စ်/ကီးဘုတ်ဖြင့် သုံးနိုင်ပါသည် ⚠️ | `ui/i18n.ts` |
| `sp.help` | Help | အကူအညီ | `ui/i18n.ts` |
| `sp.complete` | Sequence complete | လွှတ်တင်မှု ပြီးဆုံးပါပြီ | `ui/i18n.ts` |
| `sp.details` | Details | အသေးစိတ် | `ui/i18n.ts` |
| `enter` | Enter spaceport | စခန်းထဲ ဝင်ရန် | `ui/japanViewControls.ts` |
| `map` | Earth map | ကမ္ဘာ့မြေပုံ | `ui/japanViewControls.ts` |
| `reset` | Reset view | မြင်ကွင်း ပြန်ချိန်ရန် | `ui/japanViewControls.ts` |
| `marker` | Tanegashima · Enter | တနီဂါရှီမာ · ဝင်ရန် | `ui/japanViewControls.ts` |
| `ground` | Japan spaceport · Ground view | ဂျပန်စခန်း · မြေပြင်မြင်ကွင်း | `ui/japanViewControls.ts` |
| `globe` | Earth map · Japan | ကမ္ဘာ့မြေပုံ · ဂျပန် | `ui/japanViewControls.ts` |
| `loading` | Opening spaceport… | စခန်း ဖွင့်နေပါသည်… ⚠️ | `ui/japanViewControls.ts` |
| `failed` | Ground view unavailable · retry Enter spaceport | မြေပြင်မြင်ကွင်း ဖွင့်မရပါ · ပြန်ဝင်ကြည့်ပါ | `ui/japanViewControls.ts` |
| `approach` | Tanegashima approach | Tanegashima သို့ ချဉ်းကပ်နေသည် ⚠️ | `ui/missionOverlay.ts` |
| `descent` | Final descent | ဆင်းသက်စင်သို့ နိမ့်ဆင်းနေသည် ⚠️ | `ui/missionOverlay.ts` |
| `touchdown` | Touchdown | ဆင်းသက်ပြီး | `ui/missionOverlay.ts` |
| `telemetry (labels)` | Descent · Pad offset · pad radii/s · pad radii | ဆင်းနှုန်း · စင်အလယ်မှ အကွာအဝေး · စင်အချင်းဝက်/စက္ကန့် · စင်အချင်းဝက် | `ui/missionOverlay.ts` |
| `alignment.aligned` | ✓ Aligned with pad | ✓ ဆင်းသက်စင်နှင့် ချိန်ညှိပြီး | `ui/missionOverlay.ts` |
| `alignment.correct` | ↔ Correct your position | ↔ စင်အလယ်သို့ ပြန်ချိန်ပါ | `ui/missionOverlay.ts` |
| `alignment.touchdown` | ✓ Touchdown | ✓ ဆင်းသက်ပြီး | `ui/missionOverlay.ts` |
| `alignment.missed` | ↻ Missed pad · retrying | ↻ စင်လွဲသွားပါသည် · ပြန်စမ်းနေပါသည် ⚠️ | `ui/missionOverlay.ts` |

### Journeys, saved missions, the passport and postcards (54)

Everyone sees these.

| Key | English | Burmese | Where |
|---|---|---|---|
| `returnOrbit` | Return to orbit | ပတ်လမ်းသို့ ပြန်ရန် | `ui/i18n.ts` |
| `horizonSky` | Sky and local time | ကောင်းကင်နှင့် ဒေသစံတော်ချိန် | `ui/i18n.ts` |
| `horizonLook.touch` | Drag to look around | ပတ်ကြည့်ရန် ဆွဲပါ | `ui/i18n.ts` |
| `horizonLook.mouse` | Drag to look around · scroll to step closer or back | ပတ်ကြည့်ရန် ဆွဲပါ · နီး/ဝေး ရန် scroll လှိမ့်ပါ | `ui/i18n.ts` |
| `horizonLook.keyboard` | ↑ ↓ step closer or back · Esc returns to orbit | ↑ ↓ နီး / ဝေး · Esc ဖြင့် ပတ်လမ်းသို့ ပြန်ရန် | `ui/i18n.ts` |
| `horizonLook.hand` | Move your open hand to look around | ပတ်ကြည့်ရန် လက်ဖဝါးကို ရွှေ့ပါ | `ui/i18n.ts` |
| `journey.departing` | Launching from {from} | {from} မှ လွှတ်တင်နေသည် ⚠️ | `ui/i18n.ts` |
| `journey.transit` | En route to {body} | {body} သို့ ခရီးဆက်နေသည် ⚠️ | `ui/i18n.ts` |
| `journey.preparing` | Preparing {name} | {name} ကို ပြင်ဆင်နေသည် ⚠️ | `ui/i18n.ts` |
| `journey.failed` | Couldn’t prepare {name} | {name} ကို ပြင်ဆင်၍ မရပါ | `ui/i18n.ts` |
| `journey.arrived` | Arrived at {name} | {name} သို့ ရောက်ရှိပြီ | `ui/i18n.ts` |
| `journey.arrivalBadge` | Arrived | ရောက်ရှိပြီ | `ui/i18n.ts` |
| `journey.explore` | Explore {name} | {name} ကို လေ့လာရန် | `ui/i18n.ts` |
| `postcard.action` | Trip postcard | အမှတ်တရ ပုံကတ် | `ui/i18n.ts` |
| `journey.planFailed` | Could not open the journey. Try again. | ခရီးစဉ် ဖွင့်မရပါ။ ပြန်စမ်းပါ။ | `ui/i18n.ts` |
| `journey.viewPassport` | View Passport | Passport ကြည့်ရန် | `ui/i18n.ts` |
| `resume.title` | Saved mission | သိမ်းထားသော ခရီး | `ui/i18n.ts` |
| `resume.continue` | Continue mission | ခရီးပြန်ဆက်ရန် | `ui/i18n.ts` |
| `resume.startFresh` | Start fresh | အသစ်စရန် | `ui/i18n.ts` |
| `resume.chooseFirst` | Choose Continue mission or Start fresh first. | သိမ်းထားတဲ့ခရီးကို ဆက်မလား၊ အသစ်စမလား အရင်ရွေးပါ။ | `ui/i18n.ts` |
| `resume.travel` | In flight to {destination}. | {destination} သို့ ပျံသန်းနေဆဲပါ။ | `ui/i18n.ts` |
| `resume.docking` | Landing at {base}. | {base} မှာ ဆင်းသက်နေဆဲပါ။ | `ui/i18n.ts` |
| `resume.surface` | Exploring the surface at {base}. | {base} ရဲ့ မျက်နှာပြင်ကို လေ့လာနေပါတယ်။ | `ui/i18n.ts` |
| `resume.ground` | On the ground at {base}. | {base} ရဲ့ မြေပြင်မှာ ရှိနေပါတယ်။ | `ui/i18n.ts` |
| `resume.base` | At {base}. | {base} မှာ ရှိနေပါတယ်။ | `ui/i18n.ts` |
| `destination` | Selected destination: {destination}. | ရွေးထားသော ခရီးဆုံးနေရာမှာ {destination} ဖြစ်ပါတယ်။ | `ui/i18n.ts` |
| `passport.landmarks` | {n} of {total} landmarks explored | နေရာ {total} ခုအနက် {n} ခု ကြည့်ပြီး | `ui/i18n.ts` |
| `passport.landmarkVisited` | Explored | ကြည့်ပြီး | `ui/i18n.ts` |
| `passport.landmarkUnseen` | Unexplored | မကြည့်ရသေး | `ui/i18n.ts` |
| `passport.viewLandmark` | View {name} | {name} ကို ကြည့်ရန် | `ui/i18n.ts` |
| `journey.moonObserved` | Visited the observation deck | ရှုခင်းကြည့်စင်ကို ရောက်ခဲ့ပါတယ် | `ui/i18n.ts` |
| `journey.moonNotObserved` | Observation deck not visited | ရှုခင်းကြည့်စင်ကို မရောက်ခဲ့ပါ | `ui/i18n.ts` |
| `journey.moonLatestTrip` | Latest Moon journey | နောက်ဆုံး လကမ္ဘာခရီး | `ui/i18n.ts` |
| `journey.moonPreviousTrips` | Previous Moon journeys | ယခင် လကမ္ဘာခရီးများ | `ui/i18n.ts` |
| `journey.latestTrip` | Latest journey | နောက်ဆုံးခရီး ကြည့်ရန် | `ui/i18n.ts` |
| `journey.previousTrips` | Previous journeys | ယခင်ခရီးများ | `ui/i18n.ts` |
| `journey.tripLandmarks` | {n} of {total} landmarks explored on this trip | ဒီခရီးမှာ နေရာ {total} ခုအနက် {n} ခု ကြည့်ခဲ့သည် ⚠️ | `ui/i18n.ts` |
| `postcard.title` | Jezero postcard | Jezero အမှတ်တရ ပုံကတ် | `ui/i18n.ts` |
| `postcard.download` | Download PNG | PNG သိမ်းရန် | `ui/i18n.ts` |
| `postcard.loading` | Preparing the postcard… | ပုံကတ် ပြင်ဆင်နေသည်… ⚠️ | `ui/i18n.ts` |
| `postcard.error` | Could not prepare the postcard. Close it and try again. | ပုံကတ် ပြင်ဆင်မရပါ။ ပိတ်ပြီး ပြန်ဖွင့်ကြည့်ပါ။ | `ui/i18n.ts` |
| `journey.planJezero` | Plan a trip to Jezero | Jezero သို့ ခရီးစဉ် စီစဉ်ရန် | `ui/i18n.ts` |
| `journey.reviewJezero` | Review trip to Jezero | Jezero ခရီးစဉ် ပြန်ကြည့်ရန် | `ui/i18n.ts` |
| `journey.planMoon` | Plan a trip to the Moon | လကမ္ဘာသို့ ခရီးစဉ် စီစဉ်ရန် | `ui/i18n.ts` |
| `journey.moonGuide` | Guided Moon journey | လမ်းညွှန်နဲ့ လကမ္ဘာသို့ ခရီးသွားရန် | `ui/i18n.ts` |
| `journey.moonGuideStatus` | Guided Moon journey | လမ်းညွှန် လကမ္ဘာခရီးစဉ် | `ui/i18n.ts` |
| `journey.moonGuideDone` | Guided Moon journey complete | လမ်းညွှန် လကမ္ဘာခရီးစဉ် ပြီးပါပြီ | `ui/i18n.ts` |
| `journey.moonSkipDeck` | Skip the deck and plan your return | ရှုခင်းကြည့်စင်ကို ကျော်ပြီး အပြန်ခရီး စီစဉ်ရန် | `ui/i18n.ts` |
| `journey.reviewMoon` | Review trip to the Moon | လကမ္ဘာ ခရီးစဉ် ပြန်ကြည့်ရန် | `ui/i18n.ts` |
| `journey.exploreMoon` | Visit the lunar observation deck | လကမ္ဘာ ရှုခင်းကြည့်စင်ကို သွားရန် | `ui/i18n.ts` |
| `journey.moonLookout` | Lunar observation deck | လကမ္ဘာ ရှုခင်းကြည့်စင် | `ui/i18n.ts` |
| `journey.planTanegashima` | Return to Tanegashima | Tanegashima သို့ ပြန်ရန် | `ui/i18n.ts` |
| `journey.reviewTanegashima` | Review return to Tanegashima | Tanegashima အပြန်ခရီး ပြန်ကြည့်ရန် | `ui/i18n.ts` |
| `?` |  | ၊  | `ui/jezeroTripView.ts` |

### Jezero: time presets, Field Guide and hand-control practice (43)

Everyone sees these.

| Key | English | Burmese | Where |
|---|---|---|---|
| `restoreTime` | Restore previous time | ယခင်အချိန်သို့ ပြန်ထားရန် | `ui/i18n.ts` |
| `time` | Restore previous time: {date} | ယခင်အချိန်သို့ ပြန်ထားရန်: {date} | `ui/i18n.ts` |
| `timeRestored` | Previous time restored | ယခင်အချိန်သို့ ပြန်ထားပြီးပါပြီ | `ui/i18n.ts` |
| `goldenHourNote` | Changes local time to near sunset | ဒေသစံတော်ချိန်ကို နေဝင်ခါနီးသို့ ပြောင်းပါမည် ⚠️ | `ui/i18n.ts` |
| `preset.day` | Day | နေ့ခင်း | `ui/i18n.ts` |
| `preset.golden` | Golden Hour | နေဝင်ခါနီး | `ui/i18n.ts` |
| `preset.night` | Night | ညအချိန် | `ui/i18n.ts` |
| `presetNote` | Changes the local time here | ဤနေရာရှိ ဒေသစံတော်ချိန်ကို ပြောင်းပါမည် ⚠️ | `ui/i18n.ts` |
| `presetApplied` | {preset} · {time} local time | {preset} · ဒေသစံတော်ချိန် {time} | `ui/i18n.ts` |
| `localTimeShort` | Local | ဒေသ | `ui/i18n.ts` |
| `landmark.title` | Field Guide | စခန်းလမ်းညွှန် | `ui/i18n.ts` |
| `landmark.habitat` | Habitat Dome | နေထိုင်ရာ အမိုးခုံး | `ui/i18n.ts` |
| `landmark.pad` | Landing Pad | ဆင်းသက်စင် | `ui/i18n.ts` |
| `landmark.dish` | Communications Dish | ဆက်သွယ်ရေး အင်တာနာ | `ui/i18n.ts` |
| `landmark.habitatInfo` | The pressurised dome where the crew lives and works. | အဖွဲ့သားများ နေထိုင်ပြီး အလုပ်လုပ်ရာ လေဖိအားထိန်း အမိုးခုံး ဖြစ်ပါသည်။ ⚠️ | `ui/i18n.ts` |
| `landmark.padInfo` | Landers touch down and lift off here. | ဆင်းသက်ယာဉ်များ ဤနေရာတွင် ဆင်းသက်ပြီး ပြန်လည်ပျံတက်ပါသည်။ ⚠️ | `ui/i18n.ts` |
| `landmark.dishInfo` | Keeps the base in touch with Earth and spacecraft in orbit. | စခန်းကို ကမ္ဘာနှင့် ပတ်လမ်းရှိ အာကာသယာဉ်များနှင့် ဆက်သွယ်ပေးပါသည်။ ⚠️ | `ui/i18n.ts` |
| `landmark.viewing` | Viewing {name} | {name} ကို ကြည့်နေသည် ⚠️ | `ui/i18n.ts` |
| `landmark.overview` | Back to overview | အပြည့်မြင်ကွင်းသို့ ပြန်ရန် | `ui/i18n.ts` |
| `landmark.overviewShown` | Back at the overview | အပြည့်မြင်ကွင်းသို့ ပြန်ရောက်ပါပြီ | `ui/i18n.ts` |
| `landmark.complete` | All landmarks explored | နေရာအားလုံး ကြည့်ပြီးပါပြီ | `ui/i18n.ts` |
| `practice.toggle` | Practice hand controls | လက်ဟန် လေ့ကျင့်ရန် | `ui/i18n.ts` |
| `practice.card` | Jezero. Press Enter to select, or drag to the drop zone. | Jezero ကို ရွေးရန် Enter နှိပ်ပါ သို့မဟုတ် သတ်မှတ်နေရာသို့ ဆွဲပါ။ | `ui/i18n.ts` |
| `practice.target` | Drop here | ဒီမှာ လွှတ်ပါ | `ui/i18n.ts` |
| `practice.confirm` | Confirm Jezero | Jezero ခရီးစဉ် အတည်ပြုရန် | `ui/i18n.ts` |
| `practice.waiting` | Show your hand to the camera. | ကင်မရာရှေ့မှာ လက်ကို ပြပါ။ | `ui/i18n.ts` |
| `practice.fallback` | Drag Jezero with touch or mouse, or focus the card and press Enter. | Jezero ကတ်ကို လက်ချောင်း သို့မဟုတ် မောက်စ်နဲ့ ဆွဲပါ။ ကီးဘုတ်နဲ့ဆို ကတ်ကို ရွေးပြီး Enter နှိပ်ပါ။ | `ui/i18n.ts` |
| `practice.ready` | Bring the dot over Jezero and pinch. | အစက်ကို Jezero ပေါ် ရွှေ့ပြီး လက်မနဲ့ လက်ညှိုးကို ပူးပါ။ | `ui/i18n.ts` |
| `practice.pinching` | Hold the pinch to grab Jezero. | Jezero ကို ကိုင်ဖို့ လက်ချောင်းနှစ်ချောင်းကို ခဏ ပူးထားပါ။ | `ui/i18n.ts` |
| `practice.held` | Jezero grabbed. Move it to the drop zone. | Jezero ကို ကိုင်ထားပါပြီ။ သတ်မှတ်နေရာထဲကို ဆွဲရွှေ့ပါ။ | `ui/i18n.ts` |
| `practice.over` | Open your fingers to drop Jezero here. | ဒီနေရာမှာ လွှတ်ဖို့ လက်ချောင်းနှစ်ချောင်းကို ခွာပါ။ | `ui/i18n.ts` |
| `practice.lift` | Release Jezero here. | Jezero ကတ်ကို ဒီနေရာမှာ လွှတ်ပါ။ | `ui/i18n.ts` |
| `practice.missed` | Release inside the drop zone. Try again. | သတ်မှတ်နေရာထဲမှာ လွှတ်ပါ။ ထပ်စမ်းကြည့်ပါ။ | `ui/i18n.ts` |
| `practice.lost` | Hand lost. Show your hand again and grab Jezero. | လက်ကို မမြင်ရတော့ပါ။ ကင်မရာရှေ့မှာ လက်ပြပြီး Jezero ကို ပြန်ကိုင်ပါ။ | `ui/i18n.ts` |
| `practice.done` | Jezero selected. Confirm when you’re ready. | Jezero ကို ရွေးထားပါပြီ။ အသင့်ဖြစ်ရင် ခရီးစဉ်ကို အတည်ပြုပါ။ | `ui/i18n.ts` |
| `practice.doneHand` | Jezero selected. Hold a thumbs-up or press Confirm. | Jezero ကို ရွေးထားပါပြီ။ လက်မထောင်ထားပါ သို့မဟုတ် အတည်ပြုရန်ကို နှိပ်ပါ။ | `ui/i18n.ts` |
| `practice.lowerThumb` | Lower your thumb, then hold it up to confirm. | လက်မကို အရင်ချပြီး အတည်ပြုဖို့ ပြန်ထောင်ထားပါ။ | `ui/i18n.ts` |
| `practice.launchPalm` | Show an open palm, then hold a fresh thumbs-up to launch. | ယာဉ်လွှတ်ရန် လက်ဖဝါးကို အရင်ဖြန့်ပြပြီး လက်မ ပြန်ထောင်ထားပါ။ | `ui/i18n.ts` |
| `landmark.planReturn` | Plan return to Tanegashima | Tanegashima အပြန်ခရီး စီစဉ်ရန် | `ui/i18n.ts` |
| `connecting` | Waiting for the camera | ကင်မရာချိတ်ဆက်ရန် စောင့်နေသည် ⚠️ | `ui/jezeroPractice.ts` |
| `initializing` | Camera connected · starting hand tracking | ကင်မရာချိတ်ပြီး · လက်ဟန်ဖမ်းစနစ် ဖွင့်နေသည် ⚠️ | `ui/jezeroPractice.ts` |
| `connected` | Camera connected | ကင်မရာချိတ်ပြီး | `ui/jezeroPractice.ts` |
| `detected` | Hand detected | လက်ကို မြင်ရပါပြီ | `ui/jezeroPractice.ts` |

### The Moon, Europa and Titan: station views (11)

Everyone sees these.

| Key | English | Burmese | Where |
|---|---|---|---|
| `lunarStationView` | Visit the lunar observation deck | လကမ္ဘာ ရှုခင်းကြည့်စင်ကို သွားရန် | `ui/i18n.ts` |
| `iceStationView` | View the drill site | တူးဖော်ရေးနေရာ ကြည့်ရန် | `ui/i18n.ts` |
| `shoreStationView` | View the shore terminal | ကမ်းစပ် terminal ကြည့်ရန် | `ui/i18n.ts` |
| `moon.visitedViews` | Views explored | ကြည့်ခဲ့တဲ့ မြင်ကွင်းများ | `ui/i18n.ts` |
| `moon.postcardTitle` | Moon Postcard | လခရီး အမှတ်တရ ပုံကတ် | `ui/i18n.ts` |
| `moon.views` | Observation views | ကြည့်စရာ မြင်ကွင်းများ | `ui/i18n.ts` |
| `moon.earth` | Earth View | ကမ္ဘာမြင်ကွင်း | `ui/i18n.ts` |
| `moon.earthInfo` | Look up at Earth from the lunar surface. | လမျက်နှာပြင်ကနေ ကမ္ဘာကို မော့ကြည့်ပါ။ | `ui/i18n.ts` |
| `moon.padInfo` | The landing pad where your shuttle arrived. | သင့်အာကာသယာဉ် ဆင်းသက်ခဲ့တဲ့ စင်ကို ကြည့်ပါ။ | `ui/i18n.ts` |
| `moon.postcardAction` | Postcard | ပုံကတ်ဖန်တီးရန် | `ui/i18n.ts` |
| `moon.backToPassport` | Back to Passport | ပတ်စ်ပို့သို့ ပြန်ရန် | `ui/i18n.ts` |

### Settings, Clean view and the landing panel (14)

Everyone sees these.

| Key | English | Burmese | Where |
|---|---|---|---|
| `settings` | Settings | ဆက်တင်များ | `ui/designStrings.ts` |
| `close` | Close | ပိတ်ရန် | `ui/designStrings.ts` |
| `overview` | Overview | အကျဉ်းချုပ် | `ui/designStrings.ts` |
| `travel` | Travel | ခရီးစဉ် | `ui/designStrings.ts` |
| `chooseDestination` | Choose a destination | သွားမည့်နေရာ ရွေးပါ | `ui/designStrings.ts` |
| `readyToLaunch` | Ready for departure | ထွက်ခွာရန် အသင့်ဖြစ်ပါပြီ | `ui/designStrings.ts` |
| `cinematic` | Clean view | မြင်ကွင်းအပြည့် | `ui/designStrings.ts` |
| `exitCinematic` | Show controls | ထိန်းချုပ်ခလုတ်များ ပြရန် | `ui/designStrings.ts` |
| `landing` | Landing approach | ဆင်းသက်နေပါပြီ | `ui/designStrings.ts` |
| `landingHelp` | Help | အကူအညီ | `ui/designStrings.ts` |
| `approach` | Approach progress | ဆင်းသက်မှု အခြေအနေ | `ui/designStrings.ts` |
| `flightDeck` | Flight control | ပျံသန်းမှု ထိန်းချုပ်ရေး | `ui/designStrings.ts` |
| `sceneSettings` | Scene & display | မြင်ကွင်းနှင့် ရုပ်ထွက် | `ui/designStrings.ts` |
| `tools` | Tools & information | ကိရိယာနှင့် အချက်အလက် | `ui/designStrings.ts` |

### Strings changed since 2.6.0 (27)

Everyone sees these. "was" is what 2.6.0 shipped. Most of these went back to the wording from before 2.6.0 (the written style, and ဆင်းသက်ပြင် for the landing pad) when the SPCE-LINE work was merged in commit 7a4db6a, which looks accidental: for those, restoring the 2.6.0 wording is probably right. `goldenHour` also changed in English (Golden hour → View near sunset).

| Key | English | Burmese | Where |
|---|---|---|---|
| `name` | Tanegashima Spaceport | Tanegashima အာကာသဆိပ်ကမ်း<br>was: Cape ဒုံးပျံလွှတ်စခန်း | `data/bases.ts` |
| `blurb` | Start your journey at a fictional spaceport on Japan’s Pacific coast, near the real Tanegashima Space Center in Kagoshima. | ခရီးစဉ်ကို ဂျပန်နိုင်ငံ Tanegashima ကျွန်းရဲ့ ပစိဖိတ်ကမ်းခြေက စိတ်ကူးယဉ် အာကာသဆိပ်ကမ်းမှာ စတင်ပါ။ Kagoshima ရှိ တကယ့် Tanegashima အာကာသစင်တာအနီးမှာပါ။<br>was: ခရီးတိုင်း ဒီကစပါတယ်။ Florida ရဲ့ အတ္တလန္တိတ်ကမ်းခြေ Cape Canaveral အနီးက လွှတ်တင်ရေးကွင်းပါ။ | `data/bases.ts` |
| `blurb` | An observation deck and linked habitats stand near the 1969 Apollo 11 landing site. Visit the deck to see Earth above the lunar plain. | ၁၉၆၉ ခုနှစ် Apollo 11 ဆင်းသက်ခဲ့တဲ့ နေရာအနီးမှာ ရှုခင်းကြည့်စင်နဲ့ ဆက်သွယ်ထားတဲ့ နေထိုင်ခန်းတွေ ရှိပါတယ်။ ကြည့်စင်ကနေ လမျက်နှာပြင်အထက်က ကမ္ဘာကို ကြည့်နိုင်ပါတယ်။<br>was: ၁၉၆၉ မှာ Apollo 11 ဆင်းသက်ခဲ့တဲ့ ငြိမ်သက်ခြင်းပင်လယ်ပြင်နားက modules လေးတွေပါ။ | `data/bases.ts` |
| `blurb` | Linked pressurized habitats and a greenhouse stand on the ancient delta explored by Perseverance. A marked path connects the habitats to the rover garage. | Perseverance စူးစမ်းခဲ့တဲ့ မြစ်ဝကျွန်းပေါ်ဟောင်းမှာ လေဖိအားထိန်း နေထိုင်ခန်းတွေနဲ့ အပင်စိုက်ခန်း ရှိပါတယ်။ လမ်းအမှတ်အသားတွေက နေထိုင်ခန်းနဲ့ စူးစမ်းယာဉ်ရုံကို ဆက်ပေးထားပါတယ်။<br>was: Perseverance rover က ရှေးဟောင်း သက်ရှိလက္ခဏာ ရှာနေတဲ့ မြစ်ဝကျွန်းပေါ်ဟောင်းပေါ်က လေဖိအားထိန်း အမိုးခုံးပါ။ | `data/bases.ts` |
| `blurb` | At Conamara Chaos, a drilling gantry lowers instruments into the ice. Sealed corridors connect the drill to the crew habitats, beside a separate rover service yard. | Conamara Chaos မှာ တူးဖော်ရေးစင်က တိုင်းတာကိရိယာတွေကို ရေခဲထဲ ချပါတယ်။ လေလုံစင်္ကြံက တူးဖော်ရေးစင်နဲ့ နေထိုင်ခန်းတွေကို ဆက်ထားပြီး စူးစမ်းယာဉ်ဝင်းက သီးသန့်ရှိပါတယ်။<br>was: Conamara Chaos ရဲ့ ရေခဲအခွံကို ဖောက်ပြီး အောက်က သမုဒ္ဒရာဆီ တူးနေပါတယ်။ | `data/bases.ts` |
| `blurb` | A raised terminal serves crews surveying the coast of Kraken Mare. The sheltered entrance and marked approach stay visible under Titan’s amber haze. | Kraken Mare ကမ်းရိုးတန်းကို လေ့လာတဲ့အဖွဲ့တွေက မြှင့်တင်ထားတဲ့ terminal ကို သုံးပါတယ်။ Titan ရဲ့ ပယင်းရောင် မြူထဲမှာ အမိုးပါတဲ့ ဝင်ပေါက်နဲ့ လမ်းအမှတ်အသားတွေကို မြင်နိုင်ပါတယ်။<br>was: တိုက်တန်ပေါ်က အကြီးဆုံး အရည်မီသိန်း ပင်လယ် Kraken Mare ရဲ့ ကမ်းခြေမှာပါ။ | `data/bases.ts` |
| `cinematic.active` | Camera view active — use Manual camera to return. | ကင်မရာမြင်ကွင်း ဖွင့်ထားသည်။ ပြန်ထွက်ရန် ကိုယ်တိုင်ထိန်းချုပ်မှုကို ရွေးပါ။ ⚠️<br>was: ကင်မရာမြင်ကွင်း ဖွင့်ထားပါတယ်။ ပြန်ထွက်ဖို့ ကိုယ်တိုင်ထိန်းချုပ်မှုကို ရွေးပါ။ | `ui/i18n.ts` |
| `ultraTooSlow` | Ultra was too slow here: back to High | Ultra သည် ဤနေရာတွင် နှေးလွန်းသဖြင့် High သို့ ပြန်ပြောင်းပါပြီ ⚠️<br>was: Ultra က ဒီမှာ နှေးလွန်းလို့ High ကို ပြန်ပြောင်းပါပြီ | `ui/i18n.ts` |
| `modelNoteDetail` | The power, storage and oxygen numbers are chosen to make a fair puzzle, not engineering values. The Sun\'s daily path, the seasons and the dust season are real. | လျှပ်စစ်၊ သိုလှောင်မှုနှင့် အောက်ဆီဂျင် ကိန်းဂဏန်းများသည် ဂိမ်းအတွက် ရွေးထားခြင်းဖြစ်ပြီး အင်ဂျင်နီယာ တန်ဖိုးများ မဟုတ်ပါ။ နေ၏ နေ့စဉ်လမ်းကြောင်း၊ ရာသီများနှင့် ဖုန်ရာသီမှာ အမှန်ဖြစ်သည်။ ⚠️<br>was: လျှပ်စစ်၊ သိုလှောင်မှုနဲ့ အောက်ဆီဂျင် ကိန်းဂဏန်းတွေက ဂိမ်းအတွက် ရွေးထားတာဖြစ်ပြီး အင်ဂျင်နီယာ တန်ဖိုးတွေ မဟုတ်ပါဘူး။ နေရဲ့ နေ့စဉ်လမ်းကြောင်း၊ ရာသီတွေနဲ့ ဖုန်ရာသီကတော့ အမှန်ပါ။ | `ui/i18n.ts` |
| `buildInfo.habitat` | Home for the crew: uses 1 kW and 1 O₂. | အဖွဲ့သားများ နေထိုင်ရာ- 1 kW နှင့် O₂ 1 သုံးသည်။ ⚠️<br>was: အဖွဲ့သားတွေ နေထိုင်ရာ- 1 kW နဲ့ O₂ 1 သုံးပါတယ်။ | `ui/i18n.ts` |
| `buildInfo.solar` | Up to 4 kW in full sunlight; none at night, less in dusty weather. | နေရောင်အပြည့်တွင် 4 kW အထိ၊ ညတွင် မရ၊ ဖုန်ထူချိန် လျော့သည်။ ⚠️<br>was: နေရောင်အပြည့်မှာ 4 kW အထိ ရပါတယ်၊ ညမှာ မရပါဘူး၊ ဖုန်ထူချိန်မှာ လျော့ပါတယ်။ | `ui/i18n.ts` |
| `buildInfo.battery` | Stores 20 kWh of daytime power for the night. | နေ့ဘက် လျှပ်စစ် 20 kWh ကို ညအတွက် သိုလှောင်သည်။ ⚠️<br>was: နေ့ဘက် လျှပ်စစ် 20 kWh ကို ညအတွက် သိုလှောင်ပါတယ်။ | `ui/i18n.ts` |
| `buildInfo.oxygen` | Makes 2 O₂ from the CO₂ air (like MOXIE): uses 1.5 kW. | CO₂ လေထုမှ O₂ 2 ထုတ်သည် (MOXIE ကဲ့သို့)- 1.5 kW သုံးသည်။ ⚠️<br>was: CO₂ လေထုကနေ O₂ 2 ထုတ်ပါတယ် (MOXIE လိုမျိုး)- 1.5 kW သုံးပါတယ်။ | `ui/i18n.ts` |
| `buildInfo.greenhouse` | Grows food and makes 1 O₂ with a habitat within 2 cells: uses 0.5 kW. | ကွက် ၂ ကွက်အတွင်း နေထိုင်ရာ ရှိလျှင် အစားအစာ စိုက်ပြီး O₂ 1 ထုတ်သည်- 0.5 kW သုံးသည်။ ⚠️<br>was: ကွက် ၂ ကွက်အတွင်းမှာ နေထိုင်ရာ ရှိရင် အစားအစာ စိုက်ပြီး O₂ 1 ထုတ်ပါတယ်- 0.5 kW သုံးပါတယ်။ | `ui/i18n.ts` |
| `poweredAllSol` | ✅ Powered all sol | ✅ တစ်ရက်လုံး လျှပ်စစ် ရှိသည် ⚠️<br>was: ✅ တစ်ရက်လုံး လျှပ်စစ် ရှိပါတယ် | `ui/i18n.ts` |
| `powerShort` | ⚠️ Power runs out {hours} | ⚠️ {hours} တွင် လျှပ်စစ် ကုန်သည် ⚠️<br>was: ⚠️ {hours} မှာ လျှပ်စစ် ကုန်ပါတယ် | `ui/i18n.ts` |
| `oxygenOk` | ✅ +{n} to spare | ✅ +{n} ပိုသည် ⚠️<br>was: ✅ +{n} ပိုပါတယ် | `ui/i18n.ts` |
| `greenhouseIdle` | ⚠️ A greenhouse needs a habitat within 2 cells | ⚠️ ဖန်လုံအိမ်သည် ကွက် ၂ ကွက်အတွင်း နေထိုင်ရာ လိုသည် ⚠️<br>was: ⚠️ ဖန်လုံအိမ်က ကွက် ၂ ကွက်အတွင်းမှာ နေထိုင်ရာ လိုပါတယ် | `ui/i18n.ts` |
| `levelReached` | 🏅 Jezero reached level {n}! | 🏅 Jezero အဆင့် {n} ရောက်ပြီ!<br>was: 🏅 Jezero အဆင့် {n} ရောက်ပါပြီ! | `ui/i18n.ts` |
| `blocked.outside` | too far out | အလွန် ဝေးသည် ⚠️<br>was: ဝေးလွန်းပါတယ် | `ui/i18n.ts` |
| `blocked.pad` | too close to the landing pad | ဆင်းသက်ပြင်နှင့် နီးလွန်းသည် ⚠️<br>was: ဆင်းသက်ကွင်းနဲ့ နီးလွန်းပါတယ် | `ui/i18n.ts` |
| `blocked.building` | a building is there | အဆောက်အအုံ ရှိနေသည် ⚠️<br>was: အဆောက်အအုံ ရှိနေပါတယ် | `ui/i18n.ts` |
| `blocked.path` | on a rover or walking path | ရိုဗာ (သို့) လမ်းလျှောက်လမ်းပေါ်တွင်<br>was: ရိုဗာ (သို့) လမ်းလျှောက်လမ်းပေါ်မှာ | `ui/i18n.ts` |
| `goldenHour` | View near sunset | နေဝင်ခါနီး မြင်ကွင်း<br>was: ရွှေရောင်နာရီ | `ui/i18n.ts` |
| `missedPad` | Missed the pad — try again | ပြင်ကို လွဲသွားပါပြီ — ထပ်ကြိုးစားပါ<br>was: ဆင်းသက်ကွင်းကို လွဲသွားပါပြီ — ထပ်ကြိုးစားပါ | `ui/i18n.ts` |
| `landedOn` | Touchdown at {name}! | {name} တွင် ဆင်းသက်ပြီ!<br>was: {name} မှာ ဆင်းသက်ပါပြီ! | `ui/i18n.ts` |
| `flash.switch` | ✌️ detected → switching to {name} | ✌️ → {name} သို့ ပြောင်းနေပါတယ်<br>was: ✌️ → {name} ကို ပြောင်းနေပါတယ် | `ui/i18n.ts` |

### 3D picker and planetarium (`?flags=picker3d`, `?flags=planetarium`) (57)

Only with a flag: lower priority.

| Key | English | Burmese | Where |
|---|---|---|---|
| `PAUSE_WORDS` | Pause | ရပ်ရန် | `main.ts` |
| `FLOW_CHOOSE_WORDS` | 🪐 Choose a destination | 🪐 သွားမည့်နေရာ ရွေးရန် | `main.ts` |
| `FLOW_VIEW_WORDS` | 🧭 View journey | 🧭 ခရီးစဉ်ကြည့်ရန် | `main.ts` |
| `RESUME_WORDS` | Resume | ပြန်စရန် | `main.ts` |
| `studioTitle` | Choose a destination | သွားမည့်နေရာ ရွေးရန် | `ui/destinationPickerCopy.ts` |
| `studioReady` | Ready for departure | ထွက်ခွာရန် အသင့် | `ui/destinationPickerCopy.ts` |
| `none` | Point 👆 at a destination | 👆 ဖြင့် သွားမည့်နေရာကို ညွှန်ပါ | `ui/destinationPickerCopy.ts` |
| `holding` | Keep holding 👍… | 👍 ဆက်ကိုင်ထားပါ… | `ui/destinationPickerCopy.ts` |
| `release` | Lower your thumb while keeping your hand visible, then show 👍 again. | လက်ကို ကင်မရာမြင်ကွင်းထဲမှာထားပြီး လက်မကို အရင်ချပါ။ ပြီးမှ 👍 ပြန်ပြပါ။ | `ui/destinationPickerCopy.ts` |
| `selected` | selected | ရွေးထားပါတယ် | `ui/destinationPickerCopy.ts` |
| `loading` | loading | ပုံ ဖွင့်နေသည် ⚠️ | `ui/destinationPickerCopy.ts` |
| `gesture` | 👆 point to choose · 👍 hold to confirm · or tap | 👆 ညွှန်ပြီး ရွေးပါ · 👍 ကိုင်ထားပြီး အတည်ပြုပါ · နှိပ်လည်း ရပါတယ် | `ui/destinationPickerCopy.ts` |
| `keyboard` | Tab to a destination or Confirm · Enter | Tab ဖြင့် နေရာ သို့မဟုတ် အတည်ပြုခလုတ် · Enter | `ui/destinationPickerCopy.ts` |
| `all` | All destinations | နေရာအားလုံး | `ui/destinationPickerCopy.ts` |
| `back` | ← Back to spaceport | ← အာကာသဆိပ်ကမ်းသို့ ပြန်ရန် | `ui/destinationPickerCopy.ts` |
| `backBase` | ← Back to base | ← စခန်းသို့ ပြန်ရန် | `ui/destinationPickerCopy.ts` |
| `open` | 🪐 Choose a destination | 🪐 သွားမည့်နေရာ ရွေးရန် | `ui/destinationPickerCopy.ts` |
| `step` | Step {n} of 3 | အဆင့် {n}/၃ | `ui/destinationPickerCopy.ts` |
| `selectedLabel` | Selected — | ရွေးထားသည့်နေရာ — | `ui/destinationPickerCopy.ts` |
| `confirmDest` | 👍 Confirm destination | 👍 အတည်ပြုရန် | `ui/destinationPickerCopy.ts` |
| `change` | ← Change destination | ← သွားမည့်နေရာ ပြန်ရွေးရန် | `ui/destinationPickerCopy.ts` |
| `confirmed` | ✓ Destination confirmed | ✓ သွားမည့်နေရာ အတည်ပြုပြီးပါပြီ | `ui/destinationPickerCopy.ts` |
| `led` | Thank you for travelling with us. | အသုံးပြုသည့်အတွက် ကျေးဇူးတင်ပါတယ်။ | `ui/destinationPickerCopy.ts` |
| `from` | From | ထွက်ခွာရာ | `ui/destinationPickerCopy.ts` |
| `to` | To | သွားမည့်နေရာ | `ui/destinationPickerCopy.ts` |
| `release3` | Release 👍, then hold again to launch | 👍 ကို အရင်ဖြုတ်ပါ။ ပြန်ပြပြီး လွှတ်တင်နိုင်ပါတယ်။ | `ui/destinationPickerCopy.ts` |
| `hint3` | 👍 hold to launch · or tap | 👍 ကိုင်ထားပြီး လွှတ်တင်ပါ · နှိပ်လည်း ရပါတယ် | `ui/destinationPickerCopy.ts` |
| `keyboard3` | Tab to Launch · Enter | Tab ဖြင့် လွှတ်တင်ရန်ခလုတ် · Enter | `ui/destinationPickerCopy.ts` |
| `refused` | This destination can’t be confirmed right now. | ဒီနေရာကို အခု အတည်ပြုလို့ မရသေးပါ။ | `ui/destinationPickerCopy.ts` |
| `view` | View journey — | ခရီးစဉ်ကြည့်ရန် — | `ui/destinationPickerCopy.ts` |
| `saved` | Saved destination — | သိမ်းထားသည့်နေရာ — | `ui/destinationPickerCopy.ts` |
| `savedNote` | Confirm this destination again before launch. | လွှတ်တင်မီ သွားမည့်နေရာကို ထပ်မံအတည်ပြုပါ။ | `ui/destinationPickerCopy.ts` |
| `map` | Surface map | မျက်နှာပြင်မြေပုံ | `ui/destinationPickerCopy.ts` |
| `mapGenerated` | Colour illustration | အရောင်ဖြင့် သရုပ်ဖော်ပုံ | `ui/destinationPickerCopy.ts` |
| `details` | Details | အသေးစိတ် | `ui/destinationPickerCopy.ts` |
| `see` | What you’ll see | ဘာတွေမြင်ရမလဲ | `ui/destinationPickerCopy.ts` |
| `close` | Close | ပိတ်ရန် | `ui/destinationPickerCopy.ts` |
| `paused` | While you view the details, hand selection and confirmation are paused. | အသေးစိတ်ကြည့်နေစဉ် လက်ဟန်ဖြင့် ရွေးချယ်ခြင်းနှင့် အတည်ပြုခြင်းကို ခဏရပ်ထားပါသည်။ ⚠️ | `ui/destinationPickerCopy.ts` |
| `browse` | Choose a world | ဂြိုဟ် သို့မဟုတ် လ ရွေးပါ | `ui/destinationPickerCopy.ts` |
| `chooseHelp` | Select a planet or moon below to explore its destination. | သွားကြည့်မယ့်နေရာကို အောက်ကတန်းမှာ ရွေးပါ။ | `ui/destinationPickerCopy.ts` |
| `confirm` | Confirm destination | ခရီးဆုံးနေရာ အတည်ပြုရန် | `ui/destinationPickerCopy.ts` |
| `plan` | Plan a trip | ခရီးစဉ် စီစဉ်ရန် | `ui/destinationPickerCopy.ts` |
| `explore` | Back to exploring | ← ပြန်လည်စူးစမ်းရန် | `ui/destinationPickerCopy.ts` |
| `expand` | Show details | အသေးစိတ်ပြရန် | `ui/destinationPickerCopy.ts` |
| `collapse` | Hide details | အသေးစိတ်ပိတ်ရန် | `ui/destinationPickerCopy.ts` |
| `manual` | Select a world below · Drag to orbit | အောက်က ဂြိုဟ်ကို ရွေးပါ · ဆွဲပြီး လှည့်ပါ | `ui/destinationPickerCopy.ts` |
| `close` | Close | ← စခန်းသို့ | `ui/destinationPickerCopy.ts` |
| `inspect` | View site up close | နေရာကို အနီးကပ်ကြည့်ရန် | `ui/destinationPickerCopy.ts` |
| `orbit` | ← Back to orbit | ← ဂြိုဟ်မြင်ကွင်းသို့ ပြန်ရန် | `ui/destinationPickerCopy.ts` |
| `hand` | 👆 Hold to select · ✋ Move to orbit · 🤏 Move to zoom | 👆 ညွှန်ထားပြီး ရွေးပါ · ✋ လက်ရွှေ့ပြီး လှည့်ပါ · 🤏 အနီးအဝေး ချိန်ပါ | `ui/destinationPickerCopy.ts` |
| `group` | Explorer view | မြင်ကွင်း ရွေးရန် | `ui/destinationPickerCopy.ts` |
| `worlds` | Worlds | ဂြိုဟ်များ | `ui/destinationPickerCopy.ts` |
| `spaceport` | Tanegashima Spaceport | Tanegashima စခန်း | `ui/destinationPickerCopy.ts` |
| `map caption` | ${b} surface map: a mosaic made from spacecraft data (colours approximate), not a photo of the base | ${b} ရဲ့ မျက်နှာပြင်မြေပုံ — အာကာသယာဉ် ဒေတာကနေ ပြုလုပ်ထားတဲ့ ပုံ (အရောင် ခန့်မှန်း)၊ စခန်းဓာတ်ပုံ မဟုတ်ပါ | `ui/destinationPickerCopy.ts` |
| `map caption` | ${b} surface illustration, not a photo of the base | ${b} — ဂြိုလ်မျက်နှာပြင် သရုပ်ဖော်ပုံ — စခန်းဓာတ်ပုံ မဟုတ်ပါ | `ui/destinationPickerCopy.ts` |
| `map caption` | ${b}: a colour illustration (its surface map is unavailable), not a photo of the base | ${b} — အရောင်ဖြင့် သရုပ်ဖော်ပုံ (မျက်နှာပြင်မြေပုံ မရပါ)၊ စခန်းဓာတ်ပုံ မဟုတ်ပါ | `ui/destinationPickerCopy.ts` |
| `THUMB_CAPTION` | Surface illustration · not a photo of the base | မျက်နှာပြင် သရုပ်ဖော်ပုံ · စခန်းဓာတ်ပုံ မဟုတ်ပါ | `ui/destinationPickerCopy.ts` |

### Guided mission (`?flags=astrolife,guided`) (35)

Only with the flags: lower priority. Written earlier than the style decision, so most lines use the written style.

| Key | English | Burmese | Where |
|---|---|---|---|
| `title` | Guided mission · prototype | လမ်းညွှန်ခရီး · စမ်းသပ်ပုံစံ | `app/guidedMission.ts` |
| `start` | Start 5-minute experience | ၅ မိနစ်ခရီး စတင်ရန် | `app/guidedMission.ts` |
| `review` | Passenger: Guest · Ready to travel? | ခရီးသည် — ဧည့်သည်။ အဆင်သင့်ဖြစ်ပါသလား။ ⚠️ | `app/guidedMission.ts` |
| `destination` | Choose destination before launch | မထွက်ခွာမီ သွားမည့်နေရာရွေးပါ | `app/guidedMission.ts` |
| `outbound` | Flight · Finish landing safely | ခရီးသွားနေသည် · ဘေးကင်းစွာ ဆင်းသက်ပါ ⚠️ | `app/guidedMission.ts` |
| `exploring` | Explore · Return when ready | လေ့လာပါ · အဆင်သင့်ဖြစ်လျှင် ပြန်ပါ | `app/guidedMission.ts` |
| `return` | Time is up · Return to Earth | အချိန်ပြည့်ပြီ · ကမ္ဘာသို့ ပြန်ပါ | `app/guidedMission.ts` |
| `returning` | Returning to Earth | ကမ္ဘာသို့ ပြန်နေသည် ⚠️ | `app/guidedMission.ts` |
| `complete` | Experience complete | ခရီးပြီးဆုံးပါပြီ | `app/guidedMission.ts` |
| `confirm` | 👍 Confirm | 👍 အတည်ပြုရန် | `app/guidedMission.ts` |
| `back` | 👍 Return to Earth | 👍 ကမ္ဘာသို့ ပြန်ရန် | `app/guidedMission.ts` |
| `hold` | Hold 👍 to confirm · Release before repeating | 👍 ကို ခဏငြိမ်ထားပါ · နောက်တစ်ကြိမ်မလုပ်မီ လက်ပြန်လျှော့ပါ | `app/guidedMission.ts` |
| `landing` | ✋ Move · Hold ✊ for auto-land | ✋ ရွှေ့ရန် · ✊ ဆုပ်ထားလျှင် အလိုအလျောက်ဆင်းမည် ⚠️ | `app/guidedMission.ts` |
| `waiting` | Continue the saved journey first | သိမ်းထားသော ခရီးကို ဦးစွာဆက်ပါ | `app/guidedMission.ts` |
| `idle` | Five-minute guided experience · Camera optional | ၅ မိနစ် လမ်းညွှန်ခရီး · ကင်မရာမရှိလည်း အသုံးပြုနိုင်သည် ⚠️ | `app/guidedMission.ts` |
| `step` | Step | အဆင့် | `app/guidedMission.ts` |
| `next` | Next visitor · Start | နောက်ဧည့်သည် · စတင်ရန် ⚠️ | `app/guidedMission.ts` |
| `seen` | Hand detected | လက်ကို တွေ့ရှိပြီ | `app/guidedMission.ts` |
| `show` | Show 👍 to confirm, or tap the button | 👍 ပြပြီး အတည်ပြုပါ၊ သို့မဟုတ် ခလုတ်နှိပ်ပါ | `app/guidedMission.ts` |
| `holding` | Keep holding… | ခဏငြိမ်ထားပါ… | `app/guidedMission.ts` |
| `confirmed` | ✓ Confirmed | ✓ အတည်ပြုပြီးပါပြီ | `app/guidedMission.ts` |
| `release` | Lower your thumb while keeping your hand visible, then show 👍 again. | လက်ကို ကင်မရာမြင်ကွင်းထဲမှာထားပြီး လက်မကို အရင်ချပါ။ ပြီးမှ 👍 ပြန်ပြပါ။ | `app/guidedMission.ts` |
| `land` | ✋ Move · Hold ✊ to auto-land, or use Auto-land | ✋ ရွှေ့ပါ · ✊ ဆုပ်ထားပါ၊ သို့မဟုတ် Auto-land နှိပ်ပါ | `app/guidedMission.ts` |
| `touch` | Touch controls are available | ခလုတ်နှိပ်၍လည်း သုံးနိုင်သည် ⚠️ | `app/guidedMission.ts` |
| `cancel` | Cancel countdown | ရေတွက်မှု ရပ်ရန် | `app/guidedMission.ts` |
| `countdown` | Launching after 3–2–1 | ၃၊ ၂၊ ၁ ပြီးလျှင် ထွက်ခွာမည် ⚠️ | `app/guidedMission.ts` |
| `flight` | Flight in progress | ခရီးသွားနေပါသည် ⚠️ | `app/guidedMission.ts` |
| `returnFlight` | Returning · Finish landing safely | ပြန်ခရီး · ဘေးကင်းစွာ ဆင်းသက်ပါ | `app/guidedMission.ts` |
| `visited` | Visited | ရောက်ခဲ့သည့်နေရာ | `app/guidedMission.ts` |
| `none` | No destination visited | မည်သည့်နေရာသို့မှ မရောက်သေးပါ | `app/guidedMission.ts` |
| `duration` | Experience duration | အတွေ့အကြုံ ကြာချိန် | `app/guidedMission.ts` |
| `unknown` | Not recorded | မှတ်တမ်းမရှိပါ | `app/guidedMission.ts` |
| `minute` | 1 minute left · Return when ready | ၁ မိနစ်ကျန်ပြီ · အဆင်သင့်ဖြစ်လျှင် ပြန်ပါ | `app/guidedMission.ts` |
| `ready` | Choose a destination, then confirm | နေရာရွေးပြီး အတည်ပြုပါ | `app/guidedMission.ts` |
| `timer` | Time remaining | ကျန်ရှိချိန် | `app/guidedMission.ts` |
