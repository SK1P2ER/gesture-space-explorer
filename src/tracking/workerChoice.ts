/** Only timing scores are retained, in memory for this page. Never change a
 * running detector mid-gesture. Reconsider at the next camera start. */
export class WorkerChoice {
  private readonly scores = new Map<'CPU' | 'GPU', number>();

  choose(): 'CPU' | 'GPU' | null {
    const cpu = this.scores.get('CPU'), gpu = this.scores.get('GPU');
    if (cpu === Infinity && gpu === Infinity) return null;
    if (cpu === undefined && gpu === undefined) return 'GPU';
    if (gpu === undefined) return cpu !== undefined && cpu <= 80 ? 'CPU' : 'GPU';
    if (cpu === undefined) return gpu <= 80 ? 'GPU' : 'CPU';
    return cpu <= gpu ? 'CPU' : 'GPU';
  }

  failed(delegate: 'CPU' | 'GPU') {
    this.scores.set(delegate, Infinity);
  }

  observe(delegate: 'CPU' | 'GPU') {
    let previous = -Infinity;
    const samples: number[] = [];
    return (start: number, end: number) => {
      if (!Number.isFinite(start) || !Number.isFinite(end)) return;
      const gap = end - previous;
      previous = end;
      if (gap <= 0 || gap > 500 || start > end) return;
      samples.push(Math.max(gap, end - start));
      if (samples.length === 60) {
        samples.sort((a,b) => a-b);
        this.scores.set(delegate, samples[56]);
        samples.length = 0;
      }
    };
  }
}
