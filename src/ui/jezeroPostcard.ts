import type { JezeroTripSummary } from '../app/jezeroTrip';
import { baseById } from '../data/bases';
import type { Lang } from '../data/bodies';
import { t } from './i18n';
import { jezeroTripCopy } from './jezeroTripView';
import { myanmarFontReady } from './myanmarFont';
import { photoFileName, toPng } from './photo';
import { dateLabel } from './timeFormat';
import { PostcardDialog } from './postcardDialog';

type PostcardCopy = ReturnType<typeof jezeroTripCopy> & { title: string; date: string };
const ART = `${import.meta.env.BASE_URL}jezero-postcard.webp`;
const MYANMAR_FONT = '"Noto Sans Myanmar", "Myanmar Text", "Myanmar Sangam MN", sans-serif';
const DEFAULT_FONT = 'system-ui, "Yu Gothic UI", sans-serif';

async function renderPostcard(copy: PostcardCopy, lang: Lang) {
  const artwork = new Image();
  artwork.src = ART;
  await artwork.decode();
  await myanmarFontReady(lang);
  await document.fonts.ready;

  const canvas = document.createElement('canvas');
  const width = canvas.width = 1280;
  const height = canvas.height = copy.landmarks ? 880 : 804;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Postcard canvas is unavailable');
  const heroHeight = 510;
  const cropHeight = artwork.naturalWidth * heroHeight / width;
  ctx.drawImage(artwork, 0, (artwork.naturalHeight - cropHeight) * .49, artwork.naturalWidth, cropHeight, 0, 0, width, heroHeight);
  const shade = ctx.createLinearGradient(0, 265, 0, heroHeight);
  shade.addColorStop(0, 'transparent');
  shade.addColorStop(1, '#130d15e8');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 265, width, heroHeight - 265);
  ctx.fillStyle = '#121926';
  ctx.fillRect(0, heroHeight, width, height - heroHeight);
  ctx.fillStyle = '#e2a17a';
  ctx.fillRect(0, heroHeight, width, 4);

  // Measure complete phrases so shaping and combining marks stay together in Burmese and Japanese.
  const font = lang === 'my' ? MYANMAR_FONT : DEFAULT_FONT;
  ctx.textBaseline = 'alphabetic';
  const line = (text: string, y: number, size: number, weight: number, color: string) => {
    ctx.font = `${weight} ${size}px ${font}`;
    const measured = ctx.measureText(text).width;
    if (measured > width - 128) ctx.font = `${weight} ${Math.floor(size * (width - 128) / measured)}px ${font}`;
    ctx.fillStyle = color;
    ctx.fillText(text, 64, y);
  };
  line(copy.title, 456, 68, 700, '#fff4e9');
  line(copy.date, 584, 38, 500, '#e2a17a');
  line(copy.route, 665, 51, 700, '#fff4e9');
  line(copy.progress, 744, 43, 500, '#b8cde2');
  if (copy.landmarks) line(copy.landmarks, 812, 41, 500, '#fff4e9');
  return toPng(canvas);
}

export class JezeroPostcard {
  private dialog?: PostcardDialog;

  open(trip: JezeroTripSummary, lang: Lang) {
    const copy = { ...jezeroTripCopy(trip, lang), title: baseById('jezero').name[lang], date: dateLabel(trip.arrivedAt, Infinity, lang) };
    this.dialog ??= new PostcardDialog('jezero-postcard');
    return this.dialog.open(lang, {
      title: t('postcard.title', lang),
      description: [copy.title, copy.date, copy.route, copy.progress, copy.landmarks].filter(Boolean).join('. '),
      filename: photoFileName('jezero-postcard', new Date(trip.arrivedAt)),
      render: () => renderPostcard(copy, lang),
    });
  }
}
