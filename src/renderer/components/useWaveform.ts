import { useEffect, useState } from 'react';
const peaks = new Map<string, number[]>();
const flat = Array.from({ length: 36 }, () => 0);
let chain = Promise.resolve();
export function waveformPeaks(data: Float32Array, count = 36) {
  const values = Array.from({ length: count }, (_, index) => {
    let peak = 0;
    for (
      let i = Math.floor((index * data.length) / count);
      i < Math.floor(((index + 1) * data.length) / count);
      i++
    )
      peak = Math.max(peak, Math.abs(data[i]));
    return peak;
  });
  const high = Math.max(0.005, ...values);
  return values.map((v) => Math.round(100 * Math.sqrt(v / high)));
}
// Analyze the first channel of short project recordings in a single, silent decode queue.
export function useWaveform(url: string | undefined, duration: number) {
  const [result, setResult] = useState<{ url: string; bars: number[] }>();
  useEffect(() => {
    if (!url || !url.startsWith('zy-media:') || duration <= 0 || duration > 240) return;
    const abort = new AbortController();
    chain = chain
      .then(async () => {
        if (abort.signal.aborted) return;
        let bars = peaks.get(url);
        if (!bars) {
          const res = await fetch(url, { signal: abort.signal });
          if (!res.ok || Number(res.headers.get('content-length')) > 12 * 1024 * 1024) {
            await res.body?.cancel();
            return;
          }
          const data = await res.arrayBuffer();
          if (abort.signal.aborted) return;
          const ctx = new OfflineAudioContext(1, 1, 8000);
          const samples = await ctx.decodeAudioData(data);
          bars = waveformPeaks(samples.getChannelData(0));
          if (peaks.size >= 64) peaks.delete(peaks.keys().next().value!);
          peaks.set(url, bars);
        }
        if (!abort.signal.aborted) setResult({ url, bars });
      })
      .catch(() => {
        /* Playback remains available for unsupported codecs. */
      });
    return () => abort.abort();
  }, [url, duration]);
  return result?.url === url && result ? result.bars : flat;
}
