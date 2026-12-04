import type {MissionCheckpoint} from '../app/checkpoint';
import {baseById} from '../data/bases';
import type {Lang} from '../data/bodies';
import { t, tf } from './i18n';

export class ResumeMission {
  private readonly root=document.createElement('aside');
  private readonly text=document.createElement('p');
  private renderedLang: Lang | null = null;
  private readonly resume=document.createElement('button');
  private readonly discard=document.createElement('button');
  /** Shown once something that would change the journey was refused: the choice comes first. */
  private readonly hint=document.createElement('p');
  constructor(private readonly snapshot: MissionCheckpoint, lang: Lang, complete: (resume: boolean) => void) {
    this.root.id='resume-mission';this.root.className='mission-resume';this.root.setAttribute('aria-describedby','resume-mission-summary');
    this.text.id='resume-mission-summary';
    this.resume.id='resume-mission-continue';this.discard.id='resume-mission-discard';
    this.hint.className='resume-hint';this.hint.setAttribute('role','status');this.hint.setAttribute('aria-live','polite');this.hint.hidden=true;
    for(const [button,choice] of [[this.resume,true],[this.discard,false]] as const){button.type='button';button.className='chip';button.addEventListener('click',()=>{this.root.remove();complete(choice);});}
    this.root.append(this.text, this.resume, this.discard, this.hint);
    this.render(lang);
    document.body.append(this.root);
  }
  /** Something that would start, redirect or replace a journey was refused. Focus stays put: Enter must not answer for the user. */
  remind(lang:Lang) {
    if(!this.hint.hidden)return; // already shown; render() keeps its language current
    this.hint.hidden=false;
    this.render(lang);
    this.root.classList.add('remind');
  }
  private summary(lang: Lang): string {
    const { baseId, destinationId, phase, trip, outpostExplore, view } = this.snapshot;
    const base = baseById(baseId).name[lang];
    if (phase === 'travel' && trip) return tf('resume.travel', lang, { destination: baseById(trip.toId).name[lang] });
    if (phase === 'docking') return tf('resume.docking', lang, { base });
    const onSurface = outpostExplore || this.snapshot.lunarExplore || this.snapshot.lastLandmarkId !== undefined;
    const place = tf(onSurface ? 'resume.surface' : view === 'spaceport' ? 'resume.ground' : 'resume.base', lang, { base });
    return destinationId ? `${place} ${tf('resume.selectedDestination', lang, { destination: baseById(destinationId).name[lang] })}` : place;
  }
  render(lang: Lang) {
    if (lang !== this.renderedLang) {
      this.renderedLang = lang;
      this.root.setAttribute('aria-label', t('resume.title', lang));
      this.text.textContent = this.summary(lang);
      this.resume.textContent = t('resume.continue', lang);
      this.discard.textContent = t('resume.startFresh', lang);
    }
    if (this.hint.hidden) return;
    // A live region: also update when the hint first becomes visible in the current language.
    const hint = t('resume.chooseFirst', lang);
    if (this.hint.textContent !== hint) this.hint.textContent = hint;
  }
}
